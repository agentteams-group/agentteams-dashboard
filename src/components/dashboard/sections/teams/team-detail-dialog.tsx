'use client';

import { Bot, Users } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { StatusDot } from '@/components/dashboard/status-dot';
import { PhaseBadge } from '@/components/dashboard/phase-badge';
import { TeamHealthPanel } from './team-health-panel';
import { TeamAttentionPanel } from './team-attention-panel';
import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';
import { getWorkersForTeam } from './team-selectors';
import { $t } from '@/lib/i18n';

const DETAIL_FIELDS: Array<[string, (_t: TeamResponse) => string]> = [
  [$t('components.dashboard.sections.teams.team-detail-dialog.DETAIL_FIELDS.1'), (t) => t.name],
  [$t('components.dashboard.sections.teams.team-detail-dialog.DETAIL_FIELDS.2'), (t) => t.teamName || '-'],
  [$t('components.dashboard.sections.teams.team-detail-dialog.DETAIL_FIELDS.3'), (t) => t.description || '-'],
  ['Leader', (t) => t.leaderName || '-'],
  [$t('components.dashboard.sections.teams.team-detail-dialog.DETAIL_FIELDS.4'), (t) => (t.leaderReady ? $t('components.dashboard.sections.teams.team-detail-dialog.DETAIL_FIELDS.5') : $t('components.dashboard.sections.teams.team-detail-dialog.DETAIL_FIELDS.6'))],
  ['Workers', (t) => `${t.readyWorkers}/${t.totalWorkers}`],
  [$t('components.dashboard.sections.teams.team-detail-dialog.DETAIL_FIELDS.7'), (t) => (t.humanMembers || []).map((member) => typeof member === 'string' ? member : member.name).join(', ') || '-'],
  [$t('components.dashboard.sections.teams.team-detail-dialog.DETAIL_FIELDS.8'), (t) => (t.workerNames || []).join(', ') || '-'],
  [$t('components.dashboard.sections.teams.team-detail-dialog.DETAIL_FIELDS.9'), (t) => t.teamRoomID || '-'],
  [$t('components.dashboard.sections.teams.team-detail-dialog.DETAIL_FIELDS.10'), (t) => t.workerIdleTimeout || '-'],
  [$t('components.dashboard.sections.teams.team-detail-dialog.DETAIL_FIELDS.11'), (t) => t.message || '-'],
];

function TeamWorkersList({
  teamName,
  workers,
}: {
  teamName: string;
  workers: WorkerResponse[];
}) {
  const teamWorkers = getWorkersForTeam(workers, teamName);
  if (teamWorkers.length === 0) {
    return (
      <div className="pt-3 border-t border-border">
        <p className="text-muted-foreground text-xs">{$t('components.dashboard.sections.teams.team-detail-dialog.TeamWorkersList.1')}</p>
      </div>
    );
  }
  return (
    <div className="pt-3 border-t border-border">
      <p className="text-muted-foreground mb-2">{$t('components.dashboard.sections.teams.team-detail-dialog.TeamWorkersList.2')}</p>
      <div className="space-y-2">
        {teamWorkers.map((w) => (
          <div key={w.name} className="flex items-center gap-2 p-2 rounded-lg bg-background/50">
            <StatusDot phase={w.phase} />
            <Bot className="w-4 h-4 text-emerald-500" aria-hidden="true" />
            <span className="text-xs font-medium">{w.name}</span>
            <PhaseBadge kind="worker" phase={w.phase} className="text-xs ml-auto" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function TeamDetailDialog({
  team,
  workers,
  onOpenChange,
}: {
  team: TeamResponse | null;
  workers: WorkerResponse[];
  onOpenChange: (_open: boolean) => void;
}) {
  return (
    <Dialog open={!!team} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-w-[95vw] max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.teams.team-detail-dialog.TeamDetailDialog.1')}{team?.name}</DialogTitle>
        </DialogHeader>
        {team && (
          <div className="space-y-3 py-4 text-sm">
            <div className="flex items-center gap-2 mb-3">
              <StatusDot phase={team.phase} />
              <Users className="w-5 h-5 text-emerald-500" aria-hidden="true" />
              <PhaseBadge kind="team" phase={team.phase} />
            </div>
            <TeamHealthPanel team={team} allWorkers={workers} />
            {DETAIL_FIELDS.map(([label, read]) => (
              <div
                key={label}
                className="flex justify-between py-1 border-b border-border/50"
              >
                <span className="text-muted-foreground">{label}</span>
                <span className="font-mono text-xs max-w-[60%] text-right break-all">
                  {read(team)}
                </span>
              </div>
            ))}
            {team.leaderHeartbeat && (
              <div className="pt-2">
                <p className="text-muted-foreground mb-1">{$t('components.dashboard.sections.teams.team-detail-dialog.TeamDetailDialog.2')}</p>
                <p className="text-xs font-mono">
                  {$t('components.dashboard.sections.teams.team-detail-dialog.TeamDetailDialog.5', team.leaderHeartbeat.enabled ? $t('components.dashboard.sections.teams.team-detail-dialog.TeamDetailDialog.3') : $t('components.dashboard.sections.teams.team-detail-dialog.TeamDetailDialog.4'), team.leaderHeartbeat.every)}
                </p>
              </div>
            )}
            <TeamWorkersList teamName={team.name} workers={workers} />
            <TeamAttentionPanel teamName={team.name} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
