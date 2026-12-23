'use client';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useEffect, useState, useRef } from 'react';
import { consumeBufferedEvents, matrixMessageKey } from '@/lib/matrix-sync-buffer';
import { useQueryClient, useQuery } from '@tanstack/react-query';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Ellipsis, Trash2, MessageCircle, Plus, ArrowLeft, Pencil, Archive, ArchiveRestore } from 'lucide-react';
import { useMatrixStore } from '@/lib/matrix-store';
import { apiUrl } from '@/lib/api-base';
import { matrixApi } from '@/lib/matrix-api';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { FILE_REFS_CONTENT_KEY, withFileReferences } from '@/lib/file-refs';
import { ChatComposer } from './chat-composer';
import type { DraftAttachment } from './draft-attachment';
import type { RoomInfo } from './room-info';

type Topic = { id: string; roomId: string; title: string; createdAt: number; archivedAt?: number; deleting?: boolean };
type Directory = { mainRoomId: string; topics: Topic[] };
type Selection = { main: string; topic?: Topic; draft?: string };
async function request<T>(url: string, method = 'GET', body?: object): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  if (!res.ok) throw Error('会话服务暂不可用，请重试');
  return res.json();
}

function useTopicDirectory(main: RoomInfo | null, manager?: string, archiveOnly = false) {
  const { userId, homeserver, syncGeneration } = useMatrixStore();
  const scope = JSON.stringify([homeserver, userId, syncGeneration, main?.id]);
  const url = apiUrl('/api/agentteams/assistant/conversations') + '?' +
    new URLSearchParams(main?.team ? { team: main.team.name } : { manager: manager || 'default' });
  const directory = useQuery({
    queryKey: ['assistant-topics', scope, url],
    enabled: !!main?.agentRole && main.access === 'joined',
    queryFn: () => request<Directory>(url),
    retry: false,
    staleTime: archiveOnly ? 0 : 5000,
    refetchInterval: 30000,
  });
  return { scope, url, directory, ready: !!main && directory.data?.mainRoomId === main.id };
}

export function NewAssistantTopic({ room, manager, onCreate }: {
  room: RoomInfo; manager?: string; onCreate: () => void;
}) {
  const { ready } = useTopicDirectory(room, manager);
  if (!ready) return null;
  return <button type="button" title="新建对话" aria-label={`与${room.name}新建对话`} onClick={onCreate}
    className="grid size-8 shrink-0 place-items-center rounded-lg bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20">
    <Plus size={16} />
  </button>;
}

