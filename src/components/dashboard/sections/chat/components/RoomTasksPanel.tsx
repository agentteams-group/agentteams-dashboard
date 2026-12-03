'use client';

import { useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useShallow } from 'zustand/react/shallow';
import { CircleCheck, CircleX, Eye, ListTodo, Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { selectTasksByRooms, useTaskStore, type TaskEntry } from '@/lib/task-store';
import { getProjectWorkflow } from '@/lib/agentteams-projects-api';
import { isProjectMiss, workflowLiveFromProject } from '@/lib/chat-workflow-live';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useSectionStore } from '@/lib/section-store';
import type { WorkflowItem } from '@/lib/a2ui/workflow';
import type { BoardTask } from '@/hooks/use-task-board';
import { useApiTaskBoard } from '@/hooks/use-projects';
import { useHiddenTaskRoomIds } from '@/hooks/use-room-archive';
import { mainTasks, subtasksOf, subtaskProgress } from '@/lib/task-hierarchy';
import { TASK_STATUS, awaitsLeaderReview, taskStatus } from '@/lib/task-status';
import { TaskCollaborationActions } from '../../task-collaboration-actions';
import { completedTaskDuration, TaskDetailSheet, taskMetaQuery } from '../../task-detail-sheet';
import { $t } from '@/lib/i18n';

const COMPLETE_STATUSES = new Set(['completed', 'success', 'done']);
const ERROR_STATUSES = new Set(['failed', 'error', 'cancelled', 'canceled']);

function statusLabel(status?: string): string {
  return taskStatus(status).label;
}

function StatusPill({ status, progress }: { status?: string; progress?: { total: number; completed: number } }) {
  const presentation = taskStatus(status, progress);
  return <Badge variant="outline" className="shrink-0 gap-1.5 text-xs" style={{ color: presentation.color, borderColor: `color-mix(in srgb, ${presentation.color} 25%, transparent)`, backgroundColor: `color-mix(in srgb, ${presentation.color} 9%, transparent)` }}>{awaitsLeaderReview(status, progress) ? <Eye className="size-3" /> : <StepGlyph status={status} />}{presentation.label}</Badge>;
}

