'use client';
import { useState, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MessageCircle, Plus, ArrowLeft, Pencil } from 'lucide-react';
import { useMatrixStore } from '@/lib/matrix-store';
import { apiUrl } from '@/lib/api-base';
import { matrixApi } from '@/lib/matrix-api';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { FILE_REFS_CONTENT_KEY, withFileReferences } from '@/lib/file-refs';
import { ChatComposer } from './chat-composer';
import type { DraftAttachment } from './draft-attachment';
import type { RoomInfo } from './room-info';

type Topic = { id: string; roomId: string; title: string; createdAt: number };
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

export function useAssistantTopics(main: RoomInfo | null, manager?: string) {
  const { userId, homeserver, accessToken, syncGeneration } = useMatrixStore();
  const meta = useRoomMetaStore((state) => state.meta);
  const [selection, set] = useState<Selection>();
  const [filter, search] = useState('');
  const [error, report] = useState('');
  const scope = JSON.stringify([homeserver, userId, syncGeneration, main?.id]);
  const current = selection?.main === scope ? selection : undefined;
  const url =
    apiUrl('/api/agentteams/assistant/conversations') + '?' +
    new URLSearchParams(main?.team ? { team: main.team.name } : { manager: manager || 'default' });
  const directory = useQuery({
    queryKey: ['assistant-topics', scope, url],
    enabled: !!main?.agentRole && main.access === 'joined',
    queryFn: () => request<Directory>(url),
    retry: false,
    refetchInterval: 30000,
  });
  const ready = !!main && directory.data?.mainRoomId === main.id;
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
  const active = ready ? current?.topic : undefined;
  const room =
    main && active
      ? { ...main, id: active.roomId, name: topics.find((t) => t.id === active.id)?.title || active.title }
      : main;
  const [focus, setFocus] = useState('');
  const reset = () => {
    set(undefined);
    search('');
    report('');
    setFocus('');
  };
  const valid = () =>
    useMatrixStore.getState().syncGeneration === syncGeneration &&
    useMatrixStore.getState().userId === userId;
  const sidebar =
    main && ready && focus === scope ? (
      <div className="space-y-2 p-1">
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
          <button
            aria-label="新建对话"
            className="rounded-lg bg-emerald-500/10 p-2 text-emerald-600"
            onClick={() => select(undefined, crypto.randomUUID())}
          >
            <Plus size={16} />
          </button>
        </div>
        <input
          aria-label="搜索会话"
          className="w-full rounded-lg bg-muted px-3 py-2 text-sm"
          placeholder="搜索会话"
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
        {topics
          .filter((t) => t.title.includes(filter))
          .map((t) => (
            <div
              key={t.id}
              className={
                'flex items-center rounded-lg px-2 py-2 text-sm ' +
                (t.id === active?.id ? 'bg-emerald-500/10 text-emerald-700' : 'hover:bg-muted')
              }
            >
              <button
                className="min-w-0 flex-1 text-left"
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
              <button
                aria-label="重命名"
                className="p-1 text-muted-foreground"
                onClick={async () => {
                  const title = window.prompt('会话名称', t.title)?.trim();
                  if (!title) return;
                  try {
                    await request(url, 'PATCH', { mainRoomId: main.id, id: t.id, title });
                    await directory.refetch();
                  } catch {
                    report('重命名失败');
                  }
                }}
              >
                <Pencil size={13} />
              </button>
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
    draft,
    enter: (id: string) => {
      reset();
      setFocus(JSON.stringify([homeserver, userId, syncGeneration, id]));
    },
  };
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
                image && files.length === 1 && message ? message : file.name,
                {
                  topicTransaction: id + '_' + index,
                  msgtype: image ? 'm.image' : 'm.file',
                  filename: file.name,
                  url: upload.content_uri,
                  info: { size: file.size, mimetype: file.type },
                },
              );
            }
            if (message && !(files.length === 1 && files[0].file.type.startsWith('image/')))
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
