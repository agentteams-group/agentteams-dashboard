'use client';

import { isDesktopHover } from '@/lib/desktop-interactions';
import { awaitsLeaderReview, taskStatus } from '@/lib/task-status';

import { useState, useMemo, useCallback, useEffect, useRef, useId } from 'react';
import { useShallow } from 'zustand/shallow';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import {
  ListTodo,
  Search,
  Loader2,
  Clock,
  MessageSquare,
  Crown,
  Users,
  FolderTree,
  GitBranch,
  Layers,
  AlertTriangle,
  Sparkles,
  RefreshCw,
  Database,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent } from '@/components/ui/card';
import { OverflowText } from '@/components/dashboard/overflow-text';
import { SectionEmptyState } from '@/components/dashboard/section-empty-state';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SectionHeader } from '@/components/dashboard/section-header';
import { ArchivedRoomsDialog } from './chat/room-archive';
import { useArchivedRooms } from '@/hooks/use-room-archive';
import { currentHashParams, tasksHash } from '@/lib/nav-hash';
import { useMatrixStore } from '@/lib/matrix-store';
import { useActiveSection } from '@/components/dashboard/use-active-section';
import { useManagers } from '@/hooks/use-agentteams-managers';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import {
  useMergedTaskBoard,
  useLogTaskBoardScan,
  type BoardTask,
  type BoardProject,
  type TaskStatus,
  type ProjectStatus,
  type PlanItem,
} from '@/hooks/use-task-board';
import { useApiTaskBoard } from '@/hooks/use-projects';
import { useProjectRoomTimestamps } from '@/hooks/use-project-room-ts';
// Project governance panel (pause / resume / replan / cancel / artifacts /
// timeline) — defined in the (now-merged) projects section; only the panel
// crosses the module boundary.
import { WorkflowDetail } from './projects/workflow-detail';
import { MetaEditorEntry } from './projects/meta-editor';
import { useTaskStore } from '@/lib/task-store';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { openChatRoom } from '@/lib/open-chat-room';
import { buildProjectDag } from '@/lib/project-dag';
import { mainTasks, subtasksOf, subtaskProgress } from '@/lib/task-hierarchy';
import { usePersistentState } from '@/lib/use-persistent-state';
import { isStaleProjectSelection } from './task-selectors';
import { ProjectDagSvg } from '@/components/dashboard/project-dag-svg';
import {
  DAG_NODE_FILL,
  PROJECT_STATUS_LABEL,
  TASK_STATUS_COLUMNS,
  OutcomeBadge,
  StatusBadge,
  SubtaskProgress,
  TaskDependencies,
  TaskDetailSheet,
  TaskRoomActions,
  TaskTraceLink,
  taskMetaQuery,
} from './task-detail-sheet';

// ----- Status config -----

import { PROJECT_STATUS_COLOR } from '@/lib/status-colors';
import { INTERACTIVE_CARD_CLASS, handleActivate } from '@/lib/interaction-states';
import { $t, getLocale } from '@/lib/i18n';

const MARKER_LABEL: Record<string, string> = {
  get ' '() { return $t('components.dashboard.sections.tasks-section.MARKER_LABEL.1'); },
  get '~'() { return $t('components.dashboard.sections.tasks-section.MARKER_LABEL.2'); },
  get x() { return $t('components.dashboard.sections.tasks-section.MARKER_LABEL.3'); },
  get '!'() { return $t('components.dashboard.sections.tasks-section.MARKER_LABEL.4'); },
  get '→'() { return $t('components.dashboard.sections.tasks-section.MARKER_LABEL.5'); },
};

// ----- Helpers -----

function shortId(id: string, head = 14): string {
  if (id.length <= head) return id;
  return `${id.slice(0, head)}…`;
}

function displayTime(epochMs: number): string {
  if (!epochMs) return '—';
  const d = new Date(epochMs);
  const now = Date.now();
  const diff = now - epochMs;
  if (diff < 60_000) return $t('components.dashboard.sections.tasks-section.displayTime.1');
  if (diff < 3_600_000) return $t('components.dashboard.sections.tasks-section.displayTime.2', Math.floor(diff / 60_000));
  if (diff < 86_400_000) return $t('components.dashboard.sections.tasks-section.displayTime.3', Math.floor(diff / 3_600_000));
  return d.toLocaleDateString(getLocale(), { month: '2-digit', day: '2-digit' });
}

function findManagerByMatrixId(
  managers: { name: string; matrixUserID?: string }[],
  sender: string,
): string | undefined {
  if (!sender) return undefined;
  return managers.find((m) => m.matrixUserID === sender)?.name;
}

function findWorkerByName(
  workers: { name: string; matrixUserID?: string; team?: string }[],
  name: string,
): { name: string; matrixUserID: string; team: string } | undefined {
  if (!name) return undefined;
  const exact = workers.find((w) => w.name === name);
  if (exact) return { name: exact.name, matrixUserID: exact.matrixUserID || '', team: exact.team || '' };
  const byMatrix = workers.find((w) => w.matrixUserID === name);
  if (byMatrix) return { name: byMatrix.name, matrixUserID: byMatrix.matrixUserID || '', team: byMatrix.team || '' };
  return undefined;
}

// ----- Sub-components -----

function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  return (
    <Badge className={`text-xs border ${PROJECT_STATUS_COLOR[status]}`}>
      {PROJECT_STATUS_LABEL[status]}
    </Badge>
  );
}

