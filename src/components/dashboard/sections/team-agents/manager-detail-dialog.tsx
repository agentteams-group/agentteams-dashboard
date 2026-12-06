'use client';

import type { ManagerResponse } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';
import { ManagerDetailPanel } from '../managers/manager-detail-panel';
import { DetailDialogShell } from './detail-dialog-shell';
import { $t } from '@/lib/i18n';

/**
 * Section title map (dialog title `<entity name> · <section name>`): same names and meanings as the ManagerDetailPanel /
 * Inspector section list; an unmatched initialTab falls back to "basic info".
 */
const MANAGER_SECTION_TITLES: Record<string, string> = {
  get basic() { return $t('components.dashboard.sections.team-agents.manager-detail-dialog.MANAGER_SECTION_TITLES.1'); },
  get model() { return $t('components.dashboard.sections.team-agents.manager-detail-dialog.MANAGER_SECTION_TITLES.2'); },
  get prompts() { return $t('components.dashboard.sections.team-agents.manager-detail-dialog.MANAGER_SECTION_TITLES.3'); },
  get skills() { return $t('components.dashboard.sections.team-agents.manager-detail-dialog.MANAGER_SECTION_TITLES.4'); },
  mcp: 'MCP',
  get env() { return $t('components.dashboard.sections.team-agents.manager-detail-dialog.MANAGER_SECTION_TITLES.5'); },
  get config() { return $t('components.dashboard.sections.team-agents.manager-detail-dialog.MANAGER_SECTION_TITLES.6'); },
  get logs() { return $t('components.dashboard.sections.team-agents.manager-detail-dialog.MANAGER_SECTION_TITLES.7'); },
};

/**
 * Large Manager detail dialog (R1 direct section): embeds ManagerDetailPanel with chrome={chrome}
 * — the dialog title carries entity identity (`<entity name> · <section name>`),
 * the body renders only the section matched by initialTab; when initialTab is missing/invalid the panel falls back to
 * 'full' (identity header + action bar + vertical tab list, same behavior as the old version).
 * body uses flex fixed height + overflow-hidden; section content scrolls inside the panel.
 * The edit entry (onEdit) follows the #233 basis: the workbench doesn't pass it; the Manager list page
 * (managers-section) has its own edit drawer.
 */
export function ManagerDetailDialog({
  open,
  onOpenChange,
  manager,
  modelOptions,
  sessionIssue,
  userLevel,
  onDm,
  onChanged,
  initialTab,
  chrome = 'section',
}: {
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  manager: ManagerResponse | null;
  modelOptions: ModelSelectionOption[];
  sessionIssue?: string | null;
  userLevel: number;
  onDm?: (_mxid: string, _roomId?: string) => void;
  onChanged?: () => void;
  /** Initial tab (default basic, behavior unchanged); A3 Inspector goes straight to a section. */
  initialTab?: string;
  chrome?: 'full' | 'section';
}) {
  if (!manager) return null;
  const sectionTitle = MANAGER_SECTION_TITLES[initialTab ?? 'basic'] ?? MANAGER_SECTION_TITLES.basic;
  return (
    <DetailDialogShell
      open={open}
      onOpenChange={onOpenChange}
      title={`${manager.name} · ${sectionTitle}`}
      description={$t('components.dashboard.sections.team-agents.manager-detail-dialog.ManagerDetailDialog.1')}
      bodyClassName="flex flex-col overflow-hidden"
    >
      <ManagerDetailPanel
        key={manager.name}
        manager={manager}
        modelOptions={modelOptions}
        sessionIssue={sessionIssue}
        userLevel={userLevel}
        onDm={onDm}
        className="min-h-0 flex-1"
        chrome={chrome}
        onChanged={onChanged}
        initialTab={initialTab}
      />
    </DetailDialogShell>
  );
}