function StepGlyph({ status }: { status?: string }) {
  if (COMPLETE_STATUSES.has(status ?? '')) {
    return <CircleCheck style={{ color: TASK_STATUS.completed.color }} className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  if (ERROR_STATUSES.has(status ?? '')) {
    return <CircleX style={{ color: TASK_STATUS.failed.color }} className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  if (status === 'in_progress' || status === 'running') {
    return <Loader2 style={{ color: TASK_STATUS.in_progress.color }} className="h-3 w-3 shrink-0 motion-safe:animate-spin" aria-hidden="true" />;
  }
  return <span style={{ backgroundColor: taskStatus(status).color }} className="h-2.5 w-2.5 shrink-0 rounded-full" aria-hidden="true" />;
}

function stepLabel(step: WorkflowItem, index: number): string {
  return step.title || step.name || step.id || $t('components.dashboard.sections.chat.components.RoomTasksPanel.stepLabel.1', index + 1);
}

/**
 * Room task card: TaskEntry comes from this room's Matrix workflow messages (base real-time events),
 * status/nodes use the authoritative project workflow overlay (same queryKey as the relay card, avoiding duplicate fetches).
 * When runId is not a project, stop probing and keep the message snapshot: never fabricate project state.
 */
function RoomTaskCard({ task }: { task: TaskEntry }) {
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
  const snapshotOnly = isError && !isProjectMiss(error);

  const openProjectDetail = () => {
    useHitlInboxStore.getState().setPendingProjectKey({
      id: data?.project_id || task.runId,
      ...(data?.team_id ? { team: data.team_id } : {}),
    });
    useSectionStore.getState().setActiveSection('tasks');
  };

  return (
    <div className="space-y-3 rounded-xl border border-border/70 bg-card p-3.5 shadow-sm">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-sm font-semibold leading-snug" title={title}>{title}</p>
        </div>
        <StatusPill status={status} progress={{ total: steps.length, completed }} />
      </div>

      <div className="space-y-1 text-xs text-muted-foreground"><div className="flex justify-between"><span>{$t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomTaskCard.1', completed, steps.length)}</span><span>{steps.length ? Math.round(completed / steps.length * 100) : COMPLETE_STATUSES.has(status ?? '') ? 100 : 0}%</span></div><progress aria-label={$t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomTaskCard.2')} max={steps.length || 1} value={steps.length ? completed : COMPLETE_STATUSES.has(status ?? '') ? 1 : 0} className="h-1.5 w-full accent-[var(--action-primary)]" /></div>

      {steps.length > 0 ? (
        <ul className="space-y-1" aria-label={$t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomTaskCard.3')}>
          {steps.map((step, index) => (
            <li key={step.id || `${task.runId}-${index}`} className="flex items-center gap-1.5 text-xs">
              <StepGlyph status={step.status} />
              <span className="min-w-0 flex-1 truncate" title={stepLabel(step, index)}>
                {stepLabel(step, index)}
              </span>
              {step.assignedTo && (
                <span className="shrink-0 text-xs text-muted-foreground">@{step.assignedTo}</span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomTaskCard.4')}</p>
      )}

      <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-1.5">
        <span className="min-w-0 truncate text-xs text-muted-foreground">
          {steps.length > 0 ? $t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomTaskCard.5', completed, steps.length) : statusLabel(status)}
          {data && <span className="ml-1 text-emerald-600 dark:text-emerald-400">{$t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomTaskCard.6')}</span>}
          {snapshotOnly && <span className="ml-1 text-amber-600 dark:text-amber-400">{$t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomTaskCard.7')}</span>}
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="h-6 shrink-0 gap-1 px-2 text-xs"
          onClick={openProjectDetail}
        >
          {$t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomTaskCard.8')}
        </Button>
      </div>
    </div>
  );
}

/**
 * Aggregate tasks of the current source room or execution room; the Controller refreshes every five seconds, and Matrix
 * workflow messages supplement cards not yet in the task index.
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
  const [selection, setSelection] = useState<{ id: string; team?: string } | null>(null);
  const detailTrigger = useRef<HTMLButtonElement>(null);
  const selectedTask = boardTasks.find(task => task.runId === selection?.id && task.teamId === selection.team) ?? null;
  const selectTask = (task: BoardTask) => setSelection({ id: task.runId, team: task.teamId });

  if (roots.length === 0 && snapshots.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <ListTodo className="h-8 w-8 text-muted-foreground/50" aria-hidden="true" />
        <p className="text-xs font-medium">{board.isLoading ? $t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomTaskCards.1') : board.degraded ? $t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomTaskCards.2') : $t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomTaskCards.3')}</p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {$t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomTaskCards.4')}
        </p>
      </div>
    );
  }

  return (
    <div className="h-full space-y-3 overflow-y-auto bg-muted/20 p-3 custom-scrollbar">
      {roots.map(root => <RoomBoardTaskCard key={`${root.teamId ?? ''}/${root.runId}`} root={root} tasks={boardTasks} onOpenDetails={button => {
        detailTrigger.current = button;
        selectTask(root);
      }} />)}
      {snapshots.map((task) => (
        <RoomTaskCard key={task.runId} task={task} />
      ))}
      {selection && <TaskDetailSheet
        task={selectedTask}
        tasks={boardTasks}
        teamId={selectedTask?.teamId}
        onSelectTask={selectTask}
        onClose={() => setSelection(null)}
        restoreFocus={() => detailTrigger.current?.focus({ preventScroll: true })}
      />}
    </div>
  );
}

function RoomBoardTaskCard({ root, tasks, onOpenDetails }: {
  root: BoardTask;
  tasks: BoardTask[];
  onOpenDetails: (_button: HTMLButtonElement) => void;
}) {
  const knownDuration = completedTaskDuration(root);
  const detail = useQuery({
    ...taskMetaQuery(root.runId, root.teamId),
    enabled: root.status === 'completed' && !knownDuration && root.kind !== 'project-summary',
  });
  const duration = completedTaskDuration(root, detail.data);
  const progress = subtaskProgress(root, tasks);
  const percent = progress.total ? progress.percent : root.status === 'completed' ? 100 : 0;
  const active = subtasksOf(root, tasks).filter(child => child.status === 'in_progress' || child.status === 'assigned');
  return <article aria-label={root.title} className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-sm">
    <div className="space-y-3 p-3.5">
    <div className="flex items-center gap-2"><span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"><ListTodo className="size-4" /></span><span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{root.teamId || $t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomBoardTaskCard.1')}</span><StatusPill status={root.status} progress={progress} /></div>
    <h3 className="line-clamp-2 text-sm font-semibold leading-snug" title={root.title}>{root.title}</h3>
    <p className="truncate text-xs text-muted-foreground" title={active.map(child => child.title).join($t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomBoardTaskCard.2'))}>{active.length ? $t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomBoardTaskCard.4', active.map(child => child.title).join($t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomBoardTaskCard.3'))) : awaitsLeaderReview(root.status, progress) ? $t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomBoardTaskCard.5') : root.status === 'completed' ? $t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomBoardTaskCard.6') : $t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomBoardTaskCard.8', root.assignedTo || $t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomBoardTaskCard.7'))}</p>
    <div className="space-y-2 text-xs text-muted-foreground"><div className="flex justify-between gap-2"><span>{$t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomBoardTaskCard.9', progress.completed, progress.total)}</span><span className="tabular-nums">{percent}%</span></div><Progress className={`h-1.5 bg-muted ${percent === 100 ? '[&_[data-slot=progress-indicator]]:bg-status-done' : '[&_[data-slot=progress-indicator]]:bg-status-running'}`} aria-label={$t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomBoardTaskCard.10')} value={percent} /></div>
    {root.status === 'completed' && (
      <p className="text-xs tabular-nums text-muted-foreground">
        {$t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomBoardTaskCard.13', duration ?? (detail.isLoading ? $t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomBoardTaskCard.11') : $t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomBoardTaskCard.12')))}
      </p>
    )}
    </div>
    <div className="border-t border-border/60 bg-muted/20 px-2.5 py-2">
      <TaskCollaborationActions task={root} tasks={tasks}>
        <Button variant="ghost" size="sm" className="text-xs" onClick={event => onOpenDetails(event.currentTarget)}>
          {$t('components.dashboard.sections.chat.components.RoomTasksPanel.RoomBoardTaskCard.14')}
        </Button>
      </TaskCollaborationActions>
    </div>
  </article>;
}
