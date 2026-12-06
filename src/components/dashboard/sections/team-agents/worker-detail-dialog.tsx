'use client';

import type { WorkerResponse } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';
import { WorkerDetailPanel } from '../workers/worker-detail-panel';
import { DetailDialogShell } from './detail-dialog-shell';
import { $t } from '@/lib/i18n';

/**
 * Section title mapping (dialog title `<entity name> · <section name>`): same names and meanings as the panel's detailTabs /
 * Inspector section list; unmatched initialTab falls back to "基础配置".
 */
const WORKER_SECTION_TITLES: Record<string, string> = {
  get basic() { return $t('components.dashboard.sections.team-agents.worker-detail-dialog.WORKER_SECTION_TITLES.1'); },
  mcp: 'MCP',
  get skills() { return $t('components.dashboard.sections.team-agents.worker-detail-dialog.WORKER_SECTION_TITLES.2'); },
  get runtime() { return $t('components.dashboard.sections.team-agents.worker-detail-dialog.WORKER_SECTION_TITLES.3'); },
  get 'workspace-files'() { return $t('components.dashboard.sections.team-agents.worker-detail-dialog.WORKER_SECTION_TITLES.4'); },
  get chats() { return $t('components.dashboard.sections.team-agents.worker-detail-dialog.WORKER_SECTION_TITLES.5'); },
  get tools() { return $t('components.dashboard.sections.team-agents.worker-detail-dialog.WORKER_SECTION_TITLES.6'); },
  get channels() { return $t('components.dashboard.sections.team-agents.worker-detail-dialog.WORKER_SECTION_TITLES.7'); },
  get approval() { return $t('components.dashboard.sections.team-agents.worker-detail-dialog.WORKER_SECTION_TITLES.8'); },
  'coding-cli': 'Coding CLI',
  get plugins() { return $t('components.dashboard.sections.team-agents.worker-detail-dialog.WORKER_SECTION_TITLES.9'); },
  get upgrade() { return $t('components.dashboard.sections.team-agents.worker-detail-dialog.WORKER_SECTION_TITLES.10'); },
  get checkpoints() { return $t('components.dashboard.sections.team-agents.worker-detail-dialog.WORKER_SECTION_TITLES.11'); },
};

/**
 * Large Agent detail dialog (R1 direct section): embeds
 * WorkerDetailPanel with chrome={chrome}: the dialog title carries entity identity (`<entity name> · <section name>`),
 * the body renders only the section content matched by initialTab; with missing/invalid initialTab the panel falls back to
 * 'full' (full header + action bar + vertical tab list, same behavior as the old version).
 * body uses fixed flex height + overflow-hidden; section content scrolls inside the panel.
 */
export function WorkerDetailDialog({
  open,
  onOpenChange,
  worker,
  modelOptions,
  sessionIssue,
  userLevel,
  onDm,
  onChanged,
  onDeleted,
  initialTab,
  chrome = 'section',
}: {
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  worker: WorkerResponse | null;
  modelOptions: ModelSelectionOption[];
  sessionIssue?: string | null;
  userLevel: number;
  onDm?: (_mxid: string, _roomId?: string) => void;
  onChanged?: () => void;
  /** After deleting the Worker inside the panel: close the dialog and clear selection. */
  onDeleted?: () => void;
  /** Initial tab (default basic, behavior unchanged); A3 Inspector direct section. */
  initialTab?: string;
  chrome?: 'full' | 'section';
}) {
  if (!worker) return null;
  const sectionTitle = WORKER_SECTION_TITLES[initialTab ?? 'basic'] ?? WORKER_SECTION_TITLES.basic;
  return (
    <DetailDialogShell
      open={open}
      onOpenChange={onOpenChange}
      title={`${worker.name} · ${sectionTitle}`}
      description={$t('components.dashboard.sections.team-agents.worker-detail-dialog.WorkerDetailDialog.1')}
      bodyClassName="flex flex-col overflow-hidden"
    >
      <WorkerDetailPanel
        key={worker.name}
        worker={worker}
        modelOptions={modelOptions}
        sessionIssue={sessionIssue}
        userLevel={userLevel}
        onClose={() => onOpenChange(false)}
        onDm={onDm}
        className="min-h-0 flex-1"
        chrome={chrome}
        onChanged={onChanged}
        onDeleted={onDeleted}
        initialTab={initialTab}
      />
    </DetailDialogShell>
  );
}
