'use client';

import { apiUrl } from '@/lib/api-base';
import { workerDisplayName } from '@/lib/worker-display-name';

// Worker detail panel (F7 single implementation): shared by WorkerDrawer and the inline detail on the "Teams & Agents"
// page. Aligned with the workbench plugin's WorkerDetailPane:
// - status narrative + heartbeat/last activity/running tasks/last run/last finish/loop budget (D2);
// - vertical config tabs; only the current section is mounted, model editing still uses a confirm dialog;
// - "Sessions" tab: WorkerChatsPanel showKindTabs: sessions/subagent sessions dual tabs;
// - lifecycle actions: wake / sleep / restart / Ensure Ready (Pending/Stopped only,
//   404 → hidden) / Tracing (Langfuse external link, L1 only) / delete (L1 only, D8 409
//   team occupancy gets friendly text) / CoPaw upgrade;
// - header "direct message" button (D1): reuses dmTargetFor; without onDm falls back to hash navigation.
// Gateway probe (inside WorkerEnvCard), edit dialogs etc. reuse existing components, not reimplemented.

import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Loader2,
  MessageCircle,
  Moon,
  RefreshCw,
  Rocket,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { AccountAvatar } from '@/components/dashboard/account-avatar';
import { AvatarEditor } from '@/components/dashboard/avatar-editor';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ResourceDetailTabs } from '@/components/dashboard/resource-detail-tabs';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { StatusDot } from '@/components/dashboard/status-dot';
import { PhaseBadge, RuntimeBadge } from '@/components/dashboard/phase-badge';
import { WorkerCheckpointsCard } from './worker-checkpoints-card';
import { WorkerCodingCliPanel } from './worker-coding-cli-panel';
import { WorkerEnvCard } from './worker-env-card';
import { WorkerHeartbeatControl } from './worker-heartbeat-control';
import { WorkerMcpPanel } from './worker-mcp-panel';
import { WorkerEditDialog, type WorkerEditForm } from './worker-edit-dialog';
import { WorkerPluginsCard } from './worker-plugins-card';
import { WorkerChatsPanel } from './worker-chats-panel';
import { WorkerSkillAssign } from './worker-skill-assign';
import { WorkerSkillUploadDialog } from './worker-skill-upload-dialog';
import { WorkerWorkspaceFilesPanel } from './worker-workspace-files-panel';
import { FilesBrowserPanel } from '../chat/views/worker-files-panel';
import { useNowTick } from '@/hooks/use-now-tick';
import {
  useDeleteWorker,
  useEnsureReadyWorker,
  useSleepWorker,
  useUpdateWorker,
  useWakeWorker,
} from '@/hooks/use-agentteams-mutations';
import { useWorkerSkills } from '@/hooks/use-agentteams-worker-skills';
import { agentteamsApi, type WorkerResponse } from '@/lib/agentteams-api';
import { buildStatusNarrative, formatAgoZh } from '@/lib/worker-activity';
import { fetchWorkerDetail, invalidateWorkerDetail } from '@/lib/worker-detail';
import { isLegacyCopaw } from '@/lib/runtime-options';
import { runtimeLabel } from '@/lib/runtime-labels';
import { getRuntimeMeta } from '@/lib/runtime-meta';
import { hashForSection, roomHash } from '@/lib/nav-hash';
import type { ModelSelectionOption } from '@/lib/model-catalog';
import { formatErrorMessage } from '@/lib/api-error';
import { dmTargetFor } from '../managers/manager-drawer-logic';
import { toast } from 'sonner';
import { $t } from '@/lib/i18n';

const ROLE_LABEL: Record<string, string> = {
  get team_leader() { return $t('components.dashboard.sections.workers.worker-detail-panel.ROLE_LABEL.1'); },
  get leader() { return $t('components.dashboard.sections.workers.worker-detail-panel.ROLE_LABEL.2'); },
  get worker() { return $t('components.dashboard.sections.workers.worker-detail-panel.ROLE_LABEL.3'); },
  get member() { return $t('components.dashboard.sections.workers.worker-detail-panel.ROLE_LABEL.4'); },
  get critic() { return $t('components.dashboard.sections.workers.worker-detail-panel.ROLE_LABEL.5'); },
};

