'use client';

import { useTaskReviews } from '@/hooks/use-task-reviews';
import { awaitsLeaderReview, taskStatus } from '@/lib/task-status';

import { useState, useMemo, useCallback, useEffect, useId } from 'react';
import { useShallow } from 'zustand/shallow';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import {
  Eye,
  ListTodo,
  Search,
  Loader2,
  Clock,
  MessageSquare,
  RefreshCw,
  Database,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { OverflowText } from '@/components/dashboard/overflow-text';
import { SectionEmptyState } from '@/components/dashboard/section-empty-state';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { SectionHeader } from '@/components/dashboard/section-header';
import { ArchivedRoomsDialog } from './chat/room-archive';
import { useArchivedRooms } from '@/hooks/use-room-archive';
import { currentHashParams, taskCollaborationHash, taskDetailHash, tasksHash } from '@/lib/nav-hash';
import { useMatrixStore } from '@/lib/matrix-store';
import { useActiveSection } from '@/components/dashboard/use-active-section';
import { useManagers } from '@/hooks/use-agentteams-managers';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import {
  useMergedTaskBoard,
  useLogTaskBoardScan,
  type BoardTask,
  type TaskStatus,
} from '@/hooks/use-task-board';
import { useApiTaskBoard } from '@/hooks/use-projects';
import { useTaskStore } from '@/lib/task-store';
import { openChatRoom } from '@/lib/open-chat-room';
import { mainTasks, subtasksOf, subtaskProgress } from '@/lib/task-hierarchy';
import {
  TASK_STATUS_COLUMNS,
  OutcomeBadge,
  StatusBadge,
  SubtaskProgress,
  TaskRoomActions,
  taskSummaryText,
} from './task-detail-sheet';
import { TaskHistoryPage } from './task-history-page';
import { TaskDetailPage } from './task-detail-page';

// ----- Status config -----

import { INTERACTIVE_CARD_CLASS, handleActivate } from '@/lib/interaction-states';

function shortId(id: string, head = 14): string {
  if (id.length <= head) return id;
  return `${id.slice(0, head)}…`;
}

function displayTime(epochMs: number): string {
  if (!epochMs) return '—';
  const d = new Date(epochMs);
  const now = Date.now();
  const diff = now - epochMs;
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  return d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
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

function TaskPreview({ task, tasks, team, onOpenDetails }: { task: BoardTask; tasks: BoardTask[]; team?: string; onOpenDetails: () => void }) {
  const needsReview = useTaskReviews(task).length > 0;
  const progress = subtaskProgress(task, tasks);
  const summary = taskSummaryText(task.spec);
  return <div className="space-y-2">
    <div className="flex items-start justify-between gap-2"><h3 className="line-clamp-2 text-sm font-semibold">{task.title}</h3><StatusBadge needsReview={needsReview} status={task.status} reason={task.pauseReason} progress={progress} /></div>
    {(team || task.assignedTo) && <p className="truncate text-xs text-muted-foreground">{team || task.assignedTo.replace(/^@([^:]+):.+$/, '$1')}</p>}
    {summary && <p className="line-clamp-2 break-words text-xs leading-5 text-muted-foreground">{summary}</p>}
    <SubtaskProgress task={task} tasks={tasks} />
    <Button variant="ghost" size="sm" className="h-7 px-1 text-xs" onClick={onOpenDetails}>查看完整详情</Button>
  </div>;
}

function TaskCard({
  task,
  managerName,
  workerTeam,
  selected,
  showStatus = true,
  onClick,
  tasks = [],
}: {
  task: BoardTask;
  managerName?: string;
  workerTeam?: string;
  selected?: boolean;
  showStatus?: boolean;
  onClick?: () => void;
  tasks?: BoardTask[];
}) {
  const expanded = selected ?? false;
  const needsReview = useTaskReviews(task).length > 0;
  const progress = subtaskProgress(task, tasks);
  const reviewing = awaitsLeaderReview(task.status, progress);
  const [previewOpen, setPreviewOpen] = useState(false);
  const previewTitle = useId();
  const openDetails = () => { setPreviewOpen(false); onClick?.(); };
  return (
    <Popover open={previewOpen} onOpenChange={setPreviewOpen}>
    <PopoverAnchor asChild>
    <Card
      {...(onClick
        ? {
            role: 'button',
            tabIndex: 0,
            'aria-pressed': expanded,
            onClick: openDetails,
            onKeyDown: handleActivate(openDetails),
          }
        : {})}
      className={`gap-0 rounded-lg border bg-card py-0 shadow-none ${onClick ? INTERACTIVE_CARD_CLASS : 'transition-colors hover:border-foreground/20'} ${expanded ? 'border-primary/35' : 'border-border'}`}
    >
      <CardContent className="space-y-3 p-4">
        <div className="flex items-start gap-2">
          <OverflowText text={task.title} multiline className="min-w-0 flex-1 text-sm font-medium leading-6" />
          <PopoverTrigger asChild>
            <Button type="button" variant="ghost" size="icon" className="size-7 shrink-0"
              aria-label={`预览任务 ${task.title}`} onClick={event => event.stopPropagation()}
              onKeyDown={event => event.stopPropagation()}>
              <Eye className="size-3.5" aria-hidden="true" />
            </Button>
          </PopoverTrigger>
          {!showStatus && (needsReview || reviewing ? <StatusBadge needsReview={needsReview} status={task.status} progress={progress} /> : task.status === 'in_progress' && <Loader2 aria-label="任务正在执行" className="mt-1 size-3.5 shrink-0 text-status-running motion-safe:animate-spin" />)}
        </div>
        <SubtaskProgress task={task} tasks={tasks} />
        {(showStatus || task.outcome || task.dependsOn.length > 0) && <div className="flex items-start gap-2">
          {(showStatus || task.status === 'paused') && <StatusBadge needsReview={needsReview} status={task.status} reason={task.pauseReason} progress={subtaskProgress(task, tasks)} />}
          {task.outcome && <OutcomeBadge outcome={task.outcome} />}
          {task.dependsOn.length > 0 && (
            <Badge
              variant="outline"
              className="text-xs gap-1 border-amber-500/40 text-amber-600 dark:text-amber-400"
              title={`依赖 ${task.dependsOn.length} 个前置任务`}
            >
              依赖 {task.dependsOn.length}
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
    <PopoverContent side="right" align="start" sideOffset={10} collisionPadding={16} className="w-72 max-w-[calc(100vw-32px)] rounded-lg p-3 shadow-md" aria-labelledby={previewTitle}>
      <span id={previewTitle} className="sr-only">任务预览：{task.title}</span>
      {previewOpen && <TaskPreview task={task} tasks={tasks} team={workerTeam} onOpenDetails={openDetails} />}
    </PopoverContent>
    </Popover>
  );
}

export function TasksSection() {
  const reduceMotion = useReducedMotion();
  const { setActiveSection } = useActiveSection();
  const matrixLoggedIn = useMatrixStore((s) => s.isLoggedIn);
  const archivedRooms = useArchivedRooms({}, matrixLoggedIn);
  const archivedRoomIds = useMemo(() => new Set(archivedRooms.data?.rooms.map(room => room.room_id) ?? []), [archivedRooms.data]);
  const clearTasks = useTaskStore((s) => s.clearTasks);

  // D5 双轨：主源 = Controller tasks API（standardized），
  // 降级 = MinIO 直读看板（API 未部署/Controller 故障时 fallback）。
  // Matrix 实时事件（useTaskStore）作为叠加层两轨共享。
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
    const key = (task: BoardTask) => JSON.stringify([task.teamId, task.runId]);
    for (const t of primary.tasks) byId.set(key(t), t);
    const indexedIds = new Set(primary.tasks.map(task => task.runId));
    for (const [, e] of Object.entries(live)) {
      if (indexedIds.has(e.runId)) continue;
      const liveTask = {
        runId: e.runId,
        title: e.title,
        status: e.status as TaskStatus,
        assignedTo: e.senderMatrixUserId,
        roomId: e.roomId,
        dependsOn: [],
        createdAt: e.createdAt,
        outcome: null,
        source: 'matrix-live',
      };
      byId.set(key(liveTask), liveTask);
    }
    return {
      ...primary,
      tasks: Array.from(byId.values()).filter(task => {
        if (task.executionRoomId && archivedRoomIds.has(task.executionRoomId)) return false;
        const children = Array.from(byId.values()).filter(child => child.teamId === task.teamId && child.parentTaskId === task.runId);
        return !children.length || !children.every(child => child.executionRoomId && archivedRoomIds.has(child.executionRoomId));
      }).sort((a, b) => b.createdAt - a.createdAt),
    };
  }, [primary, live, archivedRoomIds]);

  const { data: managers } = useManagers();
  const { data: workers } = useWorkers();

  const [search, setSearch] = useState('');
  const [selectedTaskKey, setSelectedTaskKey] = useState<{ id: string; team?: string } | null>(null);
  const matchesSelectedTask = (task: BoardTask) => selectedTaskKey && task.runId === selectedTaskKey.id &&
    (!selectedTaskKey.team || task.teamId === selectedTaskKey.team);
  const candidates = primary.tasks.filter(matchesSelectedTask);
  const boardSelection = candidates.length > 1 ? undefined : board.tasks.find(matchesSelectedTask);
  // A conversation can still link to a task hidden from the board by archiving.
  const selectedTask = boardSelection ?? (candidates.length === 1 ? candidates[0] : null);
  const selectTask = (task: BoardTask) => {
    window.history.pushState(window.history.state, '', taskDetailHash(task.runId, task.teamId, currentHashParams() ?? undefined));
    setSelectedTaskKey({ id: task.runId, team: task.teamId });
  };
  const closeTask = () => {
    setSelectedTaskKey(null);
    const params = currentHashParams();
    if (window.location.hash.split('?')[0] !== tasksHash() || !params?.has('task')) return;
    params.delete('task');
    params.delete('team');
    params.delete('fromRoom');
    params.delete('fromTask');
    params.delete('workbench');
    window.history.replaceState(window.history.state, '', params.size ? `${tasksHash()}?${params}` : tasksHash());
  };
  const [reloadKey, setReloadKey] = useState(0);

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
      } else {
        setSelectedTaskKey(null);
      }
    };
    applyTaskBoardParams();
    window.addEventListener('hashchange', applyTaskBoardParams);
    return () => window.removeEventListener('hashchange', applyTaskBoardParams);
  }, []);

  const handleReload = useCallback(() => {
    clearTasks();
    setReloadKey((k) => k + 1);
    board.refetch();
  }, [clearTasks, board]);

  // ---- Filters ----
  const filteredTasks = useMemo(() => {
    const roots = mainTasks(board.tasks);
    if (!search) return roots;
    const q = search.toLowerCase();
    return roots.filter((root) => [root, ...subtasksOf(root, board.tasks)].some((t) => {
      if (t.title.toLowerCase().includes(q)) return true;
      if (t.runId.toLowerCase().includes(q)) return true;
      if (t.assignedTo.toLowerCase().includes(q)) return true;
      return false;
    }));
  }, [board.tasks, search]);

  // Group by status for the kanban view
  const history = filteredTasks.filter(task => task.kind === 'history');
  const tasksByStatus = useMemo(() => {
    const map = new Map<TaskStatus, BoardTask[]>(
      TASK_STATUS_COLUMNS.map((c) => [c.key, [] as BoardTask[]]),
    );
    for (const t of filteredTasks) {
      if (t.kind === 'history') continue;
      const list = map.get(t.status) ?? map.get('unknown')!;
      list.push(t);
    }
    return map;
  }, [filteredTasks]);

  if (selectedTask?.kind === 'history') return <TaskHistoryPage task={selectedTask} onClose={closeTask} />;
  if (selectedTask) {
    const teamId = selectedTask.teamId;
    const teamName = findWorkerByName(workers ?? [], selectedTask.assignedTo)?.team;
    const params = currentHashParams();
    const fromRoom = params?.get('fromRoom');
    const fromTask = params?.get('fromTask');
    return <TaskDetailPage key={`${teamId ?? ''}/${selectedTask.runId}`} task={selectedTask} teamId={teamId}
      tasks={boardSelection ? board.tasks : primary.tasks} teamName={teamName} onClose={closeTask} onOpenTask={selectTask}
      collaborationHref={fromRoom && fromTask ? taskCollaborationHash(fromTask, fromRoom) : undefined}
      />;
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title="任务"
        meta={
          <div className="relative w-full min-w-0 sm:w-96">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              aria-label="搜索任务"
              placeholder="搜索任务标题 / Run ID / 负责人..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 pl-9"
            />
          </div>
        }
        actions={
          <div className="flex items-center gap-2">
            <ArchivedRoomsDialog onSelectRoom={openChatRoom} />
            <Button
              variant="outline"
              size="sm"
              onClick={handleReload}
              disabled={board.isLoading}
              title={
              apiBoard.degraded
                ? '清空 Matrix 缓存并重新拉取 MinIO 任务'
                : '清空 Matrix 实时叠加并重新拉取 Controller 任务 API'
            }
            >
              <RefreshCw className={`h-3.5 w-3.5 mr-1 ${board.isLoading ? 'animate-spin' : ''}`} />
              刷新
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
                MinIO 暂未发现任务数据（Controller API 已降级）
              </p>
              <p className="text-muted-foreground">
                Bucket <code className="font-mono">{minioBoard.bucket}</code> · 扫描路径{' '}
                <code className="font-mono">shared/tasks/, agents/*/task-history.json</code>
                {minioBoard.matchedPrefixes.length > 0 && (
                  <>
                    {' '}· 匹配:{' '}
                    <code className="font-mono">{minioBoard.matchedPrefixes.join(', ')}</code>
                  </>
                )}
              </p>
              <p className="text-muted-foreground/70">
                数据完全来自 Matrix 房间实时消息:Manager 在 Worker 房间内的
                <code className="font-mono mx-1">agentteams.workflow</code>
                结构体会在实时列出现;MinIO 同步后将在持久列出现。
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* One quiet empty state instead of eight oversized empty columns. */}
      {filteredTasks.length === 0 && <div className="rounded-xl border border-border bg-muted/10">
        <SectionEmptyState title={board.isLoading ? '正在加载任务…' : (apiBoard.degraded && minioBoard.error) ? '暂时无法读取任务' : search ? '未找到匹配任务' : '暂无任务'} description={(apiBoard.degraded && minioBoard.error) ? '请刷新重试。' : search ? '试试其他关键词。' : '与助手创建任务后，可以在这里跟进执行进度。'} />
      </div>}

      {/* Neutral columns; state color is limited to the header indicator. */}
      {filteredTasks.length > history.length && (
        <div className="space-y-5">
          {[
            { title: '任务流程', keys: ['pending', 'assigned', 'in_progress', 'submitted', 'completed'], layout: 'grid-cols-1 md:grid-cols-3 xl:grid-cols-5' },
            { title: '需要关注', keys: [...(tasksByStatus.get('paused')?.length ? ['paused'] : []), 'blocked', 'revision', 'failed', ...(tasksByStatus.get('unknown')?.length ? ['unknown'] : [])], layout: 'grid-cols-1 md:grid-cols-3' },
            ...(tasksByStatus.get('cancelled')?.length ? [{ title: '已取消', keys: ['cancelled'], layout: 'grid-cols-1' }] : []),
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
                        暂无任务
                      </p>
                    ) : (
                      list.map((t) => {
                        const mgr = findManagerByMatrixId(managers ?? [], t.assignedTo);
                        const wk = findWorkerByName(workers ?? [], t.assignedTo);
                        return (
                          <motion.div
                            key={JSON.stringify([t.teamId, t.runId])}
                            layout={reduceMotion ? false : 'position'}
                            initial={{ opacity: 0, y: reduceMotion ? 0 : 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: reduceMotion ? 0 : -4 }}
                            transition={{ duration: reduceMotion ? 0 : 0.16 }}
                          >
                            <TaskCard
                              task={t}
                              tasks={board.tasks}
                              managerName={mgr}
                              workerTeam={wk?.team}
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

      {/* Not-logged-in fallback */}
      {!matrixLoggedIn && (
        <Card className="glass-card">
          <CardContent className="p-12 text-center">
            <ListTodo className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
            <p className="text-sm font-medium">尚未登录 Matrix</p>
            <p className="text-xs text-muted-foreground mt-1">
              登录后可看到 Manager / Worker 实时工作汇报
            </p>
            <Button
              variant="default"
              size="sm"
              className="mt-4"
              onClick={() => setActiveSection('chat')}
            >
              <MessageSquare className="h-3.5 w-3.5 mr-1" />
              前往聊天登录
            </Button>
          </CardContent>
        </Card>
      )}

      <div data-reload-key={reloadKey} hidden />
      {history.length > 0 && <details className="rounded-xl border p-3">
        <summary className="cursor-pointer text-sm font-medium">历史任务（只读） · {history.length}</summary>
        <ul className="mt-2 divide-y">
          {history.map(task => <li key={JSON.stringify([task.teamId, task.runId])}>
            <button type="button" onClick={() => selectTask(task)} className="flex w-full justify-between gap-3 py-2 text-left text-sm">
              <span className="break-words">{task.title}</span>
              <span className="text-muted-foreground">{task.teamId} · {task.legacyStatus || '未知'}</span>
            </button>
          </li>)}
        </ul>
      </details>}
    </div>
  );
}
