'use client';

// Superseded by ManagerDrawer (right Sheet, full config); the list page no longer mounts this component.
// The file is kept to reuse its selectors and task aggregation logic when the "coordinated teams / Workers / tasks" read-only panel
// is wired back into the drawer: do not treat it as a detail entry again.

import { useMemo } from 'react';
import { useShallow } from 'zustand/shallow';
import { Crown, ListTodo, Loader2, CircleCheck, CircleX } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { CopyButton } from '@/components/dashboard/copy-button';
import { StatusDot } from '@/components/dashboard/status-dot';
import { PhaseBadge, RuntimeBadge } from '@/components/dashboard/phase-badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { RUNTIME_LABELS, WORKER_PHASE_BADGE_CLASSES } from '@/lib/phase-colors';
import type { ManagerResponse, TeamResponse, WorkerResponse } from '@/lib/agentteams-api';
import { getManagedTeams, getManagedWorkers, getManagerSkills } from './manager-selectors';
import { useTaskStore, selectTaskList } from '@/lib/task-store';
import { actorFromManager, actorAsLeader } from '@/lib/task-actors';
import { $t } from '@/lib/i18n';

const DETAIL_FIELDS: Array<[string, (_m: ManagerResponse) => string]> = [
  [$t('components.dashboard.sections.managers.manager-detail-dialog.DETAIL_FIELDS.1'), (m) => m.name],
  [$t('components.dashboard.sections.managers.manager-detail-dialog.DETAIL_FIELDS.2'), (m) => m.state],
  [$t('components.dashboard.sections.managers.manager-detail-dialog.DETAIL_FIELDS.3'), (m) => m.model || '-'],
  [$t('components.dashboard.sections.managers.manager-detail-dialog.DETAIL_FIELDS.4'), (m) => RUNTIME_LABELS[m.runtime] || m.runtime || '-'],
  [$t('components.dashboard.sections.managers.manager-detail-dialog.DETAIL_FIELDS.5'), (m) => m.image || '-'],
  [$t('components.dashboard.sections.managers.manager-detail-dialog.DETAIL_FIELDS.6'), (m) => m.version || '-'],
  [$t('components.dashboard.sections.managers.manager-detail-dialog.DETAIL_FIELDS.7'), (m) => (m.welcomeSent ? $t('components.dashboard.sections.managers.manager-detail-dialog.DETAIL_FIELDS.8') : $t('components.dashboard.sections.managers.manager-detail-dialog.DETAIL_FIELDS.9'))],
  [$t('components.dashboard.sections.managers.manager-detail-dialog.DETAIL_FIELDS.10'), (m) => m.message || '-'],
];

function DetailRow({ label, value, copy }: { label: string; value: string; copy?: string }) {
  return (
    <div className="flex justify-between py-1 border-b border-border/50">
      <span className="text-muted-foreground">{label}</span>
      {copy ? (
        <div className="flex items-center gap-1 min-w-0 max-w-[60%]">
          <span className="font-mono text-xs truncate">{value}</span>
          <CopyButton text={copy} />
        </div>
      ) : (
        <span className="font-mono text-xs max-w-[60%] text-right break-all">{value}</span>
      )}
    </div>
  );
}

function renderTaskRow(
  task: { runId: string; title: string; status: string; updatedAt: number },
  perspective: 'global' | 'leader',
) {
  const running = task.status === 'in_progress' || task.status === 'running';
  const complete = task.status === 'completed' || task.status === 'success' || task.status === 'done';
  const failed = task.status === 'failed' || task.status === 'error' || task.status === 'cancelled';
  const Accent = perspective === 'global' ? Crown : ListTodo;
  return (
    <div
      key={task.runId}
      className="flex items-center gap-2 px-2 py-1.5 rounded bg-muted/30 text-xs"
    >
      {complete ? (
        <CircleCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
      ) : failed ? (
        <CircleX className="h-3.5 w-3.5 text-red-500 shrink-0" />
      ) : (
        <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-500 shrink-0" />
      )}
      <Accent className="h-3 w-3 text-violet-500 shrink-0" />
      <span className="flex-1 truncate">{task.title}</span>
      <span className="font-mono text-xs text-muted-foreground">
        {task.runId.slice(0, 8)}
      </span>
      <span className="text-muted-foreground text-xs">
        {new Date(task.updatedAt).toLocaleTimeString()}
      </span>
      {running && <Badge variant="outline" className="text-xs px-1 py-0">{$t('components.dashboard.sections.managers.manager-detail-dialog.renderTaskRow.1')}</Badge>}
    </div>
  );
}