function roleLabel(role: string | undefined): string {
  if (!role) return $t('components.dashboard.sections.workers.worker-detail-panel.roleLabel.1');
  return ROLE_LABEL[role] ?? role;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline gap-2">
      <span className="w-20 shrink-0 text-xs text-muted-foreground">{label}</span>
      <span className="min-w-0 flex-1 truncate text-xs" title={value}>{value}</span>
    </div>
  );
}

export type WorkerDetailPanelProps = {
  worker: WorkerResponse;
  modelOptions: ModelSelectionOption[];
  sessionIssue?: string | null;
  userLevel: number;
  /** When provided, the header shows a "close" button (drawer case); inline pages do not pass it. */
  onClose?: () => void;
  /** DM navigation; falls back to hash navigation when omitted (roomHash / chat home). */
  onDm?: (_mxid: string, _roomId?: string) => void;
  /** Extra class for the root node (inline pages use min-h-0 flex-1 to join the parent flex layout). */
  className?: string;
  initialTab?: string;
  chrome?: 'full' | 'section';
  onChanged?: () => void;
  onDeleted?: () => void;
};

export function WorkerDetailPanel({
  worker,
  modelOptions,
  sessionIssue,
  userLevel,
  onClose,
  onDm,
  className,
  initialTab,
  chrome = 'full',
  onChanged,
  onDeleted,
}: WorkerDetailPanelProps) {
  const workerName = worker.name;
  const [detail, setDetail] = useState<WorkerResponse | null>(worker);
  const [editForm, setEditForm] = useState<WorkerEditForm | null>(null);
  const [expandedCards, setExpandedCards] = useState<string[]>([]);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [ensureReadyUnsupported, setEnsureReadyUnsupported] = useState(false);
  const [tracingUrl, setTracingUrl] = useState<string | null>(null);
  const [loopStatus, setLoopStatus] = useState<{ state: string; modeName?: string } | null>(null);
  const now = useNowTick(30_000);

  const wakeWorker = useWakeWorker();
  const sleepWorker = useSleepWorker();
  const ensureReadyWorker = useEnsureReadyWorker();
  const updateWorker = useUpdateWorker();
  const deleteWorker = useDeleteWorker();
  const { data: existingSkills = [] } = useWorkerSkills(workerName);

  const view = detail?.name === workerName ? detail : worker;
  const displayName = workerDisplayName(view);
  const dm = dmTargetFor(view);

  const refreshDetail = useCallback(async (force = false) => {
    if (!workerName) return;
    try {
      const next = await fetchWorkerDetail(workerName, { force });
      setDetail(next);
    } catch {
      // Keep the card snapshot on read failure; do not block the drawer
    }
  }, [workerName]);

  useEffect(() => {
    // Refresh details on status or runtime changes; list polling only swapping object references does not trigger a read.
    let alive = true;
    setEnsureReadyUnsupported(false);
    setLoopStatus(null);
    fetchWorkerDetail(workerName, { force: true })
      .then((next) => {
        if (alive) setDetail(next);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [workerName, worker.phase, worker.runtime, worker.state]);

  // loop budget: look up the active loop by the 1:1 Worker room session; 404/failure → hide the whole row.
  useEffect(() => {
    if (!view?.roomID) return;
    let alive = true;
    fetch(
      `/api/agentteams/workers/${encodeURIComponent(workerName)}/loops/status?session_id=${encodeURIComponent(`matrix:${view.roomID}`)}`,
      { cache: 'no-store' },
    )
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as { state?: string; mode?: { name?: string } };
      })
      .then((data) => {
        if (alive && data?.state) setLoopStatus({ state: data.state, modeName: data.mode?.name });
      })
      .catch(() => {
        if (alive) setLoopStatus(null);
      });
    return () => {
      alive = false;
    };
  }, [workerName, view?.roomID]);

  // Tracing target: the browser access address in observability config (publicUrl > langfuseUrl).
  useEffect(() => {
    if (userLevel < 3) {
      setTracingUrl(null);
      return;
    }
    let alive = true;
    fetch(apiUrl('/api/agentteams/observability'), { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as { enabled?: boolean; publicUrl?: string; langfuseUrl?: string };
      })
      .then((config) => {
        if (!alive) return;
        const url = config?.enabled ? config.publicUrl || config.langfuseUrl || null : null;
        setTracingUrl(url ? url.replace(/\/+$/, '') : null);
      })
      .catch(() => {
        if (alive) setTracingUrl(null);
      });
    return () => {
      alive = false;
    };
  }, [userLevel]);

  const providerName = view.model
    ? modelOptions.find((option) => option.alias === view.model)?.binding?.providerName ?? ''
    : '';

  const handleRestart = useCallback(async () => {
    if (!workerName || restarting) return;
    setRestarting(true);
    try {
      await agentteamsApi.restartWorker(workerName);
      invalidateWorkerDetail(workerName);
      toast.success($t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.1', workerName));
      void refreshDetail(true);
      onChanged?.();
    } catch (err) {
      toast.error(formatErrorMessage(err));
    } finally {
      setRestarting(false);
    }
  }, [onChanged, refreshDetail, restarting, workerName]);

  const handleDelete = useCallback(() => {
    if (!workerName) return;
    deleteWorker.mutate(workerName, {
      onSuccess: () => {
        invalidateWorkerDetail(workerName);
        setDeleteOpen(false);
        onClose?.();
        onDeleted?.();
      },
    });
  }, [deleteWorker, onClose, onDeleted, workerName]);



  const openDm = useCallback(async () => {
    if (!dm) return;
    try {
      let roomId = dm.roomId;
      if ((view.role === 'team_leader' || view.role === 'leader') && view.team) {
        const team = await agentteamsApi.getTeam(view.team);
        if (team.leaderName === view.name) roomId = team.leaderDMRoomID || roomId;
      }
      if (onDm) {
        onDm(dm.mxid, roomId);
        return;
      }
      window.location.hash = roomId ? roomHash(roomId) : hashForSection('chat');
    } catch (error) {
      toast.error(formatErrorMessage(error));
    }
  }, [dm, onDm, view.name, view.role, view.team]);

  if (!view) return null;

  const sleeping = view.phase === 'Sleeping' || view.phase === 'Stopped';
  const showEnsureReady = view.phase === 'Pending' || view.phase === 'Stopped';
  const actionPending = wakeWorker.isPending || sleepWorker.isPending || ensureReadyWorker.isPending;

  const nonQwenpaw = Boolean(view.runtime) && view.runtime !== 'qwenpaw';
  const runtimeName = runtimeLabel(view.runtime);

  const resourceCards: Array<{
    id: string;
    title: string;
    desc: string;
    render: () => React.ReactNode;
  }> = [
    {
      id: 'runtime',
      title: $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.2'),
      desc: $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.3'),
      render: () => (
        <div className="space-y-3">
          <p className="text-sm">{$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.7', view.approvalMode === 'allow' ? $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.4') : view.approvalMode === 'ask' ? $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.5') : $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.6'))}</p>
          <Button size="sm" variant="outline" disabled={userLevel < 3} onClick={() => setEditForm({ model: view.model || '', runtime: view.runtime, image: view.image || '', approvalMode: view.approvalMode })}>{$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.8')}</Button>
        </div>
      ),
    },
    {
      id: 'mcp',
      title: 'MCP',
      desc: $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.9', view.mcpServers?.length ?? 0),
      render: () => (
          <WorkerMcpPanel
            key={`mcp-${view.name}`}
            worker={view}
            workerName={view.name}
            workerTeam={view.team || undefined}
            canEdit={userLevel >= 2}
            onChanged={() => {
              invalidateWorkerDetail(view.name);
              void refreshDetail(true);
              onChanged?.();
            }}
          />
        ),
    },
    {
      id: 'skills',
      title: $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.10'),
      desc: $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.11', view.skills?.length ?? 0),
      render: () => (
          <div className="space-y-2">
            {Boolean(worker.skillWarnings?.length) && <div role="alert" className="space-y-1 rounded-lg border border-amber-500/25 bg-amber-500/5 p-3 text-sm text-amber-700 dark:text-amber-400">
              <p className="font-medium">{$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.12')}</p>
              <ul className="list-disc space-y-1 pl-4">{worker.skillWarnings!.map((warning) => <li key={warning} className="break-words">{warning}</li>)}</ul>
            </div>}
            <WorkerSkillAssign
              key={`skills-${view.name}`}
              worker={view}
              onSaved={() => {
                invalidateWorkerDetail(view.name);
                void refreshDetail(true);
                onChanged?.();
              }}
            />
            <Button size="sm" variant="outline" className="h-11 text-sm sm:h-9" onClick={() => setUploadOpen(true)}>
              <Upload className="mr-1 h-4 w-4" />
              {$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.13')}
            </Button>
          </div>
        ),
    },
    {
      id: 'coding-cli',
      title: 'Coding CLI',
      desc: $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.14'),
      render: () => (
        <WorkerCodingCliPanel
          key={`coding-cli-${view.name}`}
          workerName={view.name}
          runtime={view.runtime}
          modelAliases={modelOptions.map((option) => option.alias)}
          onChanged={onChanged}
        />
      ),
    },
    {
      id: 'workspace-files',
      title: $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.15'),
      desc: $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.16'),
      render: () => (
        <div className="space-y-4">
          <WorkerWorkspaceFilesPanel key={`ws-${view.name}`} workerName={view.name} />
          <div className="h-[36rem] border-t pt-3"><FilesBrowserPanel key={`storage-${view.name}`} scope={{ worker: view.name }} /></div>
        </div>
      ),
    },
    {
      id: 'plugins',
      title: $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.17'),
      desc: $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.18'),
      render: () => <WorkerPluginsCard key={`plugins-${view.name}`} workerName={view.name} />,
    },
    {
      id: 'chats',
      title: $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.19'),
      desc: $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.20'),
      render: () => nonQwenpaw ? (
        <p className="text-sm text-muted-foreground">
          {$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.21', runtimeName)}{dm && $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.22')}
        </p>
      ) : (
        <WorkerChatsPanel key={`chats-${view.name}`} workerName={view.name} showKindTabs />
      ),
    },
  ];

  if (isLegacyCopaw(view.runtime)) {
    resourceCards.push({
      id: 'upgrade',
      title: $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.23'),
      desc: 'CoPaw → QwenPaw',
      render: () => (
        <div className="space-y-3 text-sm">
          <p className="text-muted-foreground">
            {$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.24')}
          </p>
          <Button
            variant="outline"
            className="h-11 text-sm"
            onClick={() => {
              setEditForm({ model: view.model || '', runtime: view.runtime, image: view.image || '', approvalMode: view.approvalMode });
            }}
          >
            {$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.25')}
          </Button>
        </div>
      ),
    });
  }

  resourceCards.push({
    id: 'checkpoints',
    title: $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.26'),
    desc: $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.27'),
    render: () => <WorkerCheckpointsCard key={`checkpoints-${view.name}`} workerName={view.name} />,
  });
  resourceCards.push({
    id: 'environment', title: $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.28'), desc: $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.29'),
    render: () => <WorkerEnvCard key={view.name} worker={view} onSaved={() => {
      invalidateWorkerDetail(view.name); void refreshDetail(true); onChanged?.();
    }} />,
  });
  const tabIds = ['mcp', 'skills', 'environment', 'runtime', 'workspace-files', 'chats'];
  const tabCards = tabIds.flatMap((id) => resourceCards.filter((card) => card.id === id));
  const advancedCards = resourceCards.filter((card) => !tabIds.includes(card.id));

  return (
    <div className={`flex min-w-0 flex-col ${className ?? ''}`}>
      {chrome === 'full' && <div className="sticky top-0 z-10 shrink-0 border-b bg-background px-4 py-3">
        <div className="flex items-start gap-3">
          {userLevel >= 3 ? <button type="button" className="shrink-0 rounded-full hover:ring-2 hover:ring-ring focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.30', view.name)} title={$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.31')} onClick={() => setAvatarOpen(true)}>
            <AccountAvatar kind="agent" name={view.name} className="size-9" />
          </button> : <AccountAvatar kind="agent" name={view.name} className="size-9" />}
          <div className="min-w-0 flex-1">
            <h2 className="flex flex-wrap items-center gap-2 text-base font-semibold">
              <span className="truncate" title={displayName}>{displayName}</span>
              <Badge variant="outline" className="text-xs">{roleLabel(view.role)}</Badge>
            </h2>
            <p className="truncate font-mono text-xs text-muted-foreground" title={view.name}>ID {view.name}</p>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
              <StatusDot phase={view.phase} />
              <PhaseBadge kind="worker" phase={view.phase} />
              <RuntimeBadge runtime={view.runtime} />
              <span className="truncate font-mono text-muted-foreground">{view.model || $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.32')}</span>
            </div>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded px-3 text-xs text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              aria-label={$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.33')}
            >
              {$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.34')}
            </button>
          )}
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            className="text-xs"
            disabled={actionPending}
            onClick={() => (sleeping ? wakeWorker.mutate(view.name) : sleepWorker.mutate(view.name))}
          >
            {sleeping ? <Sun className="mr-1 h-3 w-3" /> : <Moon className="mr-1 h-3 w-3" />}
            {sleeping ? $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.35') : $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.36')}
          </Button>
          <Button size="sm" variant="outline" className="text-xs" disabled={restarting} onClick={() => void handleRestart()}>
            <RefreshCw className={`mr-1 h-3 w-3 ${restarting ? 'animate-spin' : ''}`} />
            {$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.37')}
          </Button>
          {showEnsureReady && !ensureReadyUnsupported && (
            <Button
              size="sm"
              variant="outline"
              className="text-xs"
              disabled={actionPending}
              onClick={() => {
                ensureReadyWorker.mutate(view.name, {
                  onError: (err) => {
                    if ((err as { status?: number })?.status === 404) setEnsureReadyUnsupported(true);
                  },
                });
              }}
            >
              <Rocket className="mr-1 h-3 w-3" />
              {$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.70')}
            </Button>
          )}
          {tracingUrl && (
            <Button size="sm" variant="outline" className="text-xs" asChild>
              <a href={tracingUrl} target="_blank" rel="noopener noreferrer">
                <Activity className="mr-1 h-3 w-3" />
                {$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.71')}
              </a>
            </Button>
          )}
          {dm && (
            <Button size="sm" variant="outline" className="text-xs" onClick={openDm}>
              <MessageCircle className="mr-1 h-3 w-3" />
              {$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.38')}
            </Button>
          )}
          {userLevel >= 3 && (
            <Button
              size="sm"
              variant="ghost"
              className="text-xs text-destructive hover:text-destructive"
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 className="mr-1 h-3 w-3" />
              {$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.39')}
            </Button>
          )}
        </div>
      </div>}

      <ResourceDetailTabs key={workerName} label={$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.40')} initialTab={initialTab} chrome={chrome} items={[
        { id: 'basic', title: $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.41'), render: () => <div className="space-y-4">
        <section className="space-y-2 rounded-lg border p-3" aria-label={$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.42')}>
          <Row label={$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.43')} value={runtimeName} />
          <Row label={$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.44')} value={view.model || $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.45')} />
          <Row label={$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.46')} value={view.modelProvider || providerName || $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.47')} />
          <Row label={$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.48')} value={view.image || $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.49')} />
          <Button size="sm" variant="outline" disabled={userLevel < 3} onClick={() => setEditForm({ model: view.model || '', runtime: view.runtime, image: view.image || '', approvalMode: view.approvalMode })}>{$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.50')}</Button>
        </section>
        {/* Status area */}
        <section className="space-y-1.5 rounded-lg border p-2.5" aria-label={$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.51')}>
          <p className="text-xs text-foreground/80" title={buildStatusNarrative(view, now)}>
            {buildStatusNarrative(view, now)}
          </p>
          <Row label={$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.52')} value={view.agentStatus || $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.53')} />
          <Row label={$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.54')} value={view.lastActivityAt ? formatAgoZh(view.lastActivityAt, now) ?? '-' : $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.55')} />
          <Row label={$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.56')} value={view.runningTaskCount != null ? $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.57', view.runningTaskCount) : $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.58')} />
          <Row label={$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.59')} value={view.lastRunAt ? formatAgoZh(view.lastRunAt, now) ?? '-' : $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.60')} />
          <Row label={$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.61')} value={view.lastFinishAt ? formatAgoZh(view.lastFinishAt, now) ?? '-' : $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.62')} />
          {loopStatus && (
            <Row label={$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.63')} value={`${loopStatus.state}${loopStatus.modeName ? ` · ${loopStatus.modeName}` : ''}`} />
          )}
        </section>

        <WorkerHeartbeatControl
            enabled={view.autonomousChecksEnabled ?? view.llmHeartbeatEnabled}
            supported={getRuntimeMeta(view.runtime)?.supportsAutonomousHeartbeat === true}
            available={view.autonomousChecksAvailable ?? (view.runtime === 'openclaw' ? undefined : false)}
            disabled={userLevel < 3 || !view.envEditable || updateWorker.isPending}
            onCheckedChange={(enabled) => updateWorker.mutate(
              { name: workerName, data: view.autonomousChecksEnabled === undefined ? { llmHeartbeatEnabled: enabled } : { autonomousChecksEnabled: enabled } },
              {
                onSuccess: () => {
                  invalidateWorkerDetail(workerName);
                  void refreshDetail(true);
                  onChanged?.();
                },
              },
            )}
        />
        </div> },
        ...tabCards.map(card => ({ ...card, render: () => (
          <div className="space-y-4">
            <h3 className="text-sm font-medium">{card.title}</h3>
            {card.render()}
            {card.id === 'runtime' && advancedCards.map((item) => (
              <details key={item.id} className="rounded-lg border p-3" onToggle={(event) => {
                const open = event.currentTarget.open;
                setExpandedCards((previous) => open ? [...new Set([...previous, item.id])] : previous.filter((id) => id !== item.id));
              }}>
                <summary className="cursor-pointer text-sm">{item.title}</summary>
                {expandedCards.includes(item.id) && <div className="pt-3">{item.render()}</div>}
              </details>
            ))}
          </div>
        ) })),
      ]} />

      {actionPending && <p role="status" className="flex items-center gap-2 border-t px-4 py-2 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" aria-hidden="true" />{$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.64')}</p>}

      {editForm && <WorkerEditDialog
        open
        basicOnly
        workerName={view.name}
        value={editForm}
        onChange={setEditForm}
        isPending={updateWorker.isPending}
        onOpenChange={(open) => {
          if (!open) {
            setEditForm(null);
            invalidateWorkerDetail(view.name);
            void refreshDetail(true);
            onChanged?.();
          }
        }}
        modelOptions={modelOptions}
        modelProvider={view.modelProvider}
        originalModel={view.model || ''}
        sessionIssue={sessionIssue}
        onSubmit={() => {
          const data = { ...editForm };
          delete data.runtime;
          if (data.model === (view.model || '')) delete data.model;
          if (data.approvalMode === view.approvalMode) delete data.approvalMode;
          if (data.image === (view.image || '')) delete data.image;
          updateWorker.mutate({ name: view.name, data }, {
            onSuccess: () => {
              setEditForm(null);
              invalidateWorkerDetail(view.name);
              void refreshDetail(true);
              onChanged?.();
            },
          });
        }}
      />}

      <WorkerSkillUploadDialog
        open={uploadOpen}
        workerName={view.name}
        existingSkills={existingSkills}
        onOpenChange={setUploadOpen}
        onUploaded={() => {
          invalidateWorkerDetail(view.name);
          void refreshDetail(true);
          onChanged?.();
        }}
      />

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.65', view.name)}</AlertDialogTitle>
            <AlertDialogDescription>
              {$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.66')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteWorker.isPending}>{$t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.67')}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} disabled={deleteWorker.isPending}>
              {deleteWorker.isPending ? $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.68') : $t('components.dashboard.sections.workers.worker-detail-panel.WorkerDetailPanel.69')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {avatarOpen && userLevel >= 3 && <AvatarEditor key={view.name} kind="agent" name={view.name} onClose={() => setAvatarOpen(false)} />}
    </div>
  );
}