function TaskPreview({ task, tasks, project, team, onOpenDetails }: { task: BoardTask; tasks: BoardTask[]; project?: BoardProject; team?: string; onOpenDetails?: () => void }) {
  const children = subtasksOf(task, tasks);
  const detail = useQuery({
    ...taskMetaQuery(task.runId, task.teamId),
    enabled: children.length === 0 && (task.status !== 'pending' || !!task.executionRoomId),
    retry: false,
  });
  const sourceName = useRoomMetaStore(state => state.meta[task.roomId]?.roomName);
  const latestProgress = detail.data?.history?.findLast(event => event.action === 'report_progress' && event.note)?.note;
  const created = task.createdAt || (detail.data?.created_at ? new Date(detail.data.created_at).getTime() : 0);
  return <div className="space-y-2">
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <StatusBadge status={task.status} progress={subtaskProgress(task, tasks)} />
        <TaskTraceLink task={task} teamId={task.teamId ?? project?.teamId} />
      </div>
      <h3 className="text-sm font-semibold leading-6">{task.title}</h3>
    </div>
    <SubtaskProgress task={task} tasks={tasks} />
    <dl className="grid grid-cols-[5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
      <dt className="text-muted-foreground">{$t('components.dashboard.sections.tasks-section.TaskPreview.1')}</dt><dd>{created > 0 ? new Date(created).toLocaleString(getLocale(), { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : $t('components.dashboard.sections.tasks-section.TaskPreview.2')}</dd>
      <dt className="text-muted-foreground">{$t('components.dashboard.sections.tasks-section.TaskPreview.3')}</dt><dd className="break-words">{team || task.teamId || $t('components.dashboard.sections.tasks-section.TaskPreview.4')}</dd>
      <dt className="text-muted-foreground">{children.length ? $t('components.dashboard.sections.tasks-section.TaskPreview.5') : $t('components.dashboard.sections.tasks-section.TaskPreview.6')}</dt><dd>{task.assignedTo || (children.length ? $t('components.dashboard.sections.tasks-section.TaskPreview.7') : $t('components.dashboard.sections.tasks-section.TaskPreview.8'))}</dd>
      <dt className="text-muted-foreground">{$t('components.dashboard.sections.tasks-section.TaskPreview.9')}</dt><dd className="truncate" title={task.roomId}>{sourceName || task.roomId || $t('components.dashboard.sections.tasks-section.TaskPreview.10')}</dd>
    </dl>
    {children.length === 0 && <section className="space-y-2 rounded-lg bg-muted/40 p-3"><h4 className="text-xs font-medium">{$t('components.dashboard.sections.tasks-section.TaskPreview.11')}</h4>
      <p className="line-clamp-2 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">{latestProgress || detail.data?.result_summary || detail.data?.summary || $t('components.dashboard.sections.tasks-section.TaskPreview.12')}</p>
      {detail.isLoading && <p role="status" className="text-xs text-muted-foreground">{$t('components.dashboard.sections.tasks-section.TaskPreview.13')}</p>}
      {detail.isError && <p role="status" className="text-xs text-muted-foreground">{$t('components.dashboard.sections.tasks-section.TaskPreview.14')}<Button variant="ghost" size="sm" onClick={() => void detail.refetch()}>{$t('components.dashboard.sections.tasks-section.TaskPreview.15')}</Button></p>}
    </section>}
    <TaskDependencies task={task} tasks={tasks} project={project} />
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3"><TaskRoomActions task={task} tasks={tasks} />{onOpenDetails && <Button variant="ghost" size="sm" className="text-xs" onClick={onOpenDetails}>{$t('components.dashboard.sections.tasks-section.TaskPreview.16')}</Button>}</div>
  </div>;
}

function PlanItemRow({ item }: { item: PlanItem }) {
  const markerChar = item.marker.replace(/[[\]]/g, '');
  const color =
    item.done
      ? 'text-emerald-500 line-through opacity-60'
      : item.inProgress
        ? 'text-violet-500'
        : item.blocked
          ? 'text-red-500'
          : 'text-muted-foreground';
  return (
    <div className="flex items-start gap-2 text-xs">
      <span
        className={`shrink-0 font-mono w-4 text-center ${color}`}
        title={MARKER_LABEL[markerChar] ?? markerChar}
      >
        {item.marker}
      </span>
      <div className="flex-1 min-w-0">
        <span className={item.done ? 'line-through opacity-70' : ''}>{item.text}</span>
        {item.owner && (
          <span className="ml-2 text-muted-foreground">@ {item.owner}</span>
        )}
        {item.taskId && (
          <span className="ml-2 text-muted-foreground/70 font-mono">
            ({shortId(item.taskId, 18)})
          </span>
        )}
      </div>
    </div>
  );
}

function TaskCard({
  task,
  managerName,
  workerTeam,
  highlightProjectId,
  selected,
  showStatus = true,
  onClick,
  tasks = [],
  project,
}: {
  task: BoardTask;
  managerName?: string;
  workerTeam?: string;
  highlightProjectId?: string;
  selected?: boolean;
  showStatus?: boolean;
  onClick?: () => void;
  tasks?: BoardTask[];
  project?: BoardProject;
}) {
  const expanded = selected ?? (highlightProjectId === task.projectId);
  const progress = subtaskProgress(task, tasks);
  const reviewing = awaitsLeaderReview(task.status, progress);
  const [previewOpen, setPreviewOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewTitle = useId();
  const clearTimer = () => { if (timer.current) clearTimeout(timer.current); };
  const changePreview = (open: boolean) => { clearTimer(); setPreviewOpen(open); };
  const schedulePreview = (open: boolean) => { clearTimer(); timer.current = setTimeout(() => setPreviewOpen(open), open ? 250 : 200); };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const openDetails = () => { changePreview(false); onClick?.(); };
  return (
    <Popover open={previewOpen} onOpenChange={changePreview}>
    <PopoverAnchor asChild>
    <Card
      onPointerEnter={event => { if (event.pointerType !== 'touch') schedulePreview(true); }}
      onPointerLeave={() => schedulePreview(false)}
      onFocus={event => { if (event.target === event.currentTarget) changePreview(true); }}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) schedulePreview(false); }}
      {...(onClick
        ? {
            role: 'button',
            tabIndex: 0,
            'aria-pressed': expanded,
            onClick: openDetails,
            onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => { if (event.key === 'Escape') changePreview(false); else handleActivate(openDetails)(event); },
          }
        : {})}
      className={`gap-0 rounded-lg border bg-card py-0 shadow-none ${onClick ? INTERACTIVE_CARD_CLASS : 'transition-colors hover:border-foreground/20'} ${expanded ? 'border-primary/35' : 'border-border'}`}
    >
      <CardContent className="space-y-3 p-4">
        <div className="flex items-start gap-2">
          <OverflowText text={task.title} multiline className="min-w-0 flex-1 text-sm font-medium leading-6" />
          {task.kind === 'project-summary' && <Badge variant="outline">{$t('components.dashboard.sections.tasks-section.TaskCard.1')}</Badge>}
          {!showStatus && (reviewing ? <StatusBadge status={task.status} progress={progress} /> : task.status === 'in_progress' && <Loader2 aria-label={$t('components.dashboard.sections.tasks-section.TaskCard.2')} className="mt-1 size-3.5 shrink-0 text-status-running motion-safe:animate-spin" />)}
        </div>
        <SubtaskProgress task={task} tasks={tasks} />
        {(showStatus || task.outcome || task.dependsOn.length > 0) && <div className="flex items-start gap-2">
          {showStatus && <StatusBadge status={task.status} progress={subtaskProgress(task, tasks)} />}
          {task.outcome && <OutcomeBadge outcome={task.outcome} />}
          {task.dependsOn.length > 0 && (
            <Badge
              variant="outline"
              className="text-xs gap-1 border-amber-500/40 text-amber-600 dark:text-amber-400"
              title={$t('components.dashboard.sections.tasks-section.TaskCard.3', task.dependsOn.length)}
            >
              {$t('components.dashboard.sections.tasks-section.TaskCard.4', task.dependsOn.length)}
            </Badge>
          )}
        </div>}
        {task.title !== task.runId && <p className="text-xs text-muted-foreground font-mono" title={task.runId}>
          {shortId(task.runId, 22)}
        </p>}
        <div className="min-w-0 space-y-1.5 text-xs text-muted-foreground">
          {task.assignedTo && (
            <div className="min-w-0" title={task.assignedTo}>
              <OverflowText text={managerName || task.assignedTo.replace(/^@([^:]+):.*$/, '$1')} />
              {workerTeam && <OverflowText text={workerTeam} className="mt-1 text-muted-foreground/70" />}
            </div>
          )}
          {task.createdAt > 0 && <span className="flex items-center gap-1">
            <Clock className="h-3 w-3" />
            {displayTime(task.createdAt)}
          </span>}
        </div>
        <TaskRoomActions task={task} tasks={tasks} compact />
      </CardContent>
    </Card>
    </PopoverAnchor>
    <PopoverContent side="right" align="start" sideOffset={10} collisionPadding={16} className="w-[600px] max-w-[calc(100vw-32px)] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto rounded-xl p-4 shadow-lg" aria-labelledby={previewTitle}
      onOpenAutoFocus={event => event.preventDefault()} onCloseAutoFocus={event => event.preventDefault()}
      onPointerEnter={clearTimer} onPointerLeave={() => schedulePreview(false)} onFocus={clearTimer} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) schedulePreview(false); }}>
      <span id={previewTitle} className="sr-only">{$t('components.dashboard.sections.tasks-section.TaskCard.5', task.title)}</span>
      {previewOpen && <TaskPreview task={task} tasks={tasks} project={project} team={workerTeam} onOpenDetails={openDetails} />}
    </PopoverContent>
    </Popover>
  );
}

