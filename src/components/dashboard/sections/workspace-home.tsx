'use client';

import { useState, useSyncExternalStore } from 'react';
import {
  Box,
  Layers,
  Network,
  BookOpen,
  FileText,
  Users,
  Check,
  Bot,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useListPagination } from '@/components/dashboard/list-pagination';

import { useModels } from '@/hooks/use-agentteams-models';
import { useSkills } from '@/hooks/use-skill-center';
import { useMcpServers } from '@/hooks/use-agentteams-mcps';
import { useSectionStore } from '@/lib/section-store';
import { openChatRoom } from '@/lib/open-chat-room';
import { useMatrixStore } from '@/lib/matrix-store';
import { openNotificationTarget } from '@/lib/notification-nav';
import { useNotificationStore } from '@/lib/notification-store';
import { mainTasks, subtaskProgress } from '@/lib/task-hierarchy';
import { taskStatus } from '@/lib/task-status';
import { selectConfirmationList, useHitlInboxStore } from '@/lib/hitl-inbox';
import { HomeAssistantComposer, useHomeAssistant } from './home-assistant-composer';
import { seedChatDraft } from './chat/hooks/usePersistedDraft';
import type { BoardTask } from '@/hooks/use-task-board';
import type { TeamResponse, ManagerResponse } from '@/lib/agentteams-api';
import styles from './workspace-home.module.css';

import { taskDetailHash } from '@/lib/nav-hash';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useChatRoomAccess } from '@/hooks/use-chat-room-access';
import { conversationStorageKey } from './chat/agent-conversations';
import { HomeApproval } from './home-approval';
import type { WorkerResponse } from '@/lib/agentteams-api';

import { useQuery } from '@tanstack/react-query';
import { matrixApi } from '@/lib/matrix-api';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { isTeamAdmin } from '@/lib/team-access';
import { buildRooms } from './chat/room-builders';
import { AccountAvatar } from '../account-avatar';

const time = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const subscribe = () => () => {};
const timestamp = (task: BoardTask) => task.completedAt ?? task.createdAt;
function watchSize(update: () => void) {
  window.addEventListener('resize', update);
  return () => window.removeEventListener('resize', update);
}

const openTask = (task: BoardTask) => {
  window.location.hash = taskDetailHash(task.runId, task.teamId);
};
const navigate = (section: string) => useSectionStore.getState().setActiveSection(section);

