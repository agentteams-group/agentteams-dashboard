'use client';

import { NativeSelect } from '@/components/ui/native-select';
import { useMemo, useState } from 'react';
import { ShieldAlert, PauseCircle, MessageSquare, GitBranch, ChevronDown, ChevronRight, TimerReset } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useProjects } from '@/hooks/use-projects';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { useTeams } from '@/hooks/use-agentteams-teams';
import { useManagers } from '@/hooks/use-agentteams-managers';
import { useSectionStore } from '@/lib/section-store';
import { openChatRoom } from '@/lib/open-chat-room';
import {
  selectConfirmationList,
  useHitlInboxStore,
  type HitlConfirmation,
  type PendingProjectKey,
} from '@/lib/hitl-inbox';
import { useInviteStore } from '@/lib/matrix-invite-store';
import { ApprovalSeverityBadge } from '@/components/dashboard/approval-severity-badge';
import {
  INTERVENTION_TIMEOUT_PRESETS,
  formatInterventionTimeout,
  partitionByAge,
  setInterventionTimeoutMs,
  useInterventionTimeoutMs,
} from '@/lib/intervention-timeout';
import type { ProjectSummary } from '@/lib/agentteams-projects-api';
import { $t } from '@/lib/i18n';

function formatRelativeTime(timestamp: number): string {
  const diff = Date.now() - timestamp;
  if (diff < 60000) return $t('components.dashboard.sections.hitl-inbox-card.formatRelativeTime.1', Math.max(1, Math.floor(diff / 1000)));
  if (diff < 3600000) return $t('components.dashboard.sections.hitl-inbox-card.formatRelativeTime.2', Math.floor(diff / 60000));
  if (diff < 86400000) return $t('components.dashboard.sections.hitl-inbox-card.formatRelativeTime.3', Math.floor(diff / 3600000));
  return $t('components.dashboard.sections.hitl-inbox-card.formatRelativeTime.4', Math.floor(diff / 86400000));
}

function openProject(key: PendingProjectKey) {
  useHitlInboxStore.getState().setPendingProjectKey(key);
  // The projects section was merged into the task board (项目 view); the
  // pending key is consumed there to open the selected project's workflow.
  useSectionStore.getState().setActiveSection('tasks');
}

export function HitlInboxCard() {
  const confirmationsMap = useHitlInboxStore((s) => s.confirmations);
  const confirmations = useMemo(
    () => selectConfirmationList(confirmationsMap),
    [confirmationsMap],
  );
  // C-4: with items no longer silently truncated, the list can grow long. Items past the waiting window go into the "earlier pending"
  // group, collapsed by default — not deleted or lost, visible on expand, and still counted.
  const timeoutMs = useInterventionTimeoutMs();
  const [showAged, setShowAged] = useState(false);
  const { fresh, aged } = useMemo(
    () => partitionByAge(confirmations, timeoutMs),
    [confirmations, timeoutMs],
  );
  const { data: projectList } = useProjects();
  const { data: workers } = useWorkers();
  const { data: teams } = useTeams();
  const { data: managers } = useManagers();

  const pausedProjects = useMemo(
    () => (projectList?.projects ?? []).filter((p) => p.status === 'paused'),
    [projectList],
  );

  // F-5 / requirement 3.6: the inbox card stays mounted even when confirmations
  // and paused projects are empty, as long as there are pending Matrix
  // invites — the operator still needs to act on them.
  // Subscribe to the raw invites map (stable reference) and Object.values
  // in a memo; Object.values alone returns a new array on every selector
  // run, forcing the inbox card (and the overview above it) to
  // re-render on every Matrix sync tick.
  const invitesMap = useInviteStore((s) => s.invites);
  const pendingInvites = useMemo(() => Object.values(invitesMap), [invitesMap]);

  const roomLabels = useMemo(() => {
    const labels: Record<string, string> = {};
    for (const worker of workers ?? []) {
      if (worker.roomID) labels[worker.roomID] = worker.name;
    }
    for (const team of teams ?? []) {
      if (team.teamRoomID) labels[team.teamRoomID] = team.teamName || team.name;
    }
    for (const manager of managers ?? []) {
      if (manager.roomID) labels[manager.roomID] = manager.name;
    }
    return labels;
  }, [workers, teams, managers]);

  if (confirmations.length === 0 && pausedProjects.length === 0 && pendingInvites.length === 0) return null;

  return (
    <Card className="glass-card border-amber-500/20">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-sm font-semibold flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-amber-500" />
          {$t('components.dashboard.sections.hitl-inbox-card.HitlInboxCard.1')}
          <Badge variant="outline" className="text-xs h-4 px-1.5 border-amber-500/30 text-amber-600 dark:text-amber-400">
            {confirmations.length + pausedProjects.length}
          </Badge>
          {pendingInvites.length > 0 && (
            <Badge variant="outline" className="text-xs h-4 px-1.5 border-sky-500/30 text-sky-600 dark:text-sky-400">
              {$t('components.dashboard.sections.hitl-inbox-card.HitlInboxCard.2', pendingInvites.length)}
            </Badge>
          )}
        </CardTitle>
        <TimeoutPicker timeoutMs={timeoutMs} />
        </div>
      </CardHeader>
      <CardContent className="pt-0 space-y-1.5">
        {pendingInvites.length > 0 && (
          <button
            type="button"
            // F-5 / requirement 3.6: jump to the chat section with the invite inbox
            // pre-opened. The chat-room sidebar pulls takePendingInbox() during
            // render (atomic store consumer) so the click does not need an
            // effect setState.
            onClick={() => {
              useSectionStore.getState().setActiveSection('chat');
            }}
            className="w-full text-left rounded-lg border border-sky-500/20 bg-sky-500/5 hover:bg-sky-500/10 px-3 py-2 transition-colors"
          >
            <div className="text-sm font-medium">
              {$t('components.dashboard.sections.hitl-inbox-card.HitlInboxCard.3', pendingInvites.length)}
            </div>
            <div className="mt-0.5 text-xs text-muted-foreground">
              {$t('components.dashboard.sections.hitl-inbox-card.HitlInboxCard.4')}
            </div>
          </button>
        )}
        {fresh.map((item) => (
          <ConfirmationRow
            key={item.id}
            item={item}
            roomLabel={roomLabels[item.roomId] ?? item.roomId}
          />
        ))}
        {aged.length > 0 && (
          <>
            <button
              type="button"
              onClick={() => setShowAged((v) => !v)}
              aria-expanded={showAged}
              className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
            >
              {showAged ? (
                <ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />
              )}
              {$t('components.dashboard.sections.hitl-inbox-card.HitlInboxCard.5', aged.length, formatInterventionTimeout(timeoutMs))}
            </button>
            {showAged &&
              aged.map((item) => (
                <ConfirmationRow
                  key={item.id}
                  item={item}
                  roomLabel={roomLabels[item.roomId] ?? item.roomId}
                />
              ))}
          </>
        )}
        {pausedProjects.map((project) => (
          <PausedProjectRow key={`${project.team_id ?? ''}:${project.project_id}`} project={project} />
        ))}
      </CardContent>
    </Card>
  );
}

