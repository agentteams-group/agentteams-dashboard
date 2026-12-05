'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale } from '@/lib/dashboard-locale';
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
  const { t: translate } = useDashboardLocale();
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
          toast.success(translate('项目已暂停'), { description: translate('团队已收到暂停通知') });
        },
        onError: (err) => toastMutationError(tr('暂停'), err),
      },
    );
  };

  const handleResume = () => {
    resumeMutation.mutate(
      { projectId, teamId: mutationTeamId },
      {
        onSuccess: () => toast.success(translate('项目已恢复'), { description: translate('任务继续执行') }),
        onError: (err) => toastMutationError(tr('恢复'), err),
      },
    );
  };

  const handleReplan = () => {
    let tasks: unknown[];
    try {
      const parsed = JSON.parse(replanText.trim());
      if (!Array.isArray(parsed)) {
        throw new Error(translate('必须是 tasks 数组（JSON）'));
      }
      tasks = parsed;
    } catch (parseErr) {
      toast.error(translate('JSON 解析失败'), {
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
          toast.success(translate('项目已重规划'), { description: translate('新 DAG 已生效') });
        },
        onError: (err) => toastMutationError(tr('重规划'), err),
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
        <Loader2 className="h-4 w-4 animate-spin" /> {translate('加载工作流…')}
      </div>
    );
  }

  if (isError || !wf) {
    // 409 = 同一 project_id 在多个团队存在（(team, project_id) 复合身份），
    // 单独提示而非笼统的"不可用"。
    const ambiguous =
      error instanceof ApiError && error.status === 409;
    return (
      <div className="text-center py-10 text-muted-foreground text-sm space-y-1">
        {ambiguous ? (
          <>
            <p>{translate('该项目 id 在多个团队下存在（Controller 返回 409）。')}</p>
            <p className="text-xs">
              {translate('请从左侧选择带正确团队标签的条目重试；若列表只显示一条，请在 Controller 侧核对 project meta 的 team 归属。')}
            </p>
          </>
        ) : (
          <p>{translate('无法加载项目工作流（项目不存在或 API 不可用）')}</p>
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
          {/* 项目 meta 编辑（ETag/If-Match；405 → 入口静默隐藏） */}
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
              {translate('暂停')}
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
              {translate('重规划')}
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
            <DialogTitle>{translate('暂停项目')}</DialogTitle>
            <DialogDescription>
              {translate('暂停后任务停止派发，团队会收到暂停通知。可在中断卡处随时恢复。')}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={pauseReason}
            onChange={(e) => setPauseReason(e.target.value)}
            placeholder={translate('暂停原因（可选，将通知团队）')}
            rows={3}
            className="text-sm"
          />
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setPauseOpen(false)}>
              {translate('取消')}
            </Button>
            <Button
              size="sm"
              onClick={handlePause}
              disabled={pauseMutation.isPending}
            >
              {pauseMutation.isPending && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />}
              {translate('确认暂停')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Replan dialog: JSON tasks payload (POST .../replan) */}
      <Dialog open={replanOpen} onOpenChange={setReplanOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{translate('重规划 DAG')}</DialogTitle>
            <DialogDescription>
              {translate('粘贴新任务图（tasks 数组：taskId/title/assignedTo/dependsOn/status）。 Controller 校验重复任务、未知依赖与环。有任务执行中时会被 409 拒绝。')}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={replanText}
            onChange={(e) => setReplanText(e.target.value)}
            placeholder={translate('[{"taskId":"t1","title":"任务一","dependsOn":[]}]')}
            rows={10}
            className="font-mono text-xs"
          />
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setReplanOpen(false)}>
              {translate('取消')}
            </Button>
            <Button
              size="sm"
              onClick={handleReplan}
              disabled={replanMutation.isPending}
            >
              {replanMutation.isPending && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />}
              {translate('提交重规划')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {wf.team_id && (
        <p className="text-xs text-muted-foreground">
          {wf.team_id ? translate('团队 {1} · ', { 1: String(wf.team_id) }) : ''}
          {wf.mode ?? 'project'} · {wf.plan_type ?? 'dag'}
          {wf.source ? translate(' · 来源 {1}', { 1: String(wf.source) }) : ''}
        </p>
      )}

      {/* Interrupts (paused project surfaces action_request resume) */}
      {wf.interrupts.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-muted-foreground">{translate('中断')}</p>
          {wf.pause_reason && (
            <p className="text-xs text-orange-700 dark:text-orange-400">
              {translate('暂停原因：')}{wf.pause_reason}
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
                  {it.config?.allow_accept ? translate(' · 可接受(恢复)') : ''}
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
                  {translate('恢复执行')}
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
            {translate('Loop 进度')}
            {wf.loop.status && <span className="ml-2 font-normal opacity-75">{wf.loop.status}</span>}
          </p>
          {wf.loop.pause_sources && wf.loop.pause_sources.length > 0 && (
            // Additive pause gate (#1402/#1431): dispatch stays paused while
            // any source remains. Resuming one source leaves the others.
            <p className="text-amber-700 dark:text-amber-400">
              {translate('暂停来源：')}
              {wf.loop.pause_sources
                .map((source) => (source === 'user' ? translate('人工') : source === 'project' ? translate('项目') : source))
                .join('、')}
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

      {/* Next runnable tasks (next: 依赖全完成、当前可执行) */}
      {wf.next.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-muted-foreground mb-1.5">
            {translate('下一步（')}{wf.next.length}）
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
          <p className="text-xs font-semibold text-muted-foreground mb-1.5">{translate('任务分布')}</p>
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
            {translate('任务详情（')}{wf.tasks_detail.length}）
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
          {translate('节点（')}{wf.nodes.length}）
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
