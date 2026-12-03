'use client';

import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';
import { TeamSettingsPanel } from '../teams/team-settings-panel';
import { DetailDialogShell } from './detail-dialog-shell';
import { $t } from '@/lib/i18n';

/**
 * Section mapping (dialog title `<entity name> · <section name>`, button text = section name):
 * the Inspector's 6 fine-grained panel ids → real TeamSettingsPanel tab + section title
 * (team-skills → agents; llm / danger → basic); unmatched initialTab falls back to basic.
 */
const TEAM_PANELS: Record<string, { tab: string; title: string }> = {
  basic: { tab: 'basic', get title() { return $t('components.dashboard.sections.team-agents.team-section-dialog.TEAM_PANELS.1'); } },
  users: { tab: 'users', get title() { return $t('components.dashboard.sections.team-agents.team-section-dialog.TEAM_PANELS.2'); } },
  'team-skills': { tab: 'agents', get title() { return $t('components.dashboard.sections.team-agents.team-section-dialog.TEAM_PANELS.3'); } },
  llm: { tab: 'basic', get title() { return $t('components.dashboard.sections.team-agents.team-section-dialog.TEAM_PANELS.4'); } },
  agents: { tab: 'agents', get title() { return $t('components.dashboard.sections.team-agents.team-section-dialog.TEAM_PANELS.5'); } },
  danger: { tab: 'basic', get title() { return $t('components.dashboard.sections.team-agents.team-section-dialog.TEAM_PANELS.6'); } },
};

/**
 * Large team section dialog (editable section shown directly; distinct from the read-only details of teams/team-detail-dialog)
 *
 * Large team detail dialog (R1 direct section): embeds
 * TeamSettingsPanel with chrome={chrome}: the dialog title carries entity identity (`<entity name> · <section name>`),
 * the body renders only the section matched by initialTab; with missing/invalid initialTab the panel falls back to
 * 'full' (title bar + horizontal tab list, same behavior as the old version). The panel has its own scroll chain
 * (internal min-h-0 flex-1 overflow-y-auto); body uses fixed flex height + overflow-hidden.
 */
export function TeamSectionDialog({
  open,
  onOpenChange,
  team,
  allTeams,
  workers,
  modelOptions,
  sessionIssue,
  userLevel,
  onChanged,
  onDeleted,
  initialTab,
  chrome = 'section',
}: {
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  team: TeamResponse | null;
  allTeams?: TeamResponse[];
  workers: WorkerResponse[];
  modelOptions: ModelSelectionOption[];
  sessionIssue?: string | null;
  userLevel: number;
  onChanged?: () => void;
  /** After deleting the team inside the panel: close the dialog and clear selection. */
  onDeleted?: () => void;
  /** Initial section (Inspector's 6 panel ids; basic/users/agents same values, compatible); A3 Inspector direct section. */
  initialTab?: string;
  chrome?: 'full' | 'section';
}) {
  if (!team) return null;
  const panel = TEAM_PANELS[initialTab ?? 'basic'] ?? TEAM_PANELS.basic;
  return (
    <DetailDialogShell
      open={open}
      onOpenChange={onOpenChange}
      title={`${team.name} · ${panel.title}`}
      description={$t('components.dashboard.sections.team-agents.team-section-dialog.TeamSectionDialog.1')}
      bodyClassName="flex flex-col overflow-hidden"
    >
      {/* Remount keyed by team.name: switching teams rebuilds drafts, same-team drafts are not lost (panel contract). */}
      <TeamSettingsPanel
        key={team.name}
        team={team}
        allTeams={allTeams}
        workers={workers}
        modelOptions={modelOptions}
        sessionIssue={sessionIssue}
        userLevel={userLevel}
        onChanged={onChanged}
        onDeleted={onDeleted}
        chrome={chrome}
        initialTab={panel.tab}
      />
    </DetailDialogShell>
  );
}