/**
 * Waiting window tier picker (F2.2 / C-4): preset tiers only, no free input, because it is both
 * the intervention card countdown threshold and the list collapse threshold; a murky number would desync the two.
 * Stored in localStorage, synced app-wide (see `@/lib/intervention-timeout`).
 */
function TimeoutPicker({ timeoutMs }: { timeoutMs: number }) {
  return (
    <label className="flex items-center gap-1 text-xs text-muted-foreground">
      <TimerReset className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{$t('components.dashboard.sections.hitl-inbox-card.TimeoutPicker.1')}</span>
      <NativeSelect
        value={timeoutMs}
        onChange={(e) => setInterventionTimeoutMs(Number(e.target.value))}
        className="h-5 rounded-md border border-border/60 bg-background px-1 text-xs text-foreground"
      >
        {INTERVENTION_TIMEOUT_PRESETS.map((preset) => (
          <option key={preset.ms} value={preset.ms}>
            {preset.label}
          </option>
        ))}
      </NativeSelect>
    </label>
  );
}

function ConfirmationRow({ item, roomLabel }: { item: HitlConfirmation; roomLabel: string }) {
  // F2.1/F2.3: intervention items (with structured questions) and the two tool-approval states render in distinct forms;
  // clicking either goes straight to the room to handle it; inbox and in-chat card states stay in sync.
  const isIntervention = Boolean(item.question);
  return (
    <button
      type="button"
      onClick={() => openChatRoom(item.roomId)}
      className={`w-full text-left rounded-lg border px-3 py-2 transition-colors ${
        isIntervention
          ? 'border-sky-500/20 bg-sky-500/5 hover:bg-sky-500/10'
          : 'border-amber-500/20 bg-amber-500/5 hover:bg-amber-500/10'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium truncate flex items-center gap-1.5">
          {isIntervention ? $t('components.dashboard.sections.hitl-inbox-card.ConfirmationRow.1') : $t('components.dashboard.sections.hitl-inbox-card.ConfirmationRow.2')}
          {isIntervention ? item.question : item.toolName}
          {!isIntervention && <ApprovalSeverityBadge severity={item.severity} />}
        </span>
        <span className="text-xs text-muted-foreground whitespace-nowrap">{formatRelativeTime(item.timestamp)}</span>
      </div>
      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
        <MessageSquare className="w-3 h-3 shrink-0" />
        <span className="truncate">{roomLabel}</span>
        {item.triggeredBy && <span className="truncate">· {item.triggeredBy}</span>}
      </div>
    </button>
  );
}

function PausedProjectRow({ project }: { project: ProjectSummary }) {
  return (
    <button
      type="button"
      onClick={() => openProject({ id: project.project_id, team: project.team_id })}
      className="w-full text-left rounded-lg border border-violet-500/20 bg-violet-500/5 hover:bg-violet-500/10 px-3 py-2 transition-colors"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium truncate flex items-center gap-1.5">
          <PauseCircle className="w-3.5 h-3.5 text-violet-500 shrink-0" />
          {project.title}
        </span>
        <Badge variant="outline" className="text-xs h-4 px-1.5 border-violet-500/30 text-violet-600 dark:text-violet-400">
          {$t('components.dashboard.sections.hitl-inbox-card.PausedProjectRow.1')}
        </Badge>
      </div>
      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
        <GitBranch className="w-3 h-3 shrink-0" />
        <span className="truncate font-mono">{project.project_id}</span>
        {project.team_id && <span className="truncate">· {project.team_id}</span>}
      </div>
    </button>
  );
}