function ProjectCard({
  project,
  tasks,
  onSelect,
  selected,
  onMetaSaved,
}: {
  project: BoardProject;
  tasks: BoardTask[];
  onSelect: (_id: string) => void;
  selected: boolean;
  onMetaSaved?: () => void;
}) {
  const allItems = project.phases.flatMap((p) => p.items);
  const done = allItems.length ? allItems.filter((i) => i.done).length : tasks.filter(task => task.status === 'completed').length;
  const total = allItems.length || tasks.length;
  const inProgress = allItems.filter((i) => i.inProgress).length;
  const blocked = allItems.filter((i) => i.blocked).length;
  const progressPct = total === 0 ? 0 : Math.round((done / total) * 100);

  return (
    <Card
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      onClick={() => onSelect(project.runId)}
      onKeyDown={handleActivate(() => onSelect(project.runId))}
      className={`glass-card ${INTERACTIVE_CARD_CLASS} ${
        selected ? 'border-violet-500/50 ring-1 ring-violet-500/30' : ''
      }`}
    >
      <CardContent className="p-4 space-y-3">
        <div className="flex items-start gap-2 flex-wrap">
          <ProjectStatusBadge status={project.status} />
          <Badge variant="outline" className="text-xs gap-1">
            <Layers className="h-2.5 w-2.5" />
            {$t('components.dashboard.sections.tasks-section.ProjectCard.1', project.phases.length)}
          </Badge>
          <Badge variant="outline" className="text-xs gap-1">
            <ListTodo className="h-2.5 w-2.5" />
            {$t('components.dashboard.sections.tasks-section.ProjectCard.2', tasks.length)}
          </Badge>
        </div>
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-sm font-semibold">{project.name}</p>
            {/* Project meta edit entry (only Controller API projects have the meta endpoint;
                405/404 → the entry hides itself) */}
            {project.source === 'api' && (
              <MetaEditorEntry
                kind="project"
                id={project.runId}
                title={project.name}
                teamId={project.teamId}
                onSaved={onMetaSaved}
              />
            )}
          </div>
          <p className="text-xs text-muted-foreground font-mono mt-0.5">
            {project.runId}
          </p>
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{allItems.length ? $t('components.dashboard.sections.tasks-section.ProjectCard.3') : $t('components.dashboard.sections.tasks-section.ProjectCard.4')}</span>
            <span>
              {done}/{total} · {progressPct}%
            </span>
          </div>
          <Progress value={progressPct} className="h-1.5" />
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
          {project.leader && (
            <span className="flex items-center gap-1">
              <Crown className="h-3 w-3" />
              {project.leader}
            </span>
          )}
          {project.workers.length > 0 && (
            <span className="flex items-center gap-1">
              <Users className="h-3 w-3" />
              {project.workers.length} {$t('components.dashboard.sections.tasks-section.ProjectCard.7')}
            </span>
          )}
          {inProgress > 0 && (
            <span className="flex items-center gap-1 text-violet-600 dark:text-violet-400">
              <Loader2 className="h-3 w-3 animate-spin" />
              {$t('components.dashboard.sections.tasks-section.ProjectCard.5', inProgress)}
            </span>
          )}
          {blocked > 0 && (
            <span className="flex items-center gap-1 text-red-600 dark:text-red-400">
              <AlertTriangle className="h-3 w-3" />
              {$t('components.dashboard.sections.tasks-section.ProjectCard.6', blocked)}
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function ProjectPlanPreview({ project }: { project: BoardProject }) {
  const allItems = project.phases.flatMap((p) => p.items);
  if (allItems.length === 0) {
    return (
      <p className="text-xs text-muted-foreground italic">
        {$t('components.dashboard.sections.tasks-section.ProjectPlanPreview.1')}
      </p>
    );
  }
  return (
    <div className="space-y-3">
      {project.phases.map((phase, i) => (
        <div key={`${project.runId}-phase-${i}`}>
          <p className="text-xs font-semibold text-muted-foreground mb-1.5 flex items-center gap-1.5">
            <Layers className="h-3 w-3" />
            {phase.heading}
            <span className="text-xs text-muted-foreground/70 font-normal">
              {phase.items.filter((i) => i.done).length}/{phase.items.length}
            </span>
          </p>
          <div className="space-y-1">
            {phase.items.length === 0 ? (
              <p className="text-xs text-muted-foreground italic">{$t('components.dashboard.sections.tasks-section.ProjectPlanPreview.2')}</p>
            ) : (
              phase.items.map((item, j) => (
                <PlanItemRow key={`${i}-${j}-${item.taskId ?? item.text}`} item={item} />
              ))
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

// ----- Project DAG view -----

function ProjectDagView({ project, tasks }: { project: BoardProject; tasks: BoardTask[] }) {
  const dag = useMemo(
    () => buildProjectDag(tasks, project.runId),
    [tasks, project.runId],
  );

  if (dag.nodes.length === 0) return null;
  if (dag.edges.length === 0 && dag.nodes.length <= 1) {
    return (
      <div>
        <p className="text-xs font-semibold text-muted-foreground mb-2 flex items-center gap-1.5">
          <GitBranch className="h-3 w-3" />
          {$t('components.dashboard.sections.tasks-section.ProjectDagView.1')}
        </p>
        <p className="text-xs text-muted-foreground italic">
          {$t('components.dashboard.sections.tasks-section.ProjectDagView.2')}
        </p>
      </div>
    );
  }

  return (
    <div>
      <p className="text-xs font-semibold text-muted-foreground mb-2 flex items-center gap-1.5">
        <GitBranch className="h-3 w-3" />
        {$t('components.dashboard.sections.tasks-section.ProjectDagView.3')}
        <span className="text-xs text-muted-foreground/70 font-normal">
          {$t('components.dashboard.sections.tasks-section.ProjectDagView.4', dag.nodes.length, dag.edges.length)}
          {dag.externalDeps.length > 0 && $t('components.dashboard.sections.tasks-section.ProjectDagView.5', dag.externalDeps.length)}
        </span>
      </p>
      <div className="rounded-lg border bg-background/40 overflow-x-auto p-2">
        <ProjectDagSvg dag={dag} nodeColors={DAG_NODE_FILL} title={$t('components.dashboard.sections.tasks-section.ProjectDagView.6', project.name)} />
      </div>
    </div>
  );
}

// ----- Main section -----

type ViewMode = 'kanban' | 'projects';

const TASKS_VIEW_KEY = 'agentteams:tasks-view';
const TASKS_PROJECT_KEY = 'agentteams:tasks-selected-project';

const isTasksViewMode = (raw: unknown): raw is ViewMode =>
  raw === 'kanban' || raw === 'projects';

// null = no explicit selection (the board auto-shows the first project);
// only non-empty strings are restored from storage.
const isProjectIdOrNone = (raw: unknown): raw is string | null =>
  raw === null || (typeof raw === 'string' && raw.length > 0);

export function TasksSection() {
  const reduceMotion = useReducedMotion();
  const { setActiveSection } = useActiveSection();
  const matrixLoggedIn = useMatrixStore((s) => s.isLoggedIn);
  const archivedRooms = useArchivedRooms({}, matrixLoggedIn);
  const archivedRoomIds = useMemo(() => new Set(archivedRooms.data?.rooms.map(room => room.room_id) ?? []), [archivedRooms.data]);
  const clearTasks = useTaskStore((s) => s.clearTasks);

  // D5 dual track: primary source = Controller projects/workflow API (standardized),
  // fallback = board read directly from MinIO (when the API is not deployed / Controller fails).
  // Matrix real-time events (useTaskStore) are an overlay shared by both tracks.
  const apiBoard = useApiTaskBoard();
  const minioBoard = useMergedTaskBoard({
    refetchInterval: 5000,
    enabled: apiBoard.degraded,
  });
  const primary = apiBoard.degraded ? minioBoard : apiBoard;
  useLogTaskBoardScan(
    minioBoard.matchedPrefixes,
    minioBoard.scannedKeys,
    minioBoard.bucket,
    minioBoard.error,
  );

  // Live events fill missing tasks; persisted states remain authoritative
  // so an older chat snapshot cannot undo the latest polling response.
  const live = useTaskStore(useShallow((s) => s.tasks));
  const board = useMemo(() => {
    const byId = new Map<string, (typeof primary.tasks)[number]>();
    for (const t of primary.tasks) byId.set(t.runId, t);
    for (const [, e] of Object.entries(live)) {
      const existing = byId.get(e.runId);
      const liveTask = {
        runId: e.runId,
        title: e.title,
        status: e.status as TaskStatus,
        assignedTo: e.senderMatrixUserId,
        roomId: e.roomId,
        projectId: existing?.projectId,
        dependsOn: existing?.dependsOn ?? [],
        createdAt: e.createdAt,
        completedAt: existing?.completedAt,
        outcome: existing?.outcome ?? null,
        spec: existing?.spec,
        source: 'matrix-live',
      };
      byId.set(
        e.runId,
        existing ?? liveTask,
      );
    }
    return {
      ...primary,
      tasks: Array.from(byId.values()).filter(task => {
        if (task.executionRoomId && archivedRoomIds.has(task.executionRoomId)) return false;
        const children = Array.from(byId.values()).filter(child => child.parentTaskId === task.runId);
        return !children.length || !children.every(child => child.executionRoomId && archivedRoomIds.has(child.executionRoomId));
      }).sort((a, b) => b.createdAt - a.createdAt),
    };
  }, [primary, live, archivedRoomIds]);

  const { data: managers } = useManagers();
  const { data: workers } = useWorkers();

  // View + project selection survive section switches and refreshes
  // (post-mount restore; a deep link consumed during first render wins).
  const [view, setView] = usePersistentState<ViewMode>(
    TASKS_VIEW_KEY,
    'kanban',
    isTasksViewMode,
  );
  const [search, setSearch] = useState('');
  const [selectedTaskKey, setSelectedTaskKey] = useState<{ id: string; team?: string } | null>(null);
  const matchesSelectedTask = (task: BoardTask) => selectedTaskKey && task.runId === selectedTaskKey.id &&
    (!selectedTaskKey.team || task.teamId === selectedTaskKey.team);
  const boardSelection = board.tasks.find(matchesSelectedTask);
  // A conversation can still link to a task hidden from the board by archiving.
  const selectedTask = boardSelection ?? primary.tasks.find(matchesSelectedTask) ?? null;
  const selectTask = (task: BoardTask) => setSelectedTaskKey({ id: task.runId, team: task.teamId });
  const closeTask = () => {
    setSelectedTaskKey(null);
    const params = currentHashParams();
    if (window.location.hash.split('?')[0] !== tasksHash() || !params?.has('task')) return;
    params.delete('task');
    params.delete('team');
    window.history.replaceState(window.history.state, '', params.size ? `${tasksHash()}?${params}` : tasksHash());
  };
  const [selectedProjectId, setSelectedProjectId] = usePersistentState<
    string | null
  >(TASKS_PROJECT_KEY, null, isProjectIdOrNone);
  const [reloadKey, setReloadKey] = useState(0);

  // Left column ordering in the project view (9/16 install-verification feedback rounds 2/3/4: left column projects must be sortable by time).
  // 9/16 real-machine E2E finding: the standalone ProjectsSection has been merged into the task board (nav-items comment
  // "project view merged into the task board"), so the fix must land in this view: same semantics as the plugin
  // WorkflowBoard (newest → oldest by default).
  const [projSort, setProjSort] = useState<'time_desc' | 'time_asc' | 'name'>(
    'time_desc',
  );
  // 9/17 install-verification round 7: controller projectSummary has no timestamp (confirmed in source: the struct
  // has only 6 fields) and proj-<uuid> embeds no date → time sorting has no data for API projects
  // and silently degrades to name order. Third fallback source = ts of the project room's last message (same semantics as
  // the plugin's projectActivityTs, 60s cache, limit 1); zero requests when sorting by name.
  const roomTs = useProjectRoomTimestamps(board.projects, projSort !== 'name');
  const sortedProjects = useMemo(() => {
    const list = [...board.projects];
    list.sort((a, b) => {
      if (projSort === 'name') {
        return a.name.localeCompare(b.name, 'en');
      }
      const ta = (a.completedAt ?? a.createdAt) || roomTs.get(a.runId) || 0;
      const tb = (b.completedAt ?? b.createdAt) || roomTs.get(b.runId) || 0;
      // Entries without timestamps sink to the bottom (same semantics as projects-section/artifacts-section)
      if (!ta && !tb) return a.name.localeCompare(b.name, 'en');
      if (!ta) return 1;
      if (!tb) return -1;
      return projSort === 'time_desc' ? tb - ta : ta - tb;
    });
    return list;
  }, [board.projects, projSort, roomTs]);

  // Atomically consume the pending project deep-link (HITL inbox card). The
  // task board now owns the project view, so a deep link targets a project in
  // this section rather than the removed standalone projects section.
  //
  // Implemented as a mount-only effect (not "consumed during render") so the
  // side-effecting setView / setSelectedProjectId calls happen OUTSIDE of
  // React's render phase. Doing this in the render body of an AnimatePresence
  // child was fine in isolation but reacted to "Cannot update a component
  // while rendering a different component" when the dashboard shell (the
  // section guard effect at agent-teams-dashboard line 151-178) re-rendered
  // concurrently, and tripped the task section into an empty render that
  // looked like "first click on the task board doesn't switch". The mount-only
  // effect solves both: store mutation happens post-commit, and any pending
  // key only fires on the first mount of TasksSection (mount-only deps).
  useEffect(() => {
    const pendingProjectKey = useHitlInboxStore.getState().takePendingProjectKey();
    if (pendingProjectKey?.id) {
      setView('projects');
      setSelectedProjectId(pendingProjectKey.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The board owns both project and task detail links. Read them on mount and
  // on hash changes to support navigation while the board is already open.
  useEffect(() => {
    const applyTaskBoardParams = () => {
      const path = window.location.hash.replace(/^#/, '').split('?')[0];
      if (path !== 'workbench/tasks') return;
      const params = currentHashParams();
      const taskId = params?.get('task');
      if (taskId) {
        const team = params?.get('team') || undefined;
        setSelectedTaskKey(current => current?.id === taskId && current.team === team ? current : { id: taskId, team });
      }
      const projectId = params?.get('project');
      if (!projectId) return;
      setView('projects');
      setSelectedProjectId(projectId);
    };
    applyTaskBoardParams();
    window.addEventListener('hashchange', applyTaskBoardParams);
    return () => window.removeEventListener('hashchange', applyTaskBoardParams);
  }, [setView, setSelectedProjectId]);

  const handleReload = useCallback(() => {
    clearTasks();
    setReloadKey((k) => k + 1);
    board.refetch();
  }, [clearTasks, board]);

  // Auto-select the first project: derive the effective selection instead of
  // syncing state in an effect, so the first project shows until the user
  // picks one explicitly.
  const effectiveProjectId = selectedProjectId ?? board.projects[0]?.runId ?? null;

  // If the restored selected project is no longer on the board (deleted/renamed), clear the persisted value: otherwise every
  // refresh would flash the first project before falling back, and the dirty id would keep being re-persisted. Judge only once board
  // has data (projects is empty while loading, so valid stored values are not wrongly cleared; see
  // task-selectors.isStaleProjectSelection）。
  useEffect(() => {
    if (isStaleProjectSelection(selectedProjectId, board.projects.map((p) => p.runId))) {
      setSelectedProjectId(null);
    }
  }, [selectedProjectId, board.projects, setSelectedProjectId]);

  // ---- Filters ----
  const filteredTasks = useMemo(() => {
    const roots = mainTasks(board.tasks);
    if (!search) return roots;
    const q = search.toLowerCase();
    return roots.filter((root) => [root, ...subtasksOf(root, board.tasks)].some((t) => {
      if (t.title.toLowerCase().includes(q)) return true;
      if (t.runId.toLowerCase().includes(q)) return true;
      if (t.assignedTo.toLowerCase().includes(q)) return true;
      if (t.projectId?.toLowerCase().includes(q)) return true;
      return false;
    }));
  }, [board.tasks, search]);

  const tasksForProject = useCallback(
    (projectId: string) =>
      filteredTasks.filter(task => task.projectId === projectId).flatMap(task =>
        task.kind === 'project-summary' ? subtasksOf(task, board.tasks) : [task]),
    [filteredTasks, board.tasks],
  );

  // Group by status for the kanban view
  const tasksByStatus = useMemo(() => {
    const map = new Map<TaskStatus, BoardTask[]>(
      TASK_STATUS_COLUMNS.map((c) => [c.key, [] as BoardTask[]]),
    );
    for (const t of filteredTasks) {
      const list = map.get(t.status) ?? map.get('unknown')!;
      list.push(t);
    }
    return map;
  }, [filteredTasks]);

  const selectedProject = board.projects.find((p) => p.runId === effectiveProjectId);

  return (
    <div className="space-y-4">
      <SectionHeader
        title={$t('components.dashboard.sections.tasks-section.TasksSection.1')}
        meta={
          <div className="relative w-full min-w-0 sm:w-96">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              aria-label={$t('components.dashboard.sections.tasks-section.TasksSection.2')}
              placeholder={$t('components.dashboard.sections.tasks-section.TasksSection.3')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 pl-9"
            />
          </div>
        }
        actions={
          <div className="flex items-center gap-2">
            <ArchivedRoomsDialog onSelectRoom={openChatRoom} />
            <div className="flex items-center gap-1">
              {(['kanban', 'projects'] as const).map((v) => (
                <Button
                  key={v}
                  variant={view === v ? 'secondary' : 'ghost'}
                  size="sm"
                  onClick={() => setView(v)}
                  onPointerEnter={event => { if (isDesktopHover(event)) setView(v); }}
                >
                  {v === 'kanban' ? (
                    <>
                      <Layers className="h-3.5 w-3.5 mr-1" />
                      {$t('components.dashboard.sections.tasks-section.TasksSection.4')}
                    </>
                  ) : (
                    <>
                      <FolderTree className="h-3.5 w-3.5 mr-1" />
                      {$t('components.dashboard.sections.tasks-section.TasksSection.5')}
                    </>
                  )}
                </Button>
              ))}
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={handleReload}
              disabled={board.isLoading}
              title={
              apiBoard.degraded
                ? $t('components.dashboard.sections.tasks-section.TasksSection.6')
                : $t('components.dashboard.sections.tasks-section.TasksSection.7')
            }
            >
              <RefreshCw className={`h-3.5 w-3.5 mr-1 ${board.isLoading ? 'animate-spin' : ''}`} />
              {$t('components.dashboard.sections.tasks-section.TasksSection.8')}
            </Button>
          </div>
        }
      />

      {/* Diagnostic banner (MinIO fallback only — the API primary source
          reports its own degraded state via the projects section). */}
      {apiBoard.degraded && minioBoard.bucket && minioBoard.scannedKeys.length === 0 && !minioBoard.isLoading && (
        <Card className="glass-card border-amber-500/30 bg-amber-500/5">
          <CardContent className="p-3 flex items-start gap-2 text-xs">
            <Database className="h-3.5 w-3.5 text-amber-500 mt-0.5 shrink-0" />
            <div className="space-y-1">
              <p className="font-medium text-amber-700 dark:text-amber-400">
                {$t('components.dashboard.sections.tasks-section.TasksSection.9')}
              </p>
              <p className="text-muted-foreground">
                {$t('components.dashboard.sections.tasks-section.TasksSection.41')} <code className="font-mono">{minioBoard.bucket}</code>{$t('components.dashboard.sections.tasks-section.TasksSection.10')}
                <code className="font-mono">shared/tasks/, shared/projects/, agents/*/task-history.json</code>
                {minioBoard.matchedPrefixes.length > 0 && (
                  <>
                    {$t('components.dashboard.sections.tasks-section.TasksSection.11')}
                    <code className="font-mono">{minioBoard.matchedPrefixes.join(', ')}</code>
                  </>
                )}
              </p>
              <p className="text-muted-foreground/70">
                {$t('components.dashboard.sections.tasks-section.TasksSection.12')}
                <code className="font-mono mx-1">agentteams.workflow</code>
                {$t('components.dashboard.sections.tasks-section.TasksSection.13')}
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* One quiet empty state instead of eight oversized empty columns. */}
      {view === 'kanban' && filteredTasks.length === 0 && <div className="rounded-xl border border-border bg-muted/10">
        <SectionEmptyState title={board.isLoading ? $t('components.dashboard.sections.tasks-section.TasksSection.14') : (apiBoard.degraded && minioBoard.error) ? $t('components.dashboard.sections.tasks-section.TasksSection.15') : search ? $t('components.dashboard.sections.tasks-section.TasksSection.16') : $t('components.dashboard.sections.tasks-section.TasksSection.17')} description={(apiBoard.degraded && minioBoard.error) ? $t('components.dashboard.sections.tasks-section.TasksSection.18') : search ? $t('components.dashboard.sections.tasks-section.TasksSection.19') : $t('components.dashboard.sections.tasks-section.TasksSection.20')} />
      </div>}

      {/* Neutral columns; state color is limited to the header indicator. */}
      {view === 'kanban' && filteredTasks.length > 0 && (
        <div className="space-y-5">
          {[
            { title: $t('components.dashboard.sections.tasks-section.TasksSection.21'), keys: ['pending', 'assigned', 'in_progress', 'submitted', 'completed'], layout: 'grid-cols-1 md:grid-cols-3 xl:grid-cols-5' },
            { title: $t('components.dashboard.sections.tasks-section.TasksSection.22'), keys: ['blocked', 'revision', 'failed', ...(tasksByStatus.get('unknown')?.length ? ['unknown'] : [])], layout: 'grid-cols-1 md:grid-cols-3' },
            ...(tasksByStatus.get('cancelled')?.length ? [{ title: $t('components.dashboard.sections.tasks-section.TasksSection.23'), keys: ['cancelled'], layout: 'grid-cols-1' }] : []),
          ].map((group) => (
            <section key={group.title} className="space-y-3" aria-label={group.title}>
              <h3 className="text-sm font-medium text-muted-foreground">{group.title}</h3>
              <div className={`grid items-start gap-4 ${group.layout}`}>
          {group.keys.map((key) => TASK_STATUS_COLUMNS.find((col) => col.key === key)!).map((col) => {
            const list = tasksByStatus.get(col.key) ?? [];
            return (
              <div
                key={col.key}
                className="flex h-[360px] min-w-0 flex-col gap-3 overflow-hidden rounded-xl border border-border bg-muted/10 p-3"
              >
                <div className="-mx-3 -mt-3 flex items-center gap-2 border-b border-border bg-background px-3 py-3 text-foreground">
                  <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: taskStatus(col.key).color }} />
                  <p data-task-column-title className="font-semibold">{taskStatus(col.key).label}</p>
                  <span className="ml-auto rounded-md bg-background px-1.5 py-0.5 font-mono text-xs text-muted-foreground">{list.length}</span>
                </div>
                <div className="relative min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain custom-scrollbar">
                  <AnimatePresence initial={false} mode="popLayout">
                    {list.length === 0 ? (
                      <p key="empty" className="py-4 text-center text-xs text-muted-foreground/70">
                        {$t('components.dashboard.sections.tasks-section.TasksSection.24')}
                      </p>
                    ) : (
                      list.map((t) => {
                        const mgr = findManagerByMatrixId(managers ?? [], t.assignedTo);
                        const wk = findWorkerByName(workers ?? [], t.assignedTo);
                        return (
                          <motion.div
                            key={t.runId}
                            layout={reduceMotion ? false : 'position'}
                            initial={{ opacity: 0, y: reduceMotion ? 0 : 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: reduceMotion ? 0 : -4 }}
                            transition={{ duration: reduceMotion ? 0 : 0.16 }}
                          >
                            <TaskCard
                              task={t}
                              tasks={board.tasks}
                              project={board.projects.find(project => project.runId === t.projectId)}
                              managerName={mgr}
                              workerTeam={wk?.team}
                              highlightProjectId={effectiveProjectId ?? undefined}
                              selected={selectedTask === t}
                              showStatus={false}
                              onClick={() => selectTask(t)}
                            />
                          </motion.div>
                        );
                      })
                    )}
                  </AnimatePresence>
                </div>
              </div>
            );
          })}
              </div>
            </section>
          ))}
        </div>
      )}

      <TaskDetailSheet task={selectedTask} tasks={boardSelection ? board.tasks : primary.tasks} onSelectTask={selectTask} teamId={selectedTask?.teamId ?? board.projects.find(project => project.runId === selectedTask?.projectId)?.teamId} onClose={closeTask} onOpenProject={() => {
        if (selectedTask?.projectId) { setSelectedProjectId(selectedTask.projectId); setView('projects'); closeTask(); }
      }} />

      {/* View: Projects (cards + selected project plan)
          9/17 install-verification feedback G4: the row container is fixed to fill the remaining screen height (same 220px
          top offset constant as round-4): both columns scroll internally, and scrolling to the bottom no longer drags the whole page
          (overscroll-contain as a second safeguard).
          9/17 acceptance round six: add lg:grid-rows-[minmax(0,1fr)]: with only a fixed
          container height, the implicit row is still an auto track, and child h-full percentages
          fail to resolve against auto tracks (degrading to content height), so the right scroller had no constrained height =
          not scrollable (root cause of the previous round's "right side won't scroll" feedback). minmax(0,1fr)
          makes the single row = full container height (definite), so the h-full chain holds at each level. */}
      {view === 'projects' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 lg:h-[calc(100vh-220px)] lg:grid-rows-[minmax(0,1fr)]">
          <div className="lg:col-span-1 space-y-3 lg:h-full lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
            {board.projects.length === 0 ? (
              <Card className="glass-card">
                <CardContent className="p-0">
                  <SectionEmptyState
                    icon={FolderTree}
                    title={$t('components.dashboard.sections.tasks-section.TasksSection.25')}
                    description={$t('components.dashboard.sections.tasks-section.TasksSection.26')}
                  />
                </CardContent>
              </Card>
            ) : (
              <Card className="glass-card">
                <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-2">
                  <p className="text-xs font-semibold text-muted-foreground">
                    {$t('components.dashboard.sections.tasks-section.TasksSection.27', board.projects.length)}
                  </p>
                  <Select
                    value={projSort}
                    onValueChange={(v) =>
                      setProjSort(v as 'time_desc' | 'time_asc' | 'name')
                    }
                  >
                    <SelectTrigger className="h-7 w-auto min-w-[108px] text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="time_desc">{$t('components.dashboard.sections.tasks-section.TasksSection.28')}</SelectItem>
                      <SelectItem value="time_asc">{$t('components.dashboard.sections.tasks-section.TasksSection.29')}</SelectItem>
                      <SelectItem value="name">{$t('components.dashboard.sections.tasks-section.TasksSection.30')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {/* Left column scrolls independently (9/16 install-verification feedback: the left list needs its own scrollbar) */}
                <div className="max-h-[calc(100vh-220px)] min-h-[120px] space-y-2 overflow-y-auto p-3">
                  {sortedProjects.map((p) => (
                    <ProjectCard
                      key={p.runId}
                      project={p}
                      tasks={tasksForProject(p.runId)}
                      onSelect={setSelectedProjectId}
                      selected={p.runId === effectiveProjectId}
                      onMetaSaved={() => board.refetch()}
                    />
                  ))}
                </div>
              </Card>
            )}
          </div>
          <div className="lg:col-span-2 lg:h-full">
            {selectedProject ? (
              <Card className="glass-card lg:h-full lg:min-h-0">
                {/* G4 (9/17 install-verification feedback): row already fixed to screen height → right detail
                    just uses h-full to fill the row height (Card py-6 provides vertical padding),
                    internal scroll + overscroll-contain stops scroll chaining. Mobile
                    keeps the old max-h (no fixed row height). */}
                <div className="max-h-[calc(100vh-260px)] lg:max-h-none lg:h-full overflow-y-auto overscroll-contain">
                <CardContent className="p-5 space-y-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base font-semibold">{selectedProject.name}</h3>
                      <ProjectStatusBadge status={selectedProject.status} />
                    </div>
                    <p className="text-xs text-muted-foreground font-mono">
                      {selectedProject.runId}
                    </p>
                    {selectedProject.roomId && (
                      <button
                        type="button"
                        onClick={() => openChatRoom(selectedProject.roomId)}
                        title={$t('components.dashboard.sections.tasks-section.TasksSection.31')}
                        className="text-xs text-muted-foreground flex items-center gap-1 hover:text-foreground transition-colors"
                      >
                        <MessageSquare className="h-3 w-3" />
                        <span className="font-mono underline decoration-dotted underline-offset-2">
                          {selectedProject.roomId}
                        </span>
                      </button>
                    )}
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground mb-2">{$t('components.dashboard.sections.tasks-section.TasksSection.32')}</p>
                    <ProjectPlanPreview project={selectedProject} />
                  </div>
                  <ProjectDagView
                    project={selectedProject}
                    tasks={tasksForProject(selectedProject.runId)}
                  />
                  {selectedProject.source === 'api' ? (
                    <div className="space-y-4"><section aria-label={$t('components.dashboard.sections.tasks-section.TasksSection.33')} className="space-y-2"><h4 className="text-sm font-medium">{$t('components.dashboard.sections.tasks-section.TasksSection.34', tasksForProject(selectedProject.runId).length)}</h4><div className="grid grid-cols-1 gap-2 md:grid-cols-2">{tasksForProject(selectedProject.runId).map(task => <TaskCard key={task.runId} task={task} tasks={board.tasks} project={selectedProject} onClick={() => selectTask(task)} />)}</div></section><details className="rounded-lg border border-border p-3"><summary className="cursor-pointer text-sm text-muted-foreground">{$t('components.dashboard.sections.tasks-section.TasksSection.35')}</summary><div className="mt-4"><WorkflowDetail
                      projectId={selectedProject.runId}
                      teamId={selectedProject.teamId}
                    /></div></details></div>
                  ) : (
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground mb-2">
                        {$t('components.dashboard.sections.tasks-section.TasksSection.36', tasksForProject(selectedProject.runId).length)}
                      </p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {tasksForProject(selectedProject.runId).map((t) => (
                          <TaskCard key={t.runId} task={t} tasks={board.tasks} project={selectedProject} onClick={() => selectTask(t)} />
                        ))}
                      </div>
                    </div>
                  )}
                </CardContent>
                </div>
              </Card>
            ) : (
              <Card className="glass-card">
                <CardContent className="p-8 text-center">
                  <Sparkles className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
                  <p className="text-sm text-muted-foreground">{$t('components.dashboard.sections.tasks-section.TasksSection.37')}</p>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      )}

      {/* Not-logged-in fallback */}
      {!matrixLoggedIn && (
        <Card className="glass-card">
          <CardContent className="p-12 text-center">
            <ListTodo className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
            <p className="text-sm font-medium">{$t('components.dashboard.sections.tasks-section.TasksSection.38')}</p>
            <p className="text-xs text-muted-foreground mt-1">
              {$t('components.dashboard.sections.tasks-section.TasksSection.39')}
            </p>
            <Button
              variant="default"
              size="sm"
              className="mt-4"
              onClick={() => setActiveSection('chat')}
            >
              <MessageSquare className="h-3.5 w-3.5 mr-1" />
              {$t('components.dashboard.sections.tasks-section.TasksSection.40')}
            </Button>
          </CardContent>
        </Card>
      )}

      <div data-reload-key={reloadKey} hidden />
    </div>
  );
}
