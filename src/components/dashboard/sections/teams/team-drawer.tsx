'use client';

// Right-side team detail drawer (Sheet, 560px / full width on narrow screens): thin chrome wrapper:
// Sheet header (name / phase / readiness overview) + TeamSettingsPanel (single implementation,
// the inline details on the "团队与Agent" page reuse the same panel, F7 single data source).
// Entries: team table row click, card "details" or team name.

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { PhaseBadge } from '@/components/dashboard/phase-badge';
import { StatusDot } from '@/components/dashboard/status-dot';
import { Users } from 'lucide-react';
import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';
import { TeamSettingsPanel } from './team-settings-panel';
import { $t } from '@/lib/i18n';

export type TeamDrawerProps = {
  team: TeamResponse | null;
  /** All teams (reference set for deciding unassigned Workers). */
  allTeams?: TeamResponse[];
  workers: WorkerResponse[];
  modelOptions: ModelSelectionOption[];
  sessionIssue?: string | null;
  userLevel: number;
  onOpenChange: (_open: boolean) => void;
  onChanged?: () => void;
  onDeleted?: () => void;
};

/** The whole subtree is not mounted when closed: queries/dialogs in the panel do not run idle on the list page. */
export function TeamDrawer(props: TeamDrawerProps) {
  const { team, allTeams, workers, modelOptions, sessionIssue, userLevel, onOpenChange, onChanged, onDeleted } = props;
  if (!team) return null;
  return (
    <Sheet open onOpenChange={onOpenChange}>
      <SheetContent
        data-testid="team-drawer"
        className="w-full gap-0 overflow-x-hidden p-0 sm:w-[560px] sm:max-w-[560px]"
      >
        <SheetHeader>
          <SheetTitle className="flex min-w-0 items-center gap-2">
            <Users className="size-4 shrink-0 text-status-done" aria-hidden="true" />
            <span className="truncate">{team.name}</span>
            <PhaseBadge kind="team" phase={team.phase} className="shrink-0" />
          </SheetTitle>
          <SheetDescription className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <StatusDot phase={team.phase} />
            <span className="truncate">{team.teamName || $t('components.dashboard.sections.teams.team-drawer.TeamDrawer.1')}</span>
            <span aria-hidden="true">·</span>
            <span>
              {$t('components.dashboard.sections.teams.team-drawer.TeamDrawer.2', team.readyWorkers, team.totalWorkers)}
            </span>
            {team.leaderName && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">{$t('components.dashboard.sections.teams.team-drawer.TeamDrawer.3')} {team.leaderName}</span>
              </>
            )}
          </SheetDescription>
        </SheetHeader>
        <TeamSettingsPanel
          key={team.name}
          team={team}
          allTeams={allTeams}
          workers={workers}
          modelOptions={modelOptions}
          sessionIssue={sessionIssue}
          userLevel={userLevel}
          onChanged={onChanged}
          onDeleted={() => {
            onOpenChange(false);
            onDeleted?.();
          }}
        />
      </SheetContent>
    </Sheet>
  );
}
