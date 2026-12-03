import { $t } from '@/lib/i18n';
// Shared Phase Colors & Labels for AgentTeams Dashboard
// Used by overview charts, worker/team/manager sections, and status dots
//
// 颜色单轨（方案 v3 A-2）：本文件不再自带一套调色盘，全部引用 A-1 的
// 六个语义状态 token（--status-running/-waiting/-blocked/-done/-failed/-info）。
// 以前 worker 徽章用 green/yellow、项目徽章用 emerald/amber、我的工作台内联写
// text-sky-500，同一个「等待」在三个地方是三种颜色，高对比主题下也各自不同。

// ============ Chart / canvas colors (CSS vars, resolved per theme) ============

/**
 * 给图表用的颜色。值是 CSS 变量引用：写在 `style` 里直接生效，
 * 要真色的地方（Recharts 的 `fill` 属性、canvas）用 `useStatusColors()` 解算。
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
// 运行 / 活跃复用主操作黄绿色底与深色文字；其他状态使用语义色。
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


