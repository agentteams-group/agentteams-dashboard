'use client';

// Shared block for team "runtime status and room info" (single data source): used by the TeamSettingsPanel basic info tab's
// "runtime status and room info" section and the right-column Inspector (below the entity header when a team is selected);
// runtime status, room and health use the same data basis.
//
// Phase (StatusDot + PhaseBadge) / Leader (mono) / Workers (ready/total) /
// team room (mono + copy teamRoomID) /
// health (health label + readiness X% · member health N, basis computeTeamAnalytics).
//
// The copy button reuses CopyButton: ≥44px hit area at touch breakpoints is guaranteed by the touch frame convention
// in ui/button.tsx (min-h-11 min-w-11 → sm:min-h-0 sm:min-w-0).

import { useMemo } from 'react';
import { Badge } from '@/components/ui/badge';
import { CopyButton } from '@/components/dashboard/copy-button';
import { PhaseBadge } from '@/components/dashboard/phase-badge';
import { StatusDot } from '@/components/dashboard/status-dot';
import { computeTeamAnalytics } from '@/lib/team-analytics';
import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';
import { $t } from '@/lib/i18n';

function SummaryRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 items-baseline gap-2">
      <span className="w-24 shrink-0 text-xs text-muted-foreground">{label}</span>
      <span className="min-w-0 flex-1 text-xs">{children}</span>
    </div>
  );
}

export interface TeamStatusSummaryProps {
  team: TeamResponse;
  /** Full Worker list: member health basis (pass [] when no data; readiness still computed from team fields). */
  workers: WorkerResponse[];
}

export function TeamStatusSummary({ team, workers }: TeamStatusSummaryProps) {
  const analytics = useMemo(() => computeTeamAnalytics(team, workers), [team, workers]);
  return (
    <div className="space-y-1 rounded-md bg-muted/20 p-2">
      <SummaryRow label={$t('components.dashboard.sections.teams.team-status-summary.TeamStatusSummary.1')}>
        <span className="flex items-center gap-1.5">
          <StatusDot phase={team.phase} />
          <PhaseBadge kind="team" phase={team.phase} />
        </span>
      </SummaryRow>
      <SummaryRow label={$t('components.dashboard.sections.teams.team-status-summary.TeamStatusSummary.7')}>
        <span className="font-mono">{team.leaderName || '-'}</span>
      </SummaryRow>
      <SummaryRow label={$t('components.dashboard.sections.teams.team-status-summary.TeamStatusSummary.8')}>
        <span>
          {$t('components.dashboard.sections.teams.team-status-summary.TeamStatusSummary.2', team.readyWorkers, team.totalWorkers)}
        </span>
      </SummaryRow>
      <SummaryRow label={$t('components.dashboard.sections.teams.team-status-summary.TeamStatusSummary.3')}>
        {team.teamRoomID ? (
          <span className="flex min-w-0 items-center gap-1">
            <span className="truncate font-mono">{team.teamRoomID}</span>
            <CopyButton text={team.teamRoomID} label={$t('components.dashboard.sections.teams.team-status-summary.TeamStatusSummary.4')} className="shrink-0" />
          </span>
        ) : (
          '-'
        )}
      </SummaryRow>

      <SummaryRow label={$t('components.dashboard.sections.teams.team-status-summary.TeamStatusSummary.5')}>
        <span className="flex flex-wrap items-center gap-1.5">
          <Badge
            variant={analytics.trend === 'critical' ? 'destructive' : analytics.trend === 'healthy' ? 'secondary' : 'outline'}
            className="text-xs"
          >
            {analytics.label}
          </Badge>
          <span className="text-muted-foreground">
            {$t('components.dashboard.sections.teams.team-status-summary.TeamStatusSummary.6', analytics.readinessPct, analytics.healthScore)}
          </span>
        </span>
      </SummaryRow>
    </div>
  );
}
