'use client';

import { useState } from 'react';
import { GitBranch, CircleAlert, Loader2, RefreshCw, Pause, Play, Map as MapIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import {
  useProjectWorkflow,
  usePauseProject,
  useResumeProject,
  useReplanProject,
} from '@/hooks/use-projects';
import { ApiError } from '@/lib/api-error';
import type { WorkflowNodeStatus } from '@/lib/agentteams-projects-api';
import { ProjectTimelinePanel } from '../project-timeline-panel';
import { ProjectEventsPanel } from '../project-events-panel';
import { ProjectAttentionPanel } from '../project-attention-panel';
import { ProjectSignalEventsPanel } from '../project-signal-events-panel';
import { ProjectSpawnsPanel } from '../project-spawns-panel';
import { useNowTick } from '@/hooks/use-now-tick';
import {
  NODE_STATUS_COLOR,
  NODE_STATUS_LABEL,
  normalizeNodeStatus,
  toastMutationError,
} from './workflow-config';
import { ProjectStatusBadge } from './status-views';
import { TaskDetailRow } from './task-detail';
import { MetaEditorEntry } from './meta-editor';
import { $t } from '@/lib/i18n';

// ----- Workflow detail panel -----

// Exported so the task board's project view can embed the governance panel
// (pause / resume / replan / cancel / artifacts / timeline) for a selected
// project. Internal workflow helpers stay
// module-private; only the panel itself crosses module boundaries.
export function WorkflowDetail({
  projectId,
  teamId,
}: {
  projectId: string;
  teamId?: string;
}) {
  const { data: wf, isLoading, isError, error, refetch, isRefetching } = useProjectWorkflow(
    projectId,
    teamId,
  );
  const pauseMutation = usePauseProject();
  const resumeMutation = useResumeProject();
  const replanMutation = useReplanProject();

  // Pause dialog (reason) + replan dialog (JSON tasks) local state.
  const [pauseOpen, setPauseOpen] = useState(false);
  const [pauseReason, setPauseReason] = useState('');
  const [replanOpen, setReplanOpen] = useState(false);
  const [replanText, setReplanText] = useState('');

  const mutationTeamId = teamId ?? wf?.team_id;
  // Shared ticking clock for the attention panel's overdue highlight; the
  // server-resolved expires_at is authoritative, this only re-renders it.
  const now = useNowTick(30_000);

  const handlePause = () => {
    pauseMutation.mutate(
      { projectId, teamId: mutationTeamId, reason: pauseReason.trim() || undefined },
      {
        onSuccess: () => {
          setPauseOpen(false);
          setPauseReason('');
          toast.success($t('components.dashboard.sections.projects.workflow-detail.handlePause.1'), { description: $t('components.dashboard.sections.projects.workflow-detail.handlePause.2') });
        },
        onError: (err) => toastMutationError($t('components.dashboard.sections.projects.workflow-detail.handlePause.3'), err),
      },
    );
  };

  const handleResume = () => {
    resumeMutation.mutate(
      { projectId, teamId: mutationTeamId },
      {
        onSuccess: () => toast.success($t('components.dashboard.sections.projects.workflow-detail.handleResume.1'), { description: $t('components.dashboard.sections.projects.workflow-detail.handleResume.2') }),
        onError: (err) => toastMutationError($t('components.dashboard.sections.projects.workflow-detail.handleResume.3'), err),
      },
    );
  };

  const handleReplan = () => {
    let tasks: unknown[];
    try {
      const parsed = JSON.parse(replanText.trim());
      if (!Array.isArray(parsed)) {
        throw new Error($t('components.dashboard.sections.projects.workflow-detail.handleReplan.1'));
      }
      tasks = parsed;
    } catch (parseErr) {
      toast.error($t('components.dashboard.sections.projects.workflow-detail.handleReplan.2'), {
        description: parseErr instanceof Error ? parseErr.message : String(parseErr),
      });
      return;
    }
    replanMutation.mutate(
      { projectId, teamId: mutationTeamId, tasks },
      {
        onSuccess: () => {
          setReplanOpen(false);
          setReplanText('');
          toast.success($t('components.dashboard.sections.projects.workflow-detail.handleReplan.3'), { description: $t('components.dashboard.sections.projects.workflow-detail.handleReplan.4') });
        },
        onError: (err) => toastMutationError($t('components.dashboard.sections.projects.workflow-detail.handleReplan.5'), err),
      },
    );
  };

  const openReplanDialog = () => {
    // Seed the editor with the current graph so adjustments are easy.
    // tasks_detail has no depends_on field — rebuild dependencies from the
    // workflow edges (edge source -> target means target depends on source)
    // so submitting the seed verbatim preserves the original DAG.
    const dependsOf = new Map<string, string[]>();
    for (const edge of wf?.edges ?? []) {
      const list = dependsOf.get(edge.target) ?? [];
      list.push(edge.source);
      dependsOf.set(edge.target, list);
    }
    const current = (wf?.nodes ?? []).map((node) => ({
      taskId: node.id,
      ...(node.parent_task_id ? { parentTaskId: node.parent_task_id } : {}),
      title: node.name,
      ...(node.assignee ? { assignedTo: node.assignee } : {}),
      // status deliberately omitted: the controller preserves the previous
      // status when a task id already exists (and defaults to planned) —
      // an explicit status here would override in-flight/completed states
      // and pollute the new plan.
      ...((dependsOf.get(node.id)?.length ?? 0) > 0
        ? { dependsOn: dependsOf.get(node.id) }
        : {}),
    }));
    setReplanText(JSON.stringify(current, null, 2));
    setReplanOpen(true);
  };

  const resumeInterrupt = wf?.interrupts.find(
    (it) => it.action_request?.action === 'resume' && it.config?.allow_accept,
  );

  const canPause = wf && (wf.status === 'active' || wf.status === 'planning');
  const canReplan = wf && wf.status === 'active' && (wf.plan_type ?? 'dag') === 'dag';

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-10 text-muted-foreground text-sm gap-2">
        <Loader2 className="h-4 w-4 animate-spin" />{$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.1')}
      </div>
    );
  }

  if (isError || !wf) {
    // 409 = the same project_id exists in multiple teams ((team, project_id) composite identity);
    // show a dedicated notice rather than a generic "unavailable".
    const ambiguous =
      error instanceof ApiError && error.status === 409;
    return (
      <div className="text-center py-10 text-muted-foreground text-sm space-y-1">
        {ambiguous ? (
          <>
            <p>{$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.2')}</p>
            <p className="text-xs">
              {$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.3')}
            </p>
          </>
        ) : (
          <p>{$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.4')}</p>
        )}
      </div>
    );
  }

  const taskCount = wf.values?.task_count ?? {};
  const statuses = Object.entries(taskCount);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold flex items-center gap-1.5">
          <GitBranch className="h-4 w-4" />
          {wf.title}
          <ProjectStatusBadge status={wf.status} />
          {/* Project meta editing (ETag/If-Match; 405 → entry silently hidden) */}
          <MetaEditorEntry
            kind="project"
            id={wf.project_id}
            title={wf.title}
            teamId={mutationTeamId}
            onSaved={() => refetch()}
          />
        </h3>
        <div className="flex items-center gap-1">
          {canPause && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPauseOpen(true)}
              disabled={pauseMutation.isPending}
              className="text-xs"
            >
              <Pause className="h-3.5 w-3.5 mr-1" />
              {$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.5')}
            </Button>
          )}
          {canReplan && (
            <Button
              variant="outline"
              size="sm"
              onClick={openReplanDialog}
              disabled={replanMutation.isPending}
              className="text-xs"
            >
              <MapIcon className="h-3.5 w-3.5 mr-1" />
              {$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.6')}
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => refetch()} disabled={isRefetching}>
            <RefreshCw className={`h-3.5 w-3.5 ${isRefetching ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {/* Pause dialog: optional reason (POST .../pause) */}
      <Dialog open={pauseOpen} onOpenChange={setPauseOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.7')}</DialogTitle>
            <DialogDescription>
              {$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.8')}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={pauseReason}
            onChange={(e) => setPauseReason(e.target.value)}
            placeholder={$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.9')}
            rows={3}
            className="text-sm"
          />
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setPauseOpen(false)}>
              {$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.10')}
            </Button>
            <Button
              size="sm"
              onClick={handlePause}
              disabled={pauseMutation.isPending}
            >
              {pauseMutation.isPending && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />}
              {$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.11')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Replan dialog: JSON tasks payload (POST .../replan) */}
      <Dialog open={replanOpen} onOpenChange={setReplanOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.12')}</DialogTitle>
            <DialogDescription>
              {$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.13')}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={replanText}
            onChange={(e) => setReplanText(e.target.value)}
            placeholder={$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.14')}
            rows={10}
            className="font-mono text-xs"
          />
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setReplanOpen(false)}>
              {$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.15')}
            </Button>
            <Button
              size="sm"
              onClick={handleReplan}
              disabled={replanMutation.isPending}
            >
              {replanMutation.isPending && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />}
              {$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.16')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {wf.team_id && (
        <p className="text-xs text-muted-foreground">
          {wf.team_id ? $t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.17', wf.team_id) : ''}
          {wf.mode ?? 'project'} · {wf.plan_type ?? 'dag'}
          {wf.source ? $t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.18', wf.source) : ''}
        </p>
      )}

      {/* Interrupts (paused project surfaces action_request resume) */}
      {wf.interrupts.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-muted-foreground">{$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.19')}</p>
          {wf.pause_reason && (
            <p className="text-xs text-orange-700 dark:text-orange-400">
              {$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.20', wf.pause_reason)}
            </p>
          )}
          {wf.interrupts.map((it) => (
            <div
              key={it.id}
              className="rounded-lg border border-orange-500/30 bg-orange-500/5 p-2.5 text-xs"
            >
              <p className="font-medium text-orange-700 dark:text-orange-400 flex items-center gap-1.5">
                <CircleAlert className="h-3.5 w-3.5" />
                {it.value}
                {it.description && <span className="font-normal opacity-75">— {it.description}</span>}
              </p>
              {it.action_request && (
                <p className="text-xs text-muted-foreground mt-1 font-mono">
                  action: {it.action_request.action}
                  {it.config?.allow_accept ? $t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.21') : ''}
                </p>
              )}
              {it === resumeInterrupt && (
                <Button
                  size="sm"
                  className="mt-1.5 text-xs"
                  onClick={handleResume}
                  disabled={resumeMutation.isPending}
                >
                  {resumeMutation.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5 mr-1" />
                  )}
                  {$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.22')}
                </Button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Loop progress */}
      {wf.loop && (
        <div className="rounded-lg border p-2.5 text-xs space-y-1">
          <p className="font-semibold text-muted-foreground">
            {$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.23')}
            {wf.loop.status && <span className="ml-2 font-normal opacity-75">{wf.loop.status}</span>}
          </p>
          {wf.loop.pause_sources && wf.loop.pause_sources.length > 0 && (
            // Additive pause gate (#1402/#1431): dispatch stays paused while
            // any source remains. Resuming one source leaves the others.
            <p className="text-amber-700 dark:text-amber-400">
              {$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.27', wf.loop.pause_sources
                .map((source) => (source === 'user' ? $t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.24') : source === 'project' ? $t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.25') : source))
                .join($t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.26')))}
            </p>
          )}
          {typeof wf.loop.current_iteration === 'number' &&
            typeof wf.loop.max_iterations === 'number' && (
              <div className="flex items-center gap-2">
                <div className="h-1.5 flex-1 rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full bg-violet-500/70"
                    style={{
                      width: `${Math.min(100, (wf.loop.current_iteration / Math.max(1, wf.loop.max_iterations)) * 100)}%`,
                    }}
                  />
                </div>
                <span className="text-xs text-muted-foreground">
                  {wf.loop.current_iteration}/{wf.loop.max_iterations}
                </span>
              </div>
            )}
          {wf.loop.goal && <p className="text-muted-foreground pt-1">{wf.loop.goal}</p>}
          {wf.loop.tasks && wf.loop.tasks.length > 0 && (
            <div className="pt-2 space-y-1">
              {wf.loop.tasks.map((t) => (
                <div key={t.task_id} className="flex items-center gap-2 text-xs">
                  <span className="font-mono text-xs text-muted-foreground">{t.task_id}</span>
                  <span className="truncate">{t.title}</span>
                  {t.assigned_to && <span className="text-xs text-muted-foreground">{t.assigned_to}</span>}
                  {t.status && (
                    <Badge className={`text-xs border ${NODE_STATUS_COLOR[normalizeNodeStatus(t.status)]}`}>
                      {NODE_STATUS_LABEL[normalizeNodeStatus(t.status)]}
                    </Badge>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Next runnable tasks (next: all dependencies complete, currently executable) */}
      {wf.next.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-muted-foreground mb-1.5">
            {$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.28', wf.next.length)}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {wf.next.map((taskId) => {
              const node = wf.nodes.find((n) => n.id === taskId);
              return (
                <Badge
                  key={taskId}
                  className="text-xs border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                >
                  {node?.name ?? taskId}
                </Badge>
              );
            })}
          </div>
        </div>
      )}

      {/* Task count distribution */}
      {statuses.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-muted-foreground mb-1.5">{$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.29')}</p>
          <div className="flex flex-wrap gap-1.5">
            {statuses.map(([status, count]) => (
              <Badge key={status} className={`text-xs border ${NODE_STATUS_COLOR[status as WorkflowNodeStatus] ?? ''}`}>
                {NODE_STATUS_LABEL[status as WorkflowNodeStatus] ?? status}: {count}
              </Badge>
            ))}
          </div>
        </div>
      )}

      {/* Task details (includeTasks → tasks_detail + artifact download) */}
      {wf.tasks_detail && wf.tasks_detail.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-muted-foreground mb-1.5">
            {$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.30', wf.tasks_detail.length)}
          </p>
          <div className="space-y-1.5">
            {wf.tasks_detail.map((t) => (
              <TaskDetailRow
                key={t.task_id}
                task={t}
                projectId={wf.project_id}
                teamId={mutationTeamId}
                roomId={wf.source_room_id}
                onMetaSaved={() => refetch()}
              />
            ))}
          </div>
        </div>
      )}

      {/* Attention aggregate (controller /attention, upstream #1434) */}
      <ProjectAttentionPanel projectId={wf.project_id} teamId={mutationTeamId} now={now} />

      {/* Spawn subagent tree + lazy message stream (controller /spawns) */}
      <ProjectSpawnsPanel projectId={wf.project_id} teamId={mutationTeamId} />

      {/* Intervention timeline (controller history endpoint) */}
      <ProjectTimelinePanel projectId={wf.project_id} teamId={mutationTeamId} />

      {/* Task-transition event stream (controller /events, upstream #1233) */}
      <ProjectEventsPanel projectId={wf.project_id} teamId={mutationTeamId} />

      {/* Protocol signal feed (controller /signal-events, upstream #1433) */}
      <ProjectSignalEventsPanel projectId={wf.project_id} teamId={mutationTeamId} />

      {/* Nodes */}
      <div>
        <p className="text-xs font-semibold text-muted-foreground mb-1.5">
          {$t('components.dashboard.sections.projects.workflow-detail.WorkflowDetail.31', wf.nodes.length)}
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
          {wf.nodes.map((n) => (
            <div key={n.id} className="rounded-lg border bg-background/40 p-2 text-xs flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-medium">{n.name}</p>
                <p className="text-xs text-muted-foreground font-mono truncate">{n.id}</p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {n.assignee && <span className="text-xs text-muted-foreground">{n.assignee}</span>}
                <Badge className={`text-xs border ${NODE_STATUS_COLOR[n.status] ?? ''}`}>
                  {NODE_STATUS_LABEL[n.status] ?? n.status}
                </Badge>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
