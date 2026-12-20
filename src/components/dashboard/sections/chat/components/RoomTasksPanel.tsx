'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useShallow } from 'zustand/react/shallow';
import { ChevronRight, CircleCheck, CircleX, Eye, ListTodo, Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { selectTasksByRooms, useTaskStore, type TaskEntry } from '@/lib/task-store';
import { getProjectWorkflow } from '@/lib/agentteams-projects-api';
import { isProjectMiss, workflowLiveFromProject } from '@/lib/chat-workflow-live';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useSectionStore } from '@/lib/section-store';
import { taskDetailHash } from '@/lib/nav-hash';
import type { BoardTask } from '@/hooks/use-task-board';
import { useApiTaskBoard } from '@/hooks/use-projects';
import { useHiddenTaskRoomIds } from '@/hooks/use-room-archive';
import { useSessionTick } from '@/hooks/use-worker-session-state';
import { formatElapsedDuration } from '@/lib/assistant-task-notes';
import { mainTasks, subtasksOf, subtaskProgress } from '@/lib/task-hierarchy';
import { TASK_STATUS, awaitsLeaderReview, taskStatus } from '@/lib/task-status';
import { TaskCollaborationActions } from '../../task-collaboration-actions';
import { completedTaskDuration, taskMetaQuery } from '../../task-detail-sheet';

const COMPLETE_STATUSES = new Set(['completed', 'success', 'done']);
const ERROR_STATUSES = new Set(['failed', 'error', 'cancelled', 'canceled']);

// Reserve two title lines and keep actions anchored when subtasks open.
const cardLayout = 'grid h-[204px] w-full min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[66px_minmax(0,1fr)_32px] gap-1.5 overflow-hidden rounded-xl border border-border/70 bg-card p-3 shadow-sm [&[hidden]]:hidden';

const filters = ['全部', '进行中', '待验收', '已完成'] as const;
type TaskFilter = typeof filters[number];

function matches(filter: TaskFilter, status: string | undefined, progress: { total: number; completed: number }) {
  if (filter === '全部') return true;
  const label = taskStatus(status, progress).label;
  return filter === label || (filter === '待验收' && label === 'Leader 验收中');
}

function StatusPill({ status, progress }: { status?: string; progress?: { total: number; completed: number } }) {
  const presentation = taskStatus(status, progress);
  const done = COMPLETE_STATUSES.has(status ?? '');
  const color = done ? 'var(--task-complete-accent)' : presentation.label === '进行中' ? '#2874d4'
    : status === 'submitted' || awaitsLeaderReview(status, progress) ? '#ac6709' : presentation.color;
  return <Badge variant="outline" className="max-w-full shrink-0 gap-1.5 text-xs" style={{ color: done ? 'var(--task-complete-text)' : color, borderColor: `color-mix(in srgb, ${color} 25%, transparent)`, backgroundColor: `color-mix(in srgb, ${color} 9%, transparent)` }}>{awaitsLeaderReview(status, progress) ? <Eye className="size-3" /> : <StepGlyph status={status} />}<span className="truncate">{presentation.label}</span></Badge>;
}

