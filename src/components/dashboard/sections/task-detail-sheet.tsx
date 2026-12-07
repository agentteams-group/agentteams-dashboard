'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale } from '@/lib/dashboard-locale';
import { useQueryClient } from '@tanstack/react-query';
import { Activity, AlertTriangle, ChevronUp, CircleCheck, CircleX, Clock, Eye, Loader2, MessageSquareReply, RotateCcw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import type { DagNodeColor } from '@/components/dashboard/project-dag-svg';
import type { BoardTask, TaskStatus, ProjectStatus } from '@/hooks/use-task-board';
import { apiUrl, requestJson } from '@/lib/api-base';
import type { TaskTransition } from '@/lib/agentteams-projects-api';
import { ApiError } from '@/lib/api-error';
import { openChatRoom } from '@/lib/open-chat-room';
import { OUTCOME_COLOR } from '@/lib/status-colors';
import { subtasksOf, subtaskProgress } from '@/lib/task-hierarchy';
import { awaitsLeaderReview, taskStatus } from '@/lib/task-status';
import { formatElapsedDuration } from '@/lib/assistant-task-notes';
import { TaskArchiveAction } from './chat/room-archive';
import { TaskCollaborationActions } from './task-collaboration-actions';
import { TaskCancelAction } from './task-cancel-action';
import { UNCANCELLABLE_STATUSES } from './projects/workflow-config';

export const TASK_STATUS_COLUMNS: Array<{
  key: TaskStatus;
  label: string;
  description: string;
  color: string; // tailwind text/bg
  icon: typeof CircleCheck;
}> = [
  {
    key: 'pending',
    get label() { return tr('待办'); },
    get description() { return tr('已交给团队 Leader，等待分析、拆分和派发'); },
    color: 'text-muted-foreground bg-muted border-border',
    icon: Clock,
  },
  {
    key: 'assigned',
    get label() { return tr('已派发'); },
    get description() { return tr('Leader 已拆分并派发给 Worker，等待接单'); },
    color: 'text-foreground bg-muted border-border',
    icon: ChevronUp,
  },
  {
    key: 'in_progress',
    get label() { return tr('进行中'); },
    get description() { return tr('Worker 正在执行'); },
    color: 'text-status-running bg-status-running/5 border-status-running/15',
    icon: Loader2,
  },
  {
    key: 'submitted',
    get label() { return tr('待验收'); },
    get description() { return tr('已提交结果，等待验收'); },
    color: 'text-status-waiting bg-status-waiting/5 border-status-waiting/15',
    icon: CircleCheck,
  },
  {
    key: 'completed',
    get label() { return tr('已完成'); },
    get description() { return tr('Worker 报完成,Manager 已确认'); },
    color: 'text-status-done bg-status-done/5 border-status-done/15',
    icon: CircleCheck,
  },
  {
    key: 'revision',
    get label() { return tr('需修订'); },
    get description() { return tr('Manager 验收未通过,打回重做'); },
    color: 'text-status-waiting bg-status-waiting/5 border-status-waiting/15',
    icon: RotateCcw,
  },
  {
    key: 'failed',
    get label() { return tr('失败'); },
    get description() { return tr('执行失败,需要人工介入'); },
    color: 'text-status-failed bg-status-failed/5 border-status-failed/15',
    icon: CircleX,
  },
  {
    key: 'blocked',
    get label() { return tr('阻塞'); },
    get description() { return tr('等待依赖项完成或外部解锁'); },
    color: 'text-status-waiting bg-status-waiting/5 border-status-waiting/15',
    icon: AlertTriangle,
  },
  {
    key: 'cancelled',
    get label() { return tr('已取消'); },
    get description() { return tr('任务已终止，不再执行'); },
    color: 'text-muted-foreground bg-muted border-border',
    icon: CircleX,
  },
  {
    key: 'unknown',
    get label() { return tr('未知'); },
    get description() { return tr('状态未知'); },
    color: 'text-muted-foreground bg-muted border-border',
    icon: Eye,
  },
];

export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = {
  get planning() { return tr('规划中'); },
  get active() { return tr('进行中'); },
  get paused() { return tr('已暂停'); },
  get completed() { return tr('已完成'); },
  get unknown() { return tr('未知'); },
};

const OUTCOME_LABEL: Record<NonNullable<BoardTask['outcome']>, string> = {
  get SUCCESS() { return tr('成功'); },
  get SUCCESS_WITH_NOTES() { return tr('成功 (附注)'); },
  get REVISION_NEEDED() { return tr('需修订'); },
  get BLOCKED() { return tr('阻塞'); },
};

export const DAG_NODE_FILL: Record<string, DagNodeColor> = {
  pending: { fill: 'rgba(148,163,184,0.12)', stroke: '#94a3b8', text: '#94a3b8' },
  assigned: { fill: 'rgba(148,163,184,0.18)', stroke: '#94a3b8', text: '#cbd5e1' },
  in_progress: { fill: 'rgba(203,147,0,0.12)', stroke: '#CB9300', text: '#CB9300' },
  submitted: { fill: 'rgba(82,125,165,0.12)', stroke: '#527DA5', text: '#527DA5' },
  revision: { fill: 'rgba(245,158,11,0.14)', stroke: '#f59e0b', text: '#fbbf24' },
  completed: { fill: 'rgba(0,150,106,0.12)', stroke: '#00966A', text: '#00966A' },
  failed: { fill: 'rgba(239,68,68,0.14)', stroke: '#ef4444', text: '#f87171' },
  blocked: { fill: 'rgba(249,115,22,0.14)', stroke: '#f97316', text: '#fdba74' },
  unknown: { fill: 'rgba(148,163,184,0.08)', stroke: '#64748b', text: '#94a3b8' },
};

export function StatusBadge({ status, progress }: { status: TaskStatus; progress?: { total: number; completed: number } }) {
  const { t } = useDashboardLocale();
  const cfg = TASK_STATUS_COLUMNS.find((c) => c.key === status);
  if (!cfg) {
    return <Badge variant="outline" className="text-xs">{t('未知')}</Badge>;
  }
  const reviewing = awaitsLeaderReview(status, progress);
  const Icon = reviewing ? Eye : cfg.icon;
  const presentation = taskStatus(status, progress);
  return (
    <Badge variant="outline" className="text-xs gap-1.5" style={{ color: presentation.color, borderColor: `color-mix(in srgb, ${presentation.color} 25%, transparent)`, backgroundColor: `color-mix(in srgb, ${presentation.color} 9%, transparent)` }}>
      <Icon className={`h-3 w-3 ${status === 'in_progress' && !reviewing ? 'motion-safe:animate-spin' : ''}`} />
      {t(presentation.label)}
    </Badge>
  );
}

export function OutcomeBadge({ outcome }: { outcome: BoardTask['outcome'] }) {
  const { t } = useDashboardLocale();
  if (!outcome) return null;
  return (
    <Badge className={`text-xs border ${OUTCOME_COLOR[outcome]}`}>
      {t(OUTCOME_LABEL[outcome])}
    </Badge>
  );
}

export function TaskTraceLink({ task, teamId = task.teamId }: { task: BoardTask; teamId?: string }) {
  const { t: translate } = useDashboardLocale();
  if (task.kind === 'project-summary') return null;
  const query = new URLSearchParams({ task: task.parentTaskId || task.runId });
  if (teamId) query.set('team', teamId);
  return <Button asChild variant="ghost" size="icon" className="size-8 text-muted-foreground">
    <a href={`#console/governance/tracing?${query}`} aria-label={translate('查看任务 Trace')} title={translate('查看任务 Trace')}
      onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
      <Activity className="size-3.5" aria-hidden="true" />
    </a>
  </Button>;
}

export function TaskRoomActions({ task, tasks = [], compact = false }: { task: BoardTask; tasks?: BoardTask[]; compact?: boolean }) {
  const { t } = useDashboardLocale();
  const queryClient = useQueryClient();
  const children = subtasksOf(task, tasks);
  const projectSummary = task.kind === 'project-summary';
  const cancellable = (item: BoardTask) => item.status !== 'unknown' && !UNCANCELLABLE_STATUSES.has(item.status);
  const projectTasks = (projectSummary ? children : [task]).filter(cancellable);
  const cancelTarget = task.kind === 'main' && cancellable(task) ? { taskId: task.runId, teamId: task.teamId }
    : task.kind !== 'main' && task.projectId && projectTasks.length ? { projectId: task.projectId, taskIds: projectTasks.map(item => item.runId), teamId: task.teamId }
    : null;
  const executionTasks = [
    ...((task.executionRoomId || (!children.length && !projectSummary)) ? [task] : []),
    ...children,
  ].filter(item => item.executionRoomId || item.status !== 'pending');

  return <TaskCollaborationActions task={task} tasks={tasks} compact={compact}>
      {task.roomId && <Button variant="ghost" size={compact ? 'icon' : 'sm'} className={compact ? 'size-8 text-muted-foreground' : 'text-xs text-muted-foreground'} aria-label={t('查看来源会话')} title={t('查看来源会话')} onKeyDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); openChatRoom(task.roomId); }}><MessageSquareReply className="size-3.5" />{!compact && t('查看来源会话')}</Button>}
      {compact && <TaskTraceLink task={task} />}
      {cancelTarget && <TaskCancelAction key={task.runId} title={task.title} target={cancelTarget} compact={compact} projectSummary={projectSummary} />}
      {executionTasks.length > 0 && <TaskArchiveAction title={task.title} active={task.status === 'in_progress' || children.some(child => child.status === 'in_progress')} resolveRooms={async () => {
        const rooms = await Promise.all(executionTasks.map(async item => {
          if (item.executionRoomId) return item.executionRoomId.replace(/^room:/, '');
          try {
            const meta = await queryClient.fetchQuery(taskMetaQuery(item.runId, item.teamId));
            return meta.room_id?.replace(/^room:/, '');
          } catch (error) {
            if (error instanceof ApiError && error.status === 404) return;
            throw error;
          }
        }));
        return rooms.filter((room): room is string => Boolean(room));
      }} />}
  </TaskCollaborationActions>;
}

