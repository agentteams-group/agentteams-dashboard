import { $t } from '@/lib/i18n';
// Shared Phase Colors & Labels for AgentTeams Dashboard
// Used by overview charts, worker/team/manager sections, and status dots
//
// Single color track (plan v3 A-2): this file no longer carries its own palette; everything references A-1's
// six semantic status tokens (--status-running/-waiting/-blocked/-done/-failed/-info).
// Previously worker badges used green/yellow, project badges used emerald/amber, and My workbench inlined
// text-sky-500, so the same "waiting" had three colors in three places, each also differing under the high-contrast theme.

// ============ Chart / canvas colors (CSS vars, resolved per theme) ============

/**
 * Colors for charts. Values are CSS variable references: they take effect directly in `style`;
 * where real colors are needed (Recharts `fill` attribute, canvas), resolve them with `useStatusColors()`.
 */
export const WORKER_PHASE_COLORS: Record<string, string> = {
  Running: 'var(--status-running)',
  Ready: 'var(--status-done)',
  Sleeping: 'var(--status-info)',
  Failed: 'var(--status-failed)',
  Pending: 'var(--status-waiting)',
  Stopped: 'var(--status-blocked)',
  Updating: 'var(--status-info)',
};


// ============ Chinese Labels ============

export const WORKER_PHASE_LABELS: Record<string, string> = {
  get Running() { return $t('lib.phase-colors.WORKER_PHASE_LABELS.1'); },
  get Ready() { return $t('lib.phase-colors.WORKER_PHASE_LABELS.2'); },
  get Sleeping() { return $t('lib.phase-colors.WORKER_PHASE_LABELS.3'); },
  get Failed() { return $t('lib.phase-colors.WORKER_PHASE_LABELS.4'); },
  get Pending() { return $t('lib.phase-colors.WORKER_PHASE_LABELS.5'); },
  get Stopped() { return $t('lib.phase-colors.WORKER_PHASE_LABELS.6'); },
  get Updating() { return $t('lib.phase-colors.WORKER_PHASE_LABELS.7'); },
};

export const TEAM_PHASE_LABELS: Record<string, string> = {
  get Pending() { return $t('lib.phase-colors.TEAM_PHASE_LABELS.1'); },
  get Active() { return $t('lib.phase-colors.TEAM_PHASE_LABELS.2'); },
  get Degraded() { return $t('lib.phase-colors.TEAM_PHASE_LABELS.3'); },
  get Failed() { return $t('lib.phase-colors.TEAM_PHASE_LABELS.4'); },
};

export const MANAGER_PHASE_LABELS: Record<string, string> = {
  get Running() { return $t('lib.phase-colors.MANAGER_PHASE_LABELS.1'); },
  get Pending() { return $t('lib.phase-colors.MANAGER_PHASE_LABELS.2'); },
  get Failed() { return $t('lib.phase-colors.MANAGER_PHASE_LABELS.3'); },
};

export const HUMAN_PHASE_LABELS: Record<string, string> = {
  get Pending() { return $t('lib.phase-colors.HUMAN_PHASE_LABELS.1'); },
  get Active() { return $t('lib.phase-colors.HUMAN_PHASE_LABELS.2'); },
  get Failed() { return $t('lib.phase-colors.HUMAN_PHASE_LABELS.3'); },
};

export const RUNTIME_LABELS: Record<string, string> = {
  claudecode: 'Claude Code',
  codex: 'Codex',
  openclaw: 'OpenClaw',
  copaw: 'CoPaw',
  hermes: 'Hermes',
  openhuman: 'OpenHuman',
  qwenpaw: 'QwenPaw',
  'deepseek-harness': 'DeepSeek Harness',
};

// ============ Tailwind Badge Classes (for Badge components) ============
// Running / active reuses the primary action's yellow-green background with dark text; other statuses use semantic colors.
const ACTIVE_RESOURCE_BADGE = 'bg-[var(--action-primary)] text-[var(--action-primary-foreground)] border-transparent';

export const WORKER_PHASE_BADGE_CLASSES: Record<string, string> = {
  Pending: 'bg-status-waiting/15 text-status-waiting border-status-waiting/30',
  Running: ACTIVE_RESOURCE_BADGE,
  Sleeping: 'bg-status-info/15 text-status-info border-status-info/30',
  Updating: 'bg-status-info/15 text-status-info border-status-info/30',
  Stopped: 'bg-status-blocked/15 text-status-blocked border-status-blocked/30',
  Failed: 'bg-status-failed/15 text-status-failed border-status-failed/30',
  Ready: 'bg-status-done/15 text-status-done border-status-done/30',
};

export const TEAM_PHASE_BADGE_CLASSES: Record<string, string> = {
  Pending: 'bg-status-waiting/15 text-status-waiting border-status-waiting/30',
  Active: ACTIVE_RESOURCE_BADGE,
  Degraded: 'bg-status-blocked/15 text-status-blocked border-status-blocked/30',
  Failed: 'bg-status-failed/15 text-status-failed border-status-failed/30',
};

export const MANAGER_PHASE_BADGE_CLASSES: Record<string, string> = {
  Running: ACTIVE_RESOURCE_BADGE,
  Pending: 'bg-status-waiting/15 text-status-waiting border-status-waiting/30',
  Failed: 'bg-status-failed/15 text-status-failed border-status-failed/30',
};

export const HUMAN_PHASE_BADGE_CLASSES: Record<string, string> = {
  Pending: 'bg-status-waiting/15 text-status-waiting border-status-waiting/30',
  Active: ACTIVE_RESOURCE_BADGE,
  Failed: 'bg-status-failed/15 text-status-failed border-status-failed/30',
};

// ============ Badge Variant Helper ============