function StepGlyph({ status }: { status?: string }) {
  if (COMPLETE_STATUSES.has(status ?? '')) {
    return <CircleCheck className="size-3.5 shrink-0 text-[var(--task-complete-accent)]" strokeWidth={2.5} aria-hidden="true" />;
  }
  if (ERROR_STATUSES.has(status ?? '')) {
    return <CircleX style={{ color: TASK_STATUS.failed.color }} className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  if (status === 'in_progress' || status === 'running' || status === 'active') {
    return <Loader2 className="h-3 w-3 shrink-0 motion-safe:animate-spin [animation-duration:1.5s]" aria-hidden="true" />;
  }
  return <span style={{ backgroundColor: taskStatus(status).color }} className="h-2.5 w-2.5 shrink-0 rounded-full" aria-hidden="true" />;
}

function RoomTaskProgress({ completed, total, percent, steps }: {
  completed: number; total: number; percent: number;
  steps: { title?: string; name?: string; status?: string }[];
}) {
  const label = <span className="truncate">子任务 {completed}/{total} 已完成</span>;
  return <div className="relative min-w-0 text-xs text-muted-foreground">
    <div className="flex items-center justify-between gap-1">
      {steps.length ? <details className="group min-w-0">
        <summary className="flex cursor-pointer list-none items-center gap-1">
          {label}<ChevronRight className="size-3 shrink-0 group-open:rotate-90" />
        </summary>
        <ul aria-label="子任务列表" tabIndex={0} className="custom-scrollbar absolute inset-x-0 top-7 h-10 overflow-y-auto overscroll-contain">
          {steps.map((step, index) => {
            const name = step.title || step.name || '子任务 ' + (index + 1);
            return <li key={index} className="flex h-5 items-center gap-1.5">
              <StepGlyph status={step.status} /><span className="truncate" title={name}>{name}</span>
            </li>;
          })}
        </ul>
      </details> : label}
      <span className="shrink-0 tabular-nums">{percent}%</span>
    </div>
    <Progress
      className={`mt-1 h-1 bg-muted ${percent === 100 ? '[&_[data-slot=progress-indicator]]:bg-[var(--task-complete-accent)]' : '[&_[data-slot=progress-indicator]]:bg-blue-500'}`}
      aria-label="子任务进度"
      value={percent}
    />
  </div>;
}

const createdTimeFormat = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function RoomTaskTiming({ createdAt, elapsed }: { createdAt: number; elapsed?: string | null }) {
  return <div className="mt-1.5 grid gap-0.5 text-xs tabular-nums text-muted-foreground">
    {elapsed && <span className="truncate" title={elapsed}>{elapsed}</span>}
    {createdAt > 0 && <time className="ml-auto whitespace-nowrap" dateTime={new Date(createdAt).toISOString()}>创建 {createdTimeFormat.format(createdAt)}</time>}
  </div>;
}

/**
 * 房间任务卡：TaskEntry 来自本房间的 Matrix 工作流消息（底座实时事件），
 * 状态/节点用项目 workflow 正源 overlay（与接力卡同 queryKey，避免重复拉取）。
 * runId 不是项目时停探并保留消息快照 —— 不伪造项目状态。
 */
function RoomTaskCard({ task, now, filter }: { task: TaskEntry; now: number; filter: TaskFilter }) {
  const { data, isError, error } = useQuery({
    queryKey: ['chat-workflow-live', String(task.runId)],
    queryFn: () => getProjectWorkflow(task.runId, { includeTasks: true }),
    refetchInterval: (query) => (isProjectMiss(query.state.error) ? false : 15000),
    retry: false,
    staleTime: 5000,
  });
  const live = data ? workflowLiveFromProject(data) : null;
  const steps = live && live.steps.length > 0 ? live.steps : task.steps;
  const status = live?.status ?? task.status;
  const title = live?.title || task.title;
  const completed = steps.filter((step) => COMPLETE_STATUSES.has(step.status ?? '')).length;
  const percent = steps.length ? Math.round(completed / steps.length * 100) : COMPLETE_STATUSES.has(status ?? '') ? 100 : 0;
  const snapshotOnly = isError && !isProjectMiss(error);
  const elapsed = COMPLETE_STATUSES.has(task.status)
    ? `总耗时 ${formatElapsedDuration(Math.max(0, task.updatedAt - task.createdAt))}`
    : (status === 'running' || status === 'in_progress') && now >= task.createdAt
      ? `已用时 ${formatElapsedDuration(now - task.createdAt)}`
      : null;

  const openProjectDetail = () => {
    useHitlInboxStore.getState().setPendingProjectKey({
      id: data?.project_id || task.runId,
      ...(data?.team_id ? { team: data.team_id } : {}),
    });
    useSectionStore.getState().setActiveSection('tasks');
  };

  return (
    <article hidden={!matches(filter, status, { total: steps.length, completed })} aria-label={title} className={cardLayout}>
      <div className="flex min-w-0 flex-col-reverse items-start justify-end gap-1">
        <div className="w-full min-w-0">
          <p className="line-clamp-2 break-all text-sm font-semibold leading-snug" title={title}>{title}</p>
        </div>
        <StatusPill status={status} progress={{ total: steps.length, completed }} />
      </div>

      <div className="min-w-0 overflow-hidden has-[details[open]]:[&>div:last-child]:hidden">
        <RoomTaskProgress steps={steps} completed={completed} total={steps.length} percent={percent} />
        <RoomTaskTiming createdAt={task.createdAt} elapsed={elapsed} />
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-border/60">
        <span className="min-w-0 truncate text-xs text-muted-foreground">
          {data && <span className="ml-1 text-emerald-600 dark:text-emerald-400">已同步</span>}
          {snapshotOnly && <span className="ml-1 text-amber-600 dark:text-amber-400">快照</span>}
        </span>
        <Button
          type="button"
          size="sm"
          className="shrink-0 gap-1 px-2 text-xs"
          onClick={openProjectDetail}
        >
          查看项目详情 <ChevronRight className="size-3.5" aria-hidden="true" />
        </Button>
      </div>
    </article>
  );
}

/**
 * 聚合当前来源房间或执行房间的任务；Controller 每五秒刷新，Matrix
 * 工作流消息补充尚未进入任务索引的卡片。
 */
export type RoomTaskBoard = { tasks: BoardTask[]; isLoading?: boolean; degraded?: boolean };
const EMPTY_TASK_BOARD: RoomTaskBoard = { tasks: [] };

export function useRoomTaskData(roomId: string, board: RoomTaskBoard = EMPTY_TASK_BOARD) {
  const roomIds = useMemo(() => new Set([roomId]), [roomId]);
  const tasks = useTaskStore(useShallow((state) => selectTasksByRooms(state.tasks, roomIds)));
  const matches = useMemo(() => mainTasks(board.tasks).flatMap(task => {
    const primaryRoom = task.executionRoomId?.replace(/^room:/, '');
    const childRooms = subtasksOf(task, board.tasks).flatMap(child =>
      child.executionRoomId ? [child.executionRoomId.replace(/^room:/, '')] : [],
    );
    if (task.roomId?.replace(/^room:/, '') !== roomId && primaryRoom !== roomId && !childRooms.includes(roomId)) return [];
    return [{ task, executionRooms: primaryRoom ? [primaryRoom] : childRooms }];
  }).sort((a, b) => b.task.createdAt - a.task.createdAt), [board.tasks, roomId]);
  const hiddenRooms = useHiddenTaskRoomIds([...new Set(matches.flatMap(match => match.executionRooms))]);
  const roots = matches.filter(({ executionRooms }) =>
    executionRooms.length === 0 || executionRooms.some(id => !hiddenRooms.has(id)),
  ).map(({ task }) => task);
  // A Matrix snapshot must not restore a task hidden by its execution room's status.
  const snapshots = tasks.filter(task => !matches.some(({ task: root }) => root.runId === task.runId || root.projectId === task.runId));
  return { board, roots, snapshots, count: roots.length + snapshots.length };
}

export type RoomTaskData = ReturnType<typeof useRoomTaskData>;

export function RoomTasksPanel({ roomId, data }: { roomId: string; data?: RoomTaskData }) {
  return data ? <RoomTaskCards data={data} /> : <StandaloneRoomTasks roomId={roomId} />;
}

function StandaloneRoomTasks({ roomId }: { roomId: string }) {
  const board = useApiTaskBoard();
  const data = useRoomTaskData(roomId, board);
  return <RoomTaskCards data={data} />;
}

function RoomTaskCards({ data: { board, roots, snapshots } }: { data: RoomTaskData }) {
  const boardTasks = board.tasks;
  const [filter, setFilter] = useState<TaskFilter>('全部');
  const visible = roots.filter(root => matches(filter, root.status, subtaskProgress(root, boardTasks)));
  const now = useSessionTick();
  if (roots.length === 0 && snapshots.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <ListTodo className="h-8 w-8 text-muted-foreground/50" aria-hidden="true" />
        <p className="text-xs font-medium">{board.isLoading ? '正在加载任务…' : board.degraded ? '任务暂时无法加载' : '本空间还没有关联任务'}</p>
      </div>
    );
  }

  return (
    <div data-room-task-cards className="flex h-full flex-col bg-muted/25">
      <div role="group" aria-label="任务状态" className="flex shrink-0 items-center justify-between gap-0.5 px-2 py-2 text-xs">
        {filters.map(value => <button type="button" key={value} aria-pressed={filter === value}
          className="rounded-md px-1.5 py-1.5 whitespace-nowrap text-muted-foreground hover:bg-muted aria-pressed:bg-emerald-500/10 aria-pressed:text-emerald-700 dark:aria-pressed:text-emerald-300"
          onClick={() => setFilter(value)}>
          {value}{value === '全部' && ' ' + (roots.length + snapshots.length)}
        </button>)}
      </div>
      <div className="custom-scrollbar min-h-0 flex-1 space-y-2 overflow-y-auto px-2 pb-2 has-[article:not([hidden])]:[&>p]:hidden">
      {visible.map(root => <RoomBoardTaskCard key={`${root.teamId ?? ''}/${root.runId}`} root={root} tasks={boardTasks} now={now} />)}
      {snapshots.map((task) => (
        <RoomTaskCard filter={filter} key={task.runId} task={task} now={now} />
      ))}
      <p className="py-5 text-center text-xs text-muted-foreground">暂无对应任务</p>
      </div>
    </div>
  );
}