export function WorkspaceHome({
  teams,
  managers,
  workers,
  workerCount,
  tasks,
  loading,
  degraded,
}: {
  teams?: TeamResponse[];
  managers?: ManagerResponse[];
  workers?: WorkerResponse[];
  workerCount?: number;
  tasks: BoardTask[];
  loading: boolean;
  degraded: boolean;
}) {
  const assistant = useHomeAssistant(managers, teams);
  const level = useAgentTeamsStore((s) => s.userLevel);
  const user = useAgentTeamsStore((s) => s.sessionUser);
  const { isLoggedIn, userId, homeserver, previousLogin, historySession, accessToken } = useMatrixStore();
  const recipient = isLoggedIn ? userId : '';
  const access = useChatRoomAccess();
  const key = conversationStorageKey(homeserver, recipient);
  const remembered = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return key && localStorage.getItem(key + ':assistants');
      } catch {
        return null;
      }
    },
    () => null,
  );
  const meta = useRoomMetaStore((s) => s.meta);
  const assistants = buildRooms(workers, teams, managers).filter(
    (room) =>
      room.agentRole &&
      access.state === 'joined' &&
      access.joinedRooms?.includes(room.id) &&
      (room.agentRole === 'leader' ? room.team && isTeamAdmin(room.team, user, recipient) : level >= 3),
  );
  // The first sync often has only ten events per room. Limit the fallback to
  // accessible assistant DMs and request no state or presence data.
  const ids = assistants.map((room) => room.id).sort();
  const history = useQuery({
    queryKey: ['home-last-assistant', historySession, ids],
    enabled:
      !!recipient && !!accessToken && ids.length > 0 && !assistants.some((room) => meta[room.id]?.lastSentTs),
    staleTime: 60000,
    retry: false,
    queryFn: async () => {
      const filter = JSON.stringify({
        presence: { types: [] },
        account_data: { types: [] },
        room: {
          rooms: ids,
          state: { types: [] },
          ephemeral: { types: [] },
          account_data: { types: [] },
          timeline: { types: ['m.room.message'], senders: [recipient], limit: 50 },
        },
      });
      const data = await matrixApi.sync(homeserver, accessToken, undefined, 0, filter);
      return (
        ids
          .map((id) => ({
            id,
            ts: Math.max(
              0,
              ...(data.rooms?.join?.[id]?.timeline?.events ?? [])
                .filter((e) => e.sender === recipient && e.type === 'm.room.message')
                .map((e) => e.origin_server_ts),
            ),
          }))
          .filter((r) => r.ts > 0)
          .sort((a, b) => b.ts - a.ts)[0]?.id ?? null
      );
    },
  });
  const recent =
    assistants
      .filter((room) => meta[room.id]?.lastSentTs)
      .sort((a, b) => (meta[b.id].lastSentTs ?? 0) - (meta[a.id].lastSentTs ?? 0))[0] ??
    assistants.find((room) => room.id === history.data) ??
    assistants.find((room) => room.id === remembered);
  const hour = useSyncExternalStore(
    subscribe,
    () => new Date().getHours(),
    () => -1,
  );
  const notifications = useNotificationStore((s) => s.notifications);
  const messages = notifications.filter((n) => recipient && n.kind === 'assistant' && n.recipientId === recipient);
  const unread = messages
    .filter(
      (n) => !n.read && (!n.sourceTimestamp || n.sourceTimestamp > (meta[n.roomId ?? '']?.mentionReadTs ?? 0)),
    )
    .sort((a, b) => b.timestamp - a.timestamp);
  const [allMessages, setAllMessages] = useState(false);
  const reminders = useListPagination(
    allMessages ? [...messages].sort((a,b) => b.timestamp - a.timestamp) : unread,
    3, JSON.stringify([recipient, allMessages]),
  );
  const models = useModels();
  const skills = useSkills();
  const tools = useMcpServers();
  const assets = [
    {
      id: 'models',
      label: '模型',
      icon: Box,
      count: models.isSuccess && !models.isPlaceholderData ? models.data?.length : '—',
    },
    {
      id: 'skills',
      label: '技能',
      icon: Layers,
      count: skills.isSuccess && !skills.isPlaceholderData ? skills.data?.total : '—',
    },
    {
      id: 'tools',
      label: 'MCP 工具',
      icon: Network,
      count: tools.isSuccess && !tools.isPlaceholderData ? tools.data?.length : '—',
    },
    { id: 'knowledge', label: '知识库', icon: BookOpen, count: null },
    ...(level >= 2 ? [{ id: 'files', label: '文件', icon: FileText, count: null }] : []),
  ];
  const roots = mainTasks(tasks);
  const ready = !loading && !degraded;
  const activity = ready ? [...roots].sort((a, b) => timestamp(b) - timestamp(a)) : [];
  const confirmations = useHitlInboxStore((s) => s.confirmations);
  const pending = selectConfirmationList(confirmations);
  const [approval, setApproval] = useState<string>();
  const [expanded, setExpanded] = useState(false);
  const reviews = activity.filter(
    (t) => t.status === 'submitted' && !pending.some((p) => p.reviewTaskId === t.runId),
  );
  const attention = [
    ...pending.map((item) => ({
      id: item.id,
      title: item.question || '确认 ' + item.toolName,
      meta: item.sender.split(':')[0].replace(/^@/, '') + ' · ' + time.format(item.timestamp),
      action: item.question ? '待回复' : '待审批',
      open: () => {
        if (!item.question) return setApproval(item.id);
        useSectionStore.setState({ reminderTarget: { roomId: item.roomId, eventId: item.eventId } });
        openChatRoom(item.roomId);
      },
    })),
    ...reviews.map((task) => ({
      id: JSON.stringify(['review', task.teamId, task.runId]),
      title: task.title,
      meta: task.teamId,
      action: '待验收',
      open: () => openTask(task),
    })),
  ];
  const done = activity.filter(
    (t) => t.status === 'completed' && (!previousLogin || (t.completedAt ?? 0) > previousLogin),
  ).length;
  const taskLimit = useSyncExternalStore(
    watchSize,
    () => window.innerWidth < 1100 ? 5 : Math.min(12, Math.max(5, Math.floor((window.innerHeight - 450) / 79))),
    () => 5,
  );
  const teamRooms = attention.length || access.state !== 'joined' ? [] : (teams ?? [])
    .filter((team) => team.teamRoomID && access.joinedRooms?.includes(team.teamRoomID))
    .map((team) => {
      const items = activity.filter((task) => task.teamId === team.name);
      return {
        room: team.teamRoomID,
        label: team.teamName || team.name,
        active: items.filter((task) => task.status === 'in_progress').length,
        latest: items.length ? timestamp(items[0]) : 0,
      };
    })
    .sort((a, b) => b.latest - a.latest || a.label.localeCompare(b.label))
    .slice(0, 3);
  const hasSide = !!(attention.length || unread.length || teamRooms.length);
  return (
    <div className={styles.home}>
      <section aria-label="你的协作工作区" className={styles.hero}>
        <div>
          <h1>
            {hour < 0 ? '你好' : hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好'}
            {user || recipient ? '，' + (user || recipient.slice(1).split(':')[0]) : ''}
          </h1>
          <p>
            {ready && done > 0 && (previousLogin ? '上次登录后，' : '') + '助手们完成了 ' + done + ' 个任务。'}
            {attention.length > 0 ? (
              <a
                href="#home-attention"
                onClick={(e) => {
                  e.preventDefault();
                  document.getElementById('home-attention')?.focus();
                }}
              >
                有 {attention.length} 件事等你确认 ›
              </a>
            ) : unread.length ? (
              '有 ' + unread.length + ' 条助手消息未读。'
            ) : ready ? (
              '暂时没有需要你处理的事项。'
            ) : (
              ''
            )}
          </p>
        </div>
        {recent && (
          <button onClick={() => openChatRoom(recent.id)}>
            {recent.workerName ? (
              <AccountAvatar kind="agent" name={recent.workerName} label={recent.name} className="size-10" />
            ) : (
              <Bot size={23} />
            )}
            <span>
              {recent.name}
              <small>继续对话 ›</small>
            </span>
          </button>
        )}
      </section>
      {assistant && (
        <HomeAssistantComposer
          key={JSON.stringify([
            assistant.homeserver,
            assistant.userId,
            assistant.syncGeneration,
            assistant.roomId,
          ])}
          assistant={assistant}
        >
          {['今天先做什么', '生成本周周报'].map((text) => (
            <button
              key={text}
              className={styles.command}
              type="button"
              onClick={() => {
                seedChatDraft(assistant.roomId, text);
                openChatRoom(assistant.roomId);
              }}
            >
              {text}
            </button>
          ))}
        </HomeAssistantComposer>
      )}
      <section className={styles.assets}>
        <h2>工作区资产</h2>
        {assets.map(({ id, label, icon: Icon, count }) => (
          <button key={id} onClick={() => navigate(id)}>
            <Icon size={18} />
            {label} {count}
            <ChevronRight size={14} />
          </button>
        ))}
      </section>
      <div className={hasSide ? styles.grid : undefined}>
        <section className={styles.card}>
          <header>
            <h2>任务动态</h2>
            <button onClick={() => navigate('tasks')}>
              任务看板 <ChevronRight />
            </button>
          </header>
          {loading ? (
            <p>正在加载任务…</p>
          ) : degraded ? (
            <p>任务暂时无法加载，请稍后重试。</p>
          ) : !activity.length ? (
            <p>暂无任务动态</p>
          ) : (
            activity.slice(0, taskLimit).map((task) => {
              const progress = subtaskProgress(task, tasks);
              const status = taskStatus(task.status, progress);
              const date = new Date(timestamp(task));
              return (
                <button
                  className={styles.task}
                  key={JSON.stringify([task.teamId, task.runId])}
                  onClick={() => openTask(task)}
                >
                  <i data-done={task.status === 'completed'}>
                    {task.status === 'completed' && <Check size={13} />}
                  </i>
                  <span title={task.title}>
                    {task.title}
                    <small>
                      {teams?.find((t) => t.name === task.teamId)?.teamName || task.teamId || '协作任务'}
                    </small>
                  </span>
                  {task.status === 'in_progress' && progress.total > 0 && progress.completed < progress.total ? (
                    <span className={styles.progress}>
                      <progress value={progress.completed} max={progress.total} />
                      {progress.completed}/{progress.total}
                    </span>
                  ) : (
                    <span>{status.label}</span>
                  )}
                  <time title={date.toLocaleString()}>
                    {date.toDateString() === new Date().toDateString()
                      ? time.format(date)
                      : date.getMonth() + 1 + '/' + date.getDate()}
                  </time>
                  <ChevronRight />
                </button>
              );
            })
          )}
          <footer>
            <Users size={16} />
            {teams?.length ?? '—'} 个团队 ·{' '}
            {managers && workerCount !== undefined ? workerCount + managers.length : '—'} 个 Agent ·{' '}
            {ready ? roots.length : '—'} 个任务
          </footer>
        </section>
        {hasSide && (
          <div className={styles.side}>
            {!!attention.length && (
              <section id="home-attention" tabIndex={-1} className={styles.card}>
                <header>
                  <h2>需要你关注</h2>
                  {attention.length > 3 && (
                    <button onClick={() => setExpanded(!expanded)}>
                      {expanded ? '收起' : '全部 ' + attention.length}
                      <ChevronRight />
                    </button>
                  )}
                </header>
                {attention.slice(0, expanded ? undefined : 3).map((item) => (
                  <button key={item.id} className={styles.row} onClick={item.open}>
                    <span title={item.title}>
                      {item.title}
                      <small>{item.meta}</small>
                    </span>
                    <em>{item.action} ›</em>
                  </button>
                ))}
              </section>
            )}
            {!!unread.length && (
              <section className={styles.card} aria-label="助手主动消息">
                <header>
                  <h2>助手主动消息</h2>
                  <button onClick={() => setAllMessages(!allMessages)}>
                    {allMessages ? '收起' : '全部'} <ChevronRight />
                  </button>
                </header>
                <small>
                  {!!previousLogin &&
                    '上次登录后收到 ' +
                      messages.filter((n) => (n.sourceTimestamp ?? 0) > previousLogin).length +
                      ' 条，当前 '}
                  <span>{unread.length} 条未读</span>
                </small>
                {reminders.items.map((n) => (
                  <button
                    key={n.id}
                    className={styles.row}
                    aria-label={'查看' + n.title}
                    onClick={() => {
                      if (openNotificationTarget(n)) useNotificationStore.getState().markAsRead(n.id);
                    }}
                  >
                    {n.senderId ? (
                      <AccountAvatar
                        kind="agent"
                        name={
                          workers?.find((w) => w.matrixUserID === n.senderId)?.name ??
                          managers?.find((m) => m.matrixUserID === n.senderId)?.name ??
                          n.senderId.slice(1).split(':')[0]
                        }
                        label={n.title}
                        className="size-9 rounded-[10px]"
                      />
                    ) : (
                      <Bot size={20} />
                    )}
                    <span className={styles.preview}>
                      {n.title.replace(/发来一条提醒$/, '')}
                      <small>
                        {n.message
                          .replace(/^#{1,6}\s+/, '')
                          .replace(/\*\*([\s\S]*?)\*\*|\x60([^\x60]+)\x60/g, '$1$2')}
                      </small>
                    </span>
                    <time>{time.format(n.timestamp)}</time>
                  </button>
                ))}
                {reminders.totalPages > 1 && (
                  <footer>
                    <button
                      aria-label="上一页提醒"
                      disabled={reminders.page === 1}
                      onClick={() => reminders.onChange(reminders.page - 1)}
                    >
                      <ChevronLeft />
                    </button>
                    {reminders.page}/{reminders.totalPages}
                    <button
                      aria-label="下一页提醒"
                      disabled={reminders.page === reminders.totalPages}
                      onClick={() => reminders.onChange(reminders.page + 1)}
                    >
                      <ChevronRight />
                    </button>
                  </footer>
                )}
              </section>
            )}
            {!!teamRooms.length && (
              <section className={styles.card}>
                <header>
                  <h2>我的团队</h2>
                  <button onClick={() => navigate('my-teams')}>全部 <ChevronRight /></button>
                </header>
                {teamRooms.map((team) => (
                  <button key={team.room} className={styles.row} onClick={() => openChatRoom(team.room)}>
                    <Users className={styles.teamIcon} />
                    <span>{team.label}</span>
                    <small>{team.active ? team.active + ' 个任务进行中' : '进入群聊'}</small>
                    <ChevronRight />
                  </button>
                ))}
              </section>
            )}
          </div>
        )}
      </div>
      {approval && confirmations[approval] && (
        <HomeApproval key={approval} item={confirmations[approval]} close={() => setApproval(undefined)} />
      )}
    </div>
  );
}
