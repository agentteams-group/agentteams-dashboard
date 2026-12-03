'use client';

import { Bot, Crown, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { StatusDot } from '@/components/dashboard/status-dot';
import { PhaseBadge } from '@/components/dashboard/phase-badge';
import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';
import { getWorkersForTeam } from './team-selectors';
import { $t } from '@/lib/i18n';

/**
 * Static diagram in the old "view topology" popup (compatible with the #console/resources resource container).
 *
 * Leader semantics fix: `TeamResponse.leaderName` is a Worker name, resolved only in the Worker
 * list; `team.admin` is the Manager. The new "Teams & Agents" page doesn't use this component; it uses
 * `sections/team-agents/interactive-team-topology`。
 */
export function TeamTopologyDiagram({
  team,
  workers,
}: {
  team: TeamResponse;
  workers: WorkerResponse[];
}) {
  const teamWorkers = getWorkersForTeam(workers, team.name);
  const leader = workers.find((worker) => worker.name === team.leaderName) ?? null;

  return (
    <div className="flex flex-col items-center gap-0 py-4">
      <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl border-2 border-purple-500/40 bg-purple-500/10 shadow-sm">
        <StatusDot phase={leader?.phase ?? team.phase} />
        <Crown className="w-4 h-4 text-purple-500" aria-hidden="true" />
        <span className="text-sm font-medium">{team.leaderName || $t('components.dashboard.sections.teams.team-topology.TeamTopologyDiagram.1')}</span>
        <Badge variant="outline" className="text-xs border-purple-500/30 text-purple-600 dark:text-purple-400">
          {$t('components.dashboard.sections.teams.team-topology.TeamTopologyDiagram.3')}
        </Badge>
      </div>
      <div className="w-0.5 h-6 bg-purple-500/30" />
      <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl border-2 border-emerald-500/40 bg-emerald-500/10 shadow-sm">
        <StatusDot phase={team.phase} />
        <Users className="w-4 h-4 text-emerald-500" aria-hidden="true" />
        <span className="text-sm font-medium">{team.name}</span>
        <PhaseBadge kind="team" phase={team.phase} />
        {team.admin?.name && (
          <Badge variant="outline" className="text-xs">
            {$t('components.dashboard.sections.teams.team-topology.TeamTopologyDiagram.4')} {team.admin.name}
          </Badge>
        )}
      </div>
      {teamWorkers.length > 0 && (
        <>
          <div className="w-0.5 h-6 bg-emerald-500/30" />
          <div className="relative flex items-start justify-center gap-3 flex-wrap">
            {teamWorkers.length > 1 && (
              <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] h-0.5 bg-emerald-500/20 max-w-[400px]" />
            )}
            {teamWorkers.map((w) => (
              <div key={w.name} className="flex flex-col items-center">
                <div className="w-0.5 h-4 bg-emerald-500/20" />
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/5">
                  <StatusDot phase={w.phase} />
                  <Bot className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                  <span className="text-xs font-medium">{w.name}</span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      {teamWorkers.length === 0 && (
        <p className="text-xs text-muted-foreground mt-2">{$t('components.dashboard.sections.teams.team-topology.TeamTopologyDiagram.2')}</p>
      )}
    </div>
  );
}