function RoomBoardTaskCard({ root, tasks, now }: { root: BoardTask; tasks: BoardTask[]; now: number }) {
  const knownDuration = completedTaskDuration(root);
  const detail = useQuery({
    ...taskMetaQuery(root.runId, root.teamId),
    enabled: root.status === 'completed' && !knownDuration && root.kind !== 'project-summary',
  });
  const duration = completedTaskDuration(root, detail.data);
  const progress = subtaskProgress(root, tasks);
  const percent = progress.total ? progress.percent : root.status === 'completed' ? 100 : 0;
  const createdAt = (detail.data?.created_at && new Date(detail.data.created_at).getTime()) || root.createdAt;
  const elapsed = root.status === 'completed'
    ? `总耗时 ${duration ?? (detail.isLoading ? '读取中…' : '暂无记录')}`
    : (root.status === 'in_progress' || root.status === 'submitted') && createdAt > 0 && now >= createdAt
      ? `已用时 ${formatElapsedDuration(now - createdAt)}`
      : null;
  return <article aria-label={root.title} className={cardLayout}>
    <div className="flex min-w-0 flex-col-reverse items-start justify-end gap-1">
      <h3 className="w-full min-w-0 line-clamp-2 break-all text-sm font-semibold leading-snug" title={root.title}>{root.title}</h3>
      <StatusPill status={root.status} progress={progress} />
    </div>
    <div className="min-w-0 overflow-hidden has-[details[open]]:[&>div:last-child]:hidden">
      <RoomTaskProgress steps={subtasksOf(root, tasks)} completed={progress.completed} total={progress.total} percent={percent} />
      <RoomTaskTiming createdAt={createdAt} elapsed={elapsed} />
    </div>
    <div className="custom-scrollbar overflow-y-auto [overflow-wrap:anywhere]">
      <TaskCollaborationActions task={root} tasks={tasks} compact>
        <Button asChild size="sm" variant="ghost" className="ml-auto h-8 px-2 text-xs text-foreground">
          <a href={taskDetailHash(root.runId, root.teamId)}>查看详情 <ChevronRight className="size-3.5" aria-hidden="true" /></a>
        </Button>
      </TaskCollaborationActions>
    </div>
  </article>;
}