export function ManagerDetailDialog({
  manager,
  workers,
  teams,
  onOpenChange,
}: {
  manager: ManagerResponse | null;
  workers: WorkerResponse[];
  teams: TeamResponse[];
  onOpenChange: (_open: boolean) => void;
}) {
  const skills = manager ? getManagerSkills(manager) : [];
  const managedTeams = manager ? getManagedTeams(teams, manager.name) : [];
  const managedWorkers = manager ? getManagedWorkers(workers, teams, manager.name) : [];

  // Live in-flight tasks for this Manager, sliced into two perspectives:
  //  - globalTasks: workflow messages where the Manager is the sender (its
  //    own dispatched tasks, regardless of which room they ended up in)
  //  - leaderTasks: workflow messages that originated in any Team room the
  //    Manager leads (covers Worker-reported sub-flows inside the team)
  const tasks = useTaskStore(useShallow((s) => selectTaskList(s.tasks)));
  const { globalTasks, leaderTasks } = useMemo(() => {
    if (!manager) return { globalTasks: [], leaderTasks: [] };
    const global = actorFromManager(manager);
    const leader = actorAsLeader(manager, teams);
    return {
      globalTasks: tasks
        .filter(
          (t) =>
            t.senderMatrixUserId === global.matrixUserId || global.roomIds.has(t.roomId),
        )
        .slice(0, 8),
      leaderTasks: tasks
        .filter((t) => leader.roomIds.has(t.roomId) && !(global.roomIds.has(t.roomId) && t.senderMatrixUserId === global.matrixUserId))
        .slice(0, 8),
    };
  }, [manager, tasks, teams]);

  const countByStatus = (arr: typeof tasks) => ({
    running: arr.filter((t) => t.status === 'in_progress' || t.status === 'running').length,
    completed: arr.filter((t) => t.status === 'completed' || t.status === 'success' || t.status === 'done').length,
    failed: arr.filter((t) => t.status === 'failed' || t.status === 'error' || t.status === 'cancelled').length,
  });
  const globalCounts = countByStatus(globalTasks);
  const leaderCounts = countByStatus(leaderTasks);

  return (
    <Dialog open={!!manager} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-w-[95vw] max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.managers.manager-detail-dialog.ManagerDetailDialog.1')}{manager?.name}</DialogTitle>
        </DialogHeader>
        {manager && (
          <div className="space-y-3 py-4 text-sm">
            <div className="flex items-center gap-2 mb-3">
              <StatusDot phase={manager.phase} />
              <PhaseBadge kind="manager" phase={manager.phase} />
              <RuntimeBadge runtime={manager.runtime || ''} />
            </div>
            {DETAIL_FIELDS.map(([label, read]) => (
              <DetailRow key={label} label={label} value={read(manager)} />
            ))}
            <DetailRow
              label={$t('components.dashboard.sections.managers.manager-detail-dialog.ManagerDetailDialog.2')}
              value={manager.matrixUserID || '-'}
              copy={manager.matrixUserID || undefined}
            />
            <DetailRow
              label={$t('components.dashboard.sections.managers.manager-detail-dialog.ManagerDetailDialog.3')}
              value={manager.roomID || '-'}
              copy={manager.roomID || undefined}
            />
            <div className="pt-2">
              <p className="text-muted-foreground mb-2">{$t('components.dashboard.sections.managers.manager-detail-dialog.ManagerDetailDialog.4')}</p>
              <div className="flex flex-wrap gap-1">
                {skills.map((skill) => (
                  <Badge key={skill} variant="outline" className="text-xs">
                    {skill}
                  </Badge>
                ))}
              </div>
            </div>
            <div className="pt-2">
              <p className="text-muted-foreground mb-2">{$t('components.dashboard.sections.managers.manager-detail-dialog.ManagerDetailDialog.5')}</p>
              <div className="flex flex-wrap gap-1">
                {managedTeams.length > 0 ? (
                  managedTeams.map((t) => (
                    <Badge key={t.name} variant="secondary" className="text-xs gap-1">
                      {t.name}
                      <Badge variant="outline" className="text-xs px-1 py-0">
                        {t.readyWorkers}/{t.totalWorkers}
                      </Badge>
                    </Badge>
                  ))
                ) : (
                  <span className="text-xs text-muted-foreground">-</span>
                )}
              </div>
            </div>
            <div className="pt-2">
              <p className="text-muted-foreground mb-2">{$t('components.dashboard.sections.managers.manager-detail-dialog.ManagerDetailDialog.6')}</p>
              <div className="flex flex-wrap gap-1">
                {managedWorkers.length > 0 ? (
                  managedWorkers.map((w) => (
                    <Badge
                      key={w.name}
                      variant="secondary"
                      className={`text-xs ${WORKER_PHASE_BADGE_CLASSES[w.phase] || ''}`}
                    >
                      {w.name}
                    </Badge>
                  ))
                ) : (
                  <span className="text-xs text-muted-foreground">-</span>
                )}
              </div>
            </div>
            <div className="pt-2">
              <div className="flex items-center justify-between mb-2">
                <p className="text-muted-foreground flex items-center gap-1.5">
                  <Crown className="h-3.5 w-3.5" />
                  {$t('components.dashboard.sections.managers.manager-detail-dialog.ManagerDetailDialog.7')}
                </p>
                <div className="flex items-center gap-2 text-xs">
                  {globalCounts.running > 0 && (
                    <span className="flex items-center gap-0.5 text-violet-600 dark:text-violet-400">
                      <Loader2 className="h-3 w-3" />
                      {globalCounts.running}
                    </span>
                  )}
                  {globalCounts.completed > 0 && (
                    <span className="flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400">
                      <CircleCheck className="h-3 w-3" />
                      {globalCounts.completed}
                    </span>
                  )}
                  {globalCounts.failed > 0 && (
                    <span className="flex items-center gap-0.5 text-red-600 dark:text-red-400">
                      <CircleX className="h-3 w-3" />
                      {globalCounts.failed}
                    </span>
                  )}
                </div>
              </div>
              {globalTasks.length === 0 ? (
                <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.managers.manager-detail-dialog.ManagerDetailDialog.8')}</p>
              ) : (
                <div className="space-y-1.5">
                  {globalTasks.map((task) => renderTaskRow(task, 'global'))}
                </div>
              )}
            </div>
            <div className="pt-2">
              <div className="flex items-center justify-between mb-2">
                <p className="text-muted-foreground flex items-center gap-1.5">
                  <ListTodo className="h-3.5 w-3.5" />
                  {$t('components.dashboard.sections.managers.manager-detail-dialog.ManagerDetailDialog.9')}
                  <span className="text-xs text-muted-foreground/70">
                    {$t('components.dashboard.sections.managers.manager-detail-dialog.ManagerDetailDialog.10', managedTeams.length)}
                  </span>
                </p>
                <div className="flex items-center gap-2 text-xs">
                  {leaderCounts.running > 0 && (
                    <span className="flex items-center gap-0.5 text-violet-600 dark:text-violet-400">
                      <Loader2 className="h-3 w-3" />
                      {leaderCounts.running}
                    </span>
                  )}
                  {leaderCounts.completed > 0 && (
                    <span className="flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400">
                      <CircleCheck className="h-3 w-3" />
                      {leaderCounts.completed}
                    </span>
                  )}
                  {leaderCounts.failed > 0 && (
                    <span className="flex items-center gap-0.5 text-red-600 dark:text-red-400">
                      <CircleX className="h-3 w-3" />
                      {leaderCounts.failed}
                    </span>
                  )}
                </div>
              </div>
              {leaderTasks.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {managedTeams.length > 0
                    ? $t('components.dashboard.sections.managers.manager-detail-dialog.ManagerDetailDialog.11')
                    : $t('components.dashboard.sections.managers.manager-detail-dialog.ManagerDetailDialog.12')}
                </p>
              ) : (
                <div className="space-y-1.5">
                  {leaderTasks.map((task) => renderTaskRow(task, 'leader'))}
                </div>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