export interface TaskMetaDetail {
  tasks?: Array<{ task_id: string; title?: string; status: string; assigned_to?: string; depends_on?: string[]; spec?: string; rework_of?: string }>;
  created_at?: string | number;
  completed_at?: string | number;
  history?: TaskTransition[];
  room_id?: string;
  status?: string;
  summary?: string;
  description?: string;
  spec?: string;
  spec_path?: string;
  result_summary?: string;
  result_path?: string;
  deliverables?: Array<string | { name?: string; path?: string; description?: string }>;
}

export function taskMetaQuery(taskId: string, teamId?: string) {
  const query = teamId ? `?team=${encodeURIComponent(teamId)}` : '';
  return {
    queryKey: ['task-detail', taskId, teamId],
    queryFn: ({ signal }: { signal: AbortSignal }) => requestJson<TaskMetaDetail>(apiUrl(`/api/agentteams/tasks/${encodeURIComponent(taskId)}/meta${query}`), signal),
    staleTime: 15000,
    retry: false,
  };
}

export function completedTaskDuration(task: BoardTask, meta?: TaskMetaDetail) {
  if (task.status !== 'completed') return null;
  const created = meta?.created_at ? new Date(meta.created_at).getTime() : task.createdAt;
  const completion = meta?.completed_at ?? meta?.history?.findLast(event => event.to === 'completed')?.ts;
  const completed = completion ? new Date(completion).getTime() : task.completedAt;
  return created > 0 && completed !== undefined && completed >= created
    ? formatElapsedDuration(completed - created)
    : null;
}

export function taskSummaryText(value?: string) {
  return value?.split(/\r?\n/).map(line => line.trim()).find(line => line && !/^#{1,6}\s/.test(line))
    ?.replace(/`([^`]+)`/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/^[-*]\s+/, '') ?? '';
}

export function SubtaskProgress({ task, tasks }: { task: BoardTask; tasks: BoardTask[] }) {
  const { t } = useDashboardLocale();
  const progress = subtaskProgress(task, tasks);
  return progress.total > 0 ? <div aria-label={t('子任务进度')} className="space-y-1.5 text-xs text-muted-foreground"><p>{t('子任务 {completed}/{total} 已完成', progress)}{' '} <span className="float-right tabular-nums">{progress.percent}%</span></p><Progress value={progress.percent} aria-label={t('子任务完成百分比')} aria-valuenow={progress.percent} className={`h-1.5 bg-muted ${progress.completed === progress.total ? '[&_[data-slot=progress-indicator]]:bg-status-done' : '[&_[data-slot=progress-indicator]]:bg-status-running'}`} /></div> : null;
}