export function useAssistantTopics(main: RoomInfo | null, manager?: string, archiveOnly = false) {
  const client = useQueryClient();
  const { userId, homeserver, accessToken, syncGeneration } = useMatrixStore();
  const meta = useRoomMetaStore((state) => state.meta);
  const [selection, set] = useState<Selection>();
  const [archiveScope, showArchive] = useState('');
  const [saving, setSaving] = useState(false);
  const [filter, search] = useState('');
  const [error, report] = useState('');
  const { scope, url, directory, ready } = useTopicDirectory(main, manager, archiveOnly);
  const current = selection?.main === scope ? selection : undefined;
  const topics = ready
    ? [...directory.data!.topics].sort(
        (a, b) =>
          (meta[b.roomId]?.lastMessageTs ?? b.createdAt) - (meta[a.roomId]?.lastMessageTs ?? a.createdAt),
      )
    : [];
  const select = (topic?: Topic, draft?: string) => {
    report('');
    set({ main: scope, topic, draft });
  };
  const archived = topics.filter((t) => t.archivedAt);
  const browsingArchive = archiveOnly || (archiveScope === scope && archived.length > 0);
  const visibleTopics = topics.filter(t => !!t.archivedAt === browsingArchive);
  const matches = visibleTopics.filter(t => t.title.includes(filter));
  const active = ready ? topics.find(t => !t.archivedAt && t.id === current?.topic?.id) : undefined;
  const room =
    main && active
      ? { ...main, id: active.roomId, name: topics.find((t) => t.id === active.id)?.title || active.title }
      : main;
  const [focus, setFocus] = useState('');
  useEffect(() => {
    if (!ready || archiveOnly || !main || !room || saving) return;
    function navigate(event: Event) {
      const {room: id, destination: d} = (event as CustomEvent).detail;
      const key = d.action === 'open_page' ? d.target : d.scope;
      if (id !== room?.id || !['topic','new_chat','main_chat','chat_topics','archived_chats'].includes(key)) return;
      event.preventDefault();
      setFocus(scope);
      showArchive(key === 'archived_chats' ? scope : '');
      search('');
      if (key === 'new_chat') select(undefined, crypto.randomUUID());
      if (key === 'main_chat') select();
      if (key === 'topic' && d.target) {
        const matches = topics.filter(t => !t.archivedAt && t.title.includes(d.target));
        if (matches.length === 1) select(matches[0]);
        else search(d.target);
      }
    }
    window.addEventListener('agentteams:voice-room', navigate);
    return () => window.removeEventListener('agentteams:voice-room', navigate);
  });
  const reset = () => {
    set(undefined);
    search('');
    report('');
    setFocus('');
    showArchive('');
  };
  const valid = () =>
    useMatrixStore.getState().syncGeneration === syncGeneration &&
    useMatrixStore.getState().userId === userId;
  async function permanentlyDelete(t: Topic) {
    if (!main || saving || !t.archivedAt || !window.confirm(
      `永久删除「${t.title}」？将删除 Matrix 房间、聊天记录和助手会话数据，无法恢复。`,
    )) return;
    setSaving(true);
    report('');
    try {
      const query = new URLSearchParams({ mainRoomId: main.id, id: t.id });
      const receipt = await request<{ id: string; deleted: boolean }>(url + '&' + query, 'DELETE');
      if (receipt.id !== t.id || !receipt.deleted) throw Error();
      if (!valid()) return;
      consumeBufferedEvents(t.roomId);
      client.removeQueries({ queryKey: matrixMessageKey(t.roomId) });
      useRoomMetaStore.getState().forgetRoom(t.roomId);
      set((prev) => prev?.main === scope && prev.topic?.id === t.id ? undefined : prev);
      await directory.refetch({ throwOnError: true });
    } catch {
      if (valid()) {
        report('删除尚未确认，请稍后重试。');
        await directory.refetch();
      }
    } finally {
      setSaving(false);
    }
  }
  async function setArchived(t: Topic, value: boolean) {
    if (!main || saving) return;
    setSaving(true);
    report('');
    try {
      const updated = await request<Topic>(url, 'PATCH', { mainRoomId: main.id, id: t.id, archived: value });
      if (!valid()) return;
      if (updated.roomId !== t.roomId || !!updated.archivedAt !== value) throw Error();
      if (value) set((prev) => prev?.main === scope && prev.topic?.id === t.id ? undefined : prev);
      else { showArchive(''); search(''); }
      await directory.refetch({ throwOnError: true });
    } catch {
      if (valid()) report('会话状态更新失败，请刷新后重试');
    } finally {
      setSaving(false);
    }
  }
  const sidebar =
    main && ready && (archiveOnly || focus === scope) ? (
      <div className="space-y-2 p-1">
        {archiveOnly ? <h3 className="text-sm font-medium">{main.name}</h3> : <>
        <button className="flex items-center gap-1 p-2 text-xs text-muted-foreground" onClick={reset}>
          <ArrowLeft size={14} />
          返回助手列表
        </button>
        <div className="flex items-center gap-1">
          <button
            className="flex flex-1 items-center gap-2 truncate p-2 text-sm font-semibold"
            onClick={() => select()}
          >
            {main.name}
            <MessageCircle size={15} className="text-emerald-600" />
          </button>
          {archived.length > 0 && !browsingArchive && <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button aria-label="助手会话菜单" className="rounded p-2 hover:bg-muted"><Ellipsis size={16} /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => { showArchive(scope); search(''); }}>
                <Archive size={14} />已归档 ({archived.length})
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>}
          <button
            aria-label="新建对话"
            className="rounded-lg bg-emerald-500/10 p-2 text-emerald-600"
            onClick={() => { showArchive(''); select(undefined, crypto.randomUUID()); }}
          >
            <Plus size={16} />
          </button>
        </div>
        {visibleTopics.length === 0 ? (
          <p className="px-2 py-1 text-xs leading-5 text-muted-foreground">
            暂无其他会话，点击右上角「+」新建会话。
          </p>
        ) : <input
          aria-label="搜索会话"
          className="w-full rounded-lg bg-muted px-3 py-2 text-sm"
          placeholder="搜索会话"
          value={filter}
          onChange={(e) => search(e.target.value)}
        />}
        {browsingArchive && <button className="text-xs text-muted-foreground" onClick={() => { showArchive(''); search(''); }}>
          返回最近会话
        </button>}
        </>}
        {archiveOnly && archived.length === 0 && <p className="text-xs text-muted-foreground">暂无已归档会话</p>}
        {visibleTopics.length > 0 && matches.length === 0 && (
          <p className="px-2 text-xs text-muted-foreground">未找到匹配的会话</p>
        )}
        {matches.map((t) => (
            <div
              key={t.id}
              className={
                'flex items-center rounded-lg px-2 py-2 text-sm ' +
                (t.id === active?.id ? 'bg-emerald-500/10 text-emerald-700' : 'hover:bg-muted')
              }
            >
              <button
                className="min-w-0 flex-1 text-left"
                disabled={browsingArchive}
                onClick={async () => {
                  try {
                    await matrixApi.joinRoom(homeserver, accessToken, t.roomId);
                    if (valid()) select(t);
                  } catch {
                    report('无法进入会话');
                  }
                }}
              >
                <span className="flex items-center gap-1">
                  <span className="truncate">{t.title}</span>
                  {!!meta[t.roomId]?.unreadCount && (
                    <span className="size-1.5 shrink-0 rounded-full bg-red-500" />
                  )}
                  <time className="ml-auto text-xs text-muted-foreground">
                    {new Date(meta[t.roomId]?.lastMessageTs ?? t.createdAt).toLocaleTimeString('zh-CN', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </time>
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {meta[t.roomId]?.lastMessagePreview}
                </span>
              </button>
              <DropdownMenu modal={archiveOnly}>
                <DropdownMenuTrigger asChild>
                  <button aria-label="更多会话操作" disabled={saving} className="rounded p-2 text-muted-foreground hover:bg-muted">
                    <Ellipsis size={16} />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {!browsingArchive && <DropdownMenuItem onSelect={async () => {
                    const title = window.prompt('重命名会话', t.title)?.trim();
                    if (!title || !valid()) return;
                    if (Array.from(title).length > 64) return report('会话名称不能超过 64 个字');
                    try {
                      await request(url, 'PATCH', { mainRoomId: main.id, id: t.id, title });
                      await directory.refetch();
                    } catch {
                      report('重命名失败');
                    }
                  }}><Pencil size={14} />重命名</DropdownMenuItem>}
                  {!t.deleting && <DropdownMenuItem aria-label={browsingArchive ? '恢复会话' : '归档会话'}
                    onSelect={() => void setArchived(t, !browsingArchive)}>
                    {browsingArchive ? <ArchiveRestore size={15} /> : <Archive size={15} />}
                    {browsingArchive ? '恢复会话' : '归档会话'}
                  </DropdownMenuItem>}
                  {browsingArchive && <DropdownMenuItem className="text-destructive" onSelect={() => void permanentlyDelete(t)}>
                    <Trash2 size={14} />{t.deleting ? '重试删除' : '永久删除'}
                  </DropdownMenuItem>}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ))}
        {error && <p role="alert">{error}</p>}
      </div>
    ) : null;
  const draft =
    main && ready && current?.draft ? (
      <TopicDraft
        key={current.draft}
        id={current.draft}
        name={main.name}
        create={async (message) => {
          const topic = await request<Topic>(url, 'POST', {
            id: current.draft,
            mainRoomId: main.id,
            message: message.slice(0, 300),
          });
          if (!valid()) throw Error('登录已变化');
          await matrixApi.joinRoom(homeserver, accessToken, topic.roomId);
          return topic;
        }}
        done={(t) => {
          if (valid()) {
            set((old) => (old?.draft === current.draft ? { main: scope, topic: t } : old));
            void directory.refetch();
          }
        }}
      />
    ) : null;
  return {
    room,
    sidebar,
    loading: directory.isLoading,
    retry: directory.refetch,
    draft,
    enter: (id: string, create = false) => {
      reset();
      const target = JSON.stringify([homeserver, userId, syncGeneration, id]);
      setFocus(target);
      if (create) set({ main: target, draft: crypto.randomUUID() });
    },
  };
}

function ArchivedAssistant({ room, manager }: { room: RoomInfo; manager?: string }) {
  const archive = useAssistantTopics(room, manager, true);
  return archive.sidebar ?? <div className="p-2 text-sm text-muted-foreground">
    {room.name} · {archive.loading ? '加载中…' : <button onClick={() => void archive.retry()}>无法加载，重试</button>}
  </div>;
}

export function AssistantArchive({ rooms, managerFor }: { rooms: RoomInfo[]; managerFor: (_id: string) => string | undefined }) {
  const joined = rooms.filter(room => room.access === 'joined');
  if (!joined.length) return null;
  return <Dialog>
    <DialogTrigger asChild>
      <button className="ml-auto flex rounded-md p-2 text-muted-foreground hover:bg-muted" aria-label="所有助手的已归档会话" title="已归档会话">
        <Archive size={16} />
      </button>
    </DialogTrigger>
    <DialogContent aria-describedby={undefined}>
      <DialogTitle>已归档会话</DialogTitle>
      <div className="max-h-[65dvh] divide-y overflow-y-auto">
        {joined.map(room => <ArchivedAssistant key={room.id} room={room} manager={managerFor(room.id)} />)}
      </div>
    </DialogContent>
  </Dialog>;
}

function TopicDraft({
  id,
  name,
  create,
  done,
}: {
  id: string;
  name: string;
  create: (_message: string) => Promise<Topic>;
  done: (_topic: Topic) => void;
}) {
  const { homeserver, accessToken } = useMatrixStore();
  const [text, change] = useState('');
  const [files, attach] = useState<DraftAttachment[]>([]);
  const counter = useRef(0),
    lock = useRef(false);
  const [busy, sending] = useState(false);
  const [error, report] = useState<string | null>(null);
  return (
    <div className="flex min-h-0 flex-1 flex-col p-4">
      <div className="m-auto text-center">
        <MessageCircle className="mx-auto mb-3 text-emerald-600" />
        <strong>{name}</strong>
        <p className="text-sm text-muted-foreground">想聊点什么？</p>
      </div>
      <ChatComposer
        value={text}
        onChange={change}
        isSending={busy}
        sendError={error}
        disabled={busy}
        placeholder="发送消息…"
        attachments={files}
        onAttachFiles={(items) =>
          attach((prev) => [...prev, ...items.map((file) => ({ id: ++counter.current, file }))])
        }
        onRemoveAttachment={(i) => attach((prev) => prev.filter((a) => a.id !== i))}
        onSend={async (refs, input) => {
          const message = withFileReferences(
            (input ?? text).trim() || (refs?.length ? '引用工作空间文件' : ''),
            refs,
          );
          if (lock.current || (!message && !files.length)) return false;
          lock.current = true;
          sending(true);
          report(null);
          try {
            const t = await create(message || files[0].file.name);
            for (const { file, id: index } of files) {
              const upload = await matrixApi.uploadMedia(homeserver, accessToken, t.roomId, file);
              const image = file.type.startsWith('image/');
              await matrixApi.sendMessage(
                homeserver,
                accessToken,
                t.roomId,
                files.length === 1 && message ? message : file.name,
                {
                  topicTransaction: id + '_' + index,
                  ...(files.length === 1 && refs?.length ? { [FILE_REFS_CONTENT_KEY]: { refs } } : {}),
                  msgtype: image ? 'm.image' : 'm.file',
                  filename: file.name,
                  url: upload.content_uri,
                  info: { size: file.size, mimetype: file.type || 'application/octet-stream' },
                },
              );
            }
            if (message && files.length !== 1)
              await matrixApi.sendMessage(homeserver, accessToken, t.roomId, message, {
                topicTransaction: id,
                ...(refs?.length ? { [FILE_REFS_CONTENT_KEY]: { refs } } : {}),
              });
            done(t);
            return true;
          } catch {
            report('发送失败，请重试');
            return false;
          } finally {
            lock.current = false;
            sending(false);
          }
        }}
      />
    </div>
  );
}
