'use client';

// Right-column Inspector (A3): "quick actions + section entries" for the currently selected entity.
//
// - Header: entity name + role badge (leader/reviewer/member / Manager / Team) +
//   status / runtime / model chips (reuses PhaseBadge / RuntimeBadge);
// - Action bar: same mutations and permission gates as the detail panel —
//   Worker = sleep/wake, restart, direct chat, delete (L1 only);
//   Manager = sleep/wake (L1), restart (L1), direct chat (follows the ManagerDetailPanel action set);
//   Team = delete team (L1 only; full configuration stays in the large detail dialog);
// - Section button list (row height ≥44px, arrow on right): click opens the large detail dialog at that section
//   (onOpenSection(tab id); section written to URL ?panel=, see team-agents-section A4).
// - Below the section buttons: persistent read-only detail —
//   worker = WorkerDetailSummary (same implementation as the read-only detail dialog; no copying);
//   team = header TeamStatusSummary (existing read-only summary);
//   manager = no existing read-only component, don't build another panel (task spec branch ②).
//
// Only fires mutations / navigation; hosts no editable panel body — editing remains the single implementation in the large dialog.

import { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Bot,
  ChevronRight,
  Crown,
  MessageCircle,
  Moon,
  RefreshCw,
  Sun,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
import { PhaseBadge, RuntimeBadge } from '@/components/dashboard/phase-badge';
import {
  useDeleteTeam,
  useDeleteWorker,
  useSleepWorker,
  useUpdateManager,
  useWakeWorker,
} from '@/hooks/use-agentteams-mutations';
import {
  agentteamsApi,
  type ManagerResponse,
  type TeamResponse,
  type WorkerResponse,
} from '@/lib/agentteams-api';
import { formatErrorMessage } from '@/lib/api-error';
import { hashForSection, roomHash } from '@/lib/nav-hash';
import { toast } from 'sonner';
import type { ManagerDmTarget } from '../managers/manager-drawer-logic';
import { dmTargetFor, isManagerAsleep } from '../managers/manager-drawer-logic';
import { TeamStatusSummary } from '../teams/team-status-summary';
import { WorkerDetailSummary } from '../workers/worker-detail-summary';
import { ROLE_LABELS, memberRole } from './team-agents-logic';
import { $t } from '@/lib/i18n';

interface SectionEntry {
  /** Section panel id (for direct dialog access, written to URL ?panel=; for teams the dialog translates it to the real tab). */
  id: string;
  title: string;
}

/** Agent sections = WorkerDetailPanel tabs (same ids, directly reachable by the dialog). */
const WORKER_SECTIONS: SectionEntry[] = [
  { id: 'basic', get title() { return $t('components.dashboard.sections.team-agents.entity-inspector.WORKER_SECTIONS.1'); } },
  { id: 'mcp', title: 'MCP' },
  { id: 'skills', get title() { return $t('components.dashboard.sections.team-agents.entity-inspector.WORKER_SECTIONS.2'); } },
  { id: 'runtime', get title() { return $t('components.dashboard.sections.team-agents.entity-inspector.WORKER_SECTIONS.3'); } },
  { id: 'workspace-files', get title() { return $t('components.dashboard.sections.team-agents.entity-inspector.WORKER_SECTIONS.4'); } },
  { id: 'chats', get title() { return $t('components.dashboard.sections.team-agents.entity-inspector.WORKER_SECTIONS.5'); } },
];

/**
 * Team sections (6 fine-grained panel ids; button text = section name in the dialog title):
 * team-detail-dialog translates panel id into the real TeamSettingsPanel tab + section title
 * (team-skills → agents; llm / danger → basic; users → users).
 */
const TEAM_SECTIONS: SectionEntry[] = [
  { id: 'basic', get title() { return $t('components.dashboard.sections.team-agents.entity-inspector.TEAM_SECTIONS.1'); } },
  { id: 'users', get title() { return $t('components.dashboard.sections.team-agents.entity-inspector.TEAM_SECTIONS.2'); } },
  { id: 'team-skills', get title() { return $t('components.dashboard.sections.team-agents.entity-inspector.TEAM_SECTIONS.3'); } },
  { id: 'llm', get title() { return $t('components.dashboard.sections.team-agents.entity-inspector.TEAM_SECTIONS.4'); } },
  { id: 'agents', get title() { return $t('components.dashboard.sections.team-agents.entity-inspector.TEAM_SECTIONS.5'); } },
  { id: 'danger', get title() { return $t('components.dashboard.sections.team-agents.entity-inspector.TEAM_SECTIONS.6'); } },
];

/** Manager sections = the eight existing ManagerDetailPanel tabs. */
const MANAGER_SECTIONS: SectionEntry[] = [
  { id: 'basic', get title() { return $t('components.dashboard.sections.team-agents.entity-inspector.MANAGER_SECTIONS.1'); } },
  { id: 'model', get title() { return $t('components.dashboard.sections.team-agents.entity-inspector.MANAGER_SECTIONS.2'); } },
  { id: 'prompts', get title() { return $t('components.dashboard.sections.team-agents.entity-inspector.MANAGER_SECTIONS.3'); } },
  { id: 'skills', get title() { return $t('components.dashboard.sections.team-agents.entity-inspector.MANAGER_SECTIONS.4'); } },
  { id: 'mcp', title: 'MCP' },
  { id: 'env', get title() { return $t('components.dashboard.sections.team-agents.entity-inspector.MANAGER_SECTIONS.5'); } },
  { id: 'config', get title() { return $t('components.dashboard.sections.team-agents.entity-inspector.MANAGER_SECTIONS.6'); } },
  { id: 'logs', get title() { return $t('components.dashboard.sections.team-agents.entity-inspector.MANAGER_SECTIONS.7'); } },
];

export type EntityInspectorEntity =
  | { kind: 'worker'; worker: WorkerResponse; homeTeam: TeamResponse | null }
  | { kind: 'team'; team: TeamResponse }
  | { kind: 'manager'; manager: ManagerResponse };

export interface EntityInspectorProps {
  /** Currently selected resolved entity; null = placeholder note (nothing selected). */
  entity: EntityInspectorEntity | null;
  /** Full Worker list: member health basis for the team status block (computeTeamAnalytics). */
  workers: WorkerResponse[];
  /** Dashboard session level: 3 = admin (plugin-side L1). */
  userLevel: number;
  /** Open the large detail dialog at a section (section writes the panel id to URL ?panel=). */
  onOpenSection: (_panel: string) => void;
  /** Refresh list / topology data after a successful action. */
  onChanged?: () => void;
  /** After successful delete (section clears selection / closes overlay / closes dialog). */
  onDeleted?: () => void;
  /** dual overlay mode: header shows a close button (Esc also closes, see section). */
  onClose?: () => void;
}

function roleBadgeClass(label: string): string {
  if (label === $t('components.dashboard.sections.team-agents.entity-inspector.roleBadgeClass.1')) return 'border-primary/40 bg-primary/10 text-primary';
  if (label === $t('components.dashboard.sections.team-agents.entity-inspector.roleBadgeClass.2')) return 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400';
  if (label === 'Manager' || label === 'Team') return 'border-border bg-muted/40 text-muted-foreground';
  return 'border-border bg-muted/40 text-muted-foreground';
}

export function EntityInspector({
  entity,
  workers,
  userLevel,
  onOpenSection,
  onChanged,
  onDeleted,
  onClose,
}: EntityInspectorProps) {
  const sleepWorker = useSleepWorker();
  const wakeWorker = useWakeWorker();
  const deleteWorker = useDeleteWorker();
  const deleteTeam = useDeleteTeam();
  const updateManager = useUpdateManager();
  const [restarting, setRestarting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'worker' | 'team'; name: string } | null>(null);
  const reduceMotion = useReducedMotion();

  if (!entity) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 p-4 text-center">
        <p className="text-sm font-semibold">{$t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.1')}</p>
        <p className="text-xs text-muted-foreground">
          {$t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.2')}
          <br />
          {$t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.3')}
        </p>
      </div>
    );
  }

  const sections =
    entity.kind === 'worker' ? WORKER_SECTIONS : entity.kind === 'team' ? TEAM_SECTIONS : MANAGER_SECTIONS;
  const name =
    entity.kind === 'worker' ? entity.worker.name : entity.kind === 'team' ? entity.team.name : entity.manager.name;
  const entityKey = `${entity.kind}:${name}`;
  const roleLabel =
    entity.kind === 'worker'
      ? ROLE_LABELS[memberRole(entity.worker, entity.homeTeam?.leaderName)]
      : entity.kind === 'team'
        ? 'Team'
        : 'Manager';
  const isManager = entity.kind === 'manager';
  const isTeam = entity.kind === 'team';
  const canWrite = userLevel >= 3;

  const openDm = (dm: ManagerDmTarget | null) => {
    if (!dm) return;
    window.location.hash = dm.roomId ? roomHash(dm.roomId) : hashForSection('chat');
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    const { kind, name: targetName } = deleteTarget;
    const options = {
      onSuccess: () => {
        setDeleteTarget(null);
        onDeleted?.();
        onChanged?.();
      },
    };
    if (kind === 'worker') deleteWorker.mutate(targetName, options);
    else deleteTeam.mutate(targetName, options);
  };

  return (
    <motion.div
      key={entityKey}
      initial={reduceMotion ? false : { opacity: 0, y: 2 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduceMotion ? 0 : 0.18 }}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      {/* Header: name + role badge + chips + action bar (sticky; body scrolls independently). */}
      <div className="shrink-0 border-b px-3 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <Avatar className="size-8 shrink-0">
            <AvatarFallback
              className={
                isManager
                  ? 'rounded-md bg-[var(--action-primary)] text-[var(--action-primary-foreground)]'
                  : 'text-xs'
              }
            >
              {isManager ? (
                <Crown className="size-3.5" aria-hidden="true" />
              ) : isTeam ? (
                <Users className="size-3.5" aria-hidden="true" />
              ) : (
                <Bot className="size-3.5" aria-hidden="true" />
              )}
            </AvatarFallback>
          </Avatar>
          <h3 className="min-w-0 truncate text-sm font-semibold">{name}</h3>
          <Badge variant="outline" className={`shrink-0 text-xs ${roleBadgeClass(roleLabel)}`}>
            {roleLabel}
          </Badge>
          {onClose && (
            <button
              type="button"
              aria-label={$t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.4')}
              onClick={onClose}
              className="ml-auto flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
          {entity.kind === 'worker' && (
            <>
              <PhaseBadge kind="worker" phase={entity.worker.phase} />
              <RuntimeBadge runtime={entity.worker.runtime || ''} />
              {entity.worker.model && (
                <span className="max-w-40 truncate font-mono text-muted-foreground" title={entity.worker.model}>
                  {entity.worker.model}
                </span>
              )}
            </>
          )}
          {isTeam && <PhaseBadge kind="team" phase={entity.team.phase} />}
          {isManager && (
            <>
              <PhaseBadge kind="manager" phase={entity.manager.phase} />
              <RuntimeBadge runtime={entity.manager.runtime || ''} />
              {entity.manager.model && (
                <span className="max-w-40 truncate font-mono text-muted-foreground" title={entity.manager.model}>
                  {entity.manager.model}
                </span>
              )}
            </>
          )}
        </div>
        {/* Team status block (when a team is selected): same fields and basis as "runtime status and room info" in team settings. */}
        {isTeam && (
          <div className="mt-2">
            <TeamStatusSummary team={entity.team} workers={workers} />
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {entity.kind === 'worker' && (
            <>
              <Button
                size="sm"
                variant="outline"
                className="text-xs"
                disabled={sleepWorker.isPending || wakeWorker.isPending}
                onClick={() =>
                  entity.worker.phase === 'Sleeping' || entity.worker.phase === 'Stopped'
                    ? wakeWorker.mutate(entity.worker.name)
                    : sleepWorker.mutate(entity.worker.name)
                }
              >
                {entity.worker.phase === 'Sleeping' || entity.worker.phase === 'Stopped' ? (
                  <Sun className="mr-1 size-3.5" aria-hidden="true" />
                ) : (
                  <Moon className="mr-1 size-3.5" aria-hidden="true" />
                )}
                {entity.worker.phase === 'Sleeping' || entity.worker.phase === 'Stopped' ? $t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.5') : $t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.6')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="text-xs"
                disabled={restarting}
                onClick={async () => {
                  setRestarting(true);
                  try {
                    await agentteamsApi.restartWorker(entity.worker.name);
                    toast.success($t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.7', entity.worker.name));
                    onChanged?.();
                  } catch (err) {
                    toast.error(formatErrorMessage(err));
                  } finally {
                    setRestarting(false);
                  }
                }}
              >
                <RefreshCw className={`mr-1 size-3.5 ${restarting ? 'animate-spin' : ''}`} aria-hidden="true" />
                {$t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.8')}
              </Button>
              {dmTargetFor(entity.worker) ? (
                <Button size="sm" variant="outline" className="text-xs" onClick={() => openDm(dmTargetFor(entity.worker))}>
                  <MessageCircle className="mr-1 size-3.5" aria-hidden="true" />
                  {$t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.9')}
                </Button>
              ) : null}
              {canWrite && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-xs text-destructive hover:text-destructive"
                  onClick={() => setDeleteTarget({ kind: 'worker', name: entity.worker.name })}
                >
                  <Trash2 className="mr-1 size-3.5" aria-hidden="true" />
                  {$t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.10')}
                </Button>
              )}
            </>
          )}
          {isTeam &&
            (canWrite ? (
              <Button
                size="sm"
                variant="ghost"
                className="text-xs text-destructive hover:text-destructive"
                onClick={() => setDeleteTarget({ kind: 'team', name: entity.team.name })}
              >
                <Trash2 className="mr-1 size-3.5" aria-hidden="true" />
                {$t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.11')}
              </Button>
            ) : (
              <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.12')}</p>
            ))}
          {isManager && (
            <>
              {canWrite && (
                <Button
                  size="sm"
                  variant="outline"
                  className="text-xs"
                  disabled={updateManager.isPending}
                  onClick={() =>
                    updateManager.mutate({
                      name: entity.manager.name,
                      data: { state: isManagerAsleep(entity.manager.state) ? 'Running' : 'Sleeping' },
                    })
                  }
                >
                  {isManagerAsleep(entity.manager.state) ? (
                    <Sun className="mr-1 size-3.5" aria-hidden="true" />
                  ) : (
                    <Moon className="mr-1 size-3.5" aria-hidden="true" />
                  )}
                  {isManagerAsleep(entity.manager.state) ? $t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.13') : $t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.14')}
                </Button>
              )}
              {canWrite && (
                <Button
                  size="sm"
                  variant="outline"
                  className="text-xs"
                  disabled={updateManager.isPending}
                  onClick={async () => {
                    try {
                      await agentteamsApi.restartManager(entity.manager.name);
                      toast.success($t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.15'));
                      onChanged?.();
                    } catch (err) {
                      toast.error(formatErrorMessage(err));
                    }
                  }}
                >
                  <RefreshCw className="mr-1 size-3.5" aria-hidden="true" />
                  {$t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.16')}
                </Button>
              )}
              {dmTargetFor(entity.manager) ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="text-xs"
                  onClick={() => openDm(dmTargetFor(entity.manager))}
                >
                  <MessageCircle className="mr-1 size-3.5" aria-hidden="true" />
                  {$t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.17')}
                </Button>
              ) : null}
            </>
          )}
        </div>
      </div>

      {/* Section list + persistent read-only detail (scrolls independently; read-only, editable surface is in section dialogs). */}
      <div className="min-h-0 flex-1 overflow-y-auto p-2 custom-scrollbar">
        <p className="px-1.5 pb-1 pt-0.5 text-xs font-semibold text-muted-foreground">{$t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.18')}</p>
        <ul className="space-y-0.5" aria-label={$t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.19')}>
          {sections.map((entry, index) => (
            <li key={`${entry.id}-${index}`} className="min-w-0">
              <button
                type="button"
                onClick={() => onOpenSection(entry.id)}
                className="flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span className="min-w-0 flex-1 truncate">{entry.title}</span>
                <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        {/* worker persistent read-only detail (same implementation as the WorkerDetailDialog body);
            team's read-only summary is in the header (TeamStatusSummary); manager has no existing read-only component. */}
        {entity.kind === 'worker' && (
          <div className="mt-2 border-t pt-2">
            <p className="px-1.5 pb-1 text-xs font-semibold text-muted-foreground">{$t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.20')}</p>
            <WorkerDetailSummary worker={entity.worker} />
          </div>
        )}
      </div>

      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleteTarget?.kind === 'worker'
                ? $t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.21', deleteTarget.name)
                : $t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.22', deleteTarget?.name ?? '')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget?.kind === 'worker'
                ? $t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.23')
                : $t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.24')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{$t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.25')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {$t('components.dashboard.sections.team-agents.entity-inspector.EntityInspector.26')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </motion.div>
  );
}
