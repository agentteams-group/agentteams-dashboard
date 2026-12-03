import { $t } from '@/lib/i18n';
export type SortKey = 'name' | 'phase';

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'name', get label() { return $t('components.dashboard.sections.humans.human-types.SORT_OPTIONS.1'); } },
  { value: 'phase', get label() { return $t('components.dashboard.sections.humans.human-types.SORT_OPTIONS.2'); } },
];

export const PERMISSION_LEVELS = [1, 2, 3] as const;
export type PermissionLevel = (typeof PERMISSION_LEVELS)[number];

// Controller permission level semantics (docs/usage/import-worker.md +
// design/internal/team-worker-proposal.md): L1 > L2 > L3, higher levels include all permissions
// of lower ones. 1 = administrator (same as Admin), 2 = team member (Team level), 3 = Worker level.
export const PERMISSION_LABELS: Record<number, string> = {
  get 1() { return $t('components.dashboard.sections.humans.human-types.PERMISSION_LABELS.1'); },
  get 2() { return $t('components.dashboard.sections.humans.human-types.PERMISSION_LABELS.2'); },
  3: 'Worker',
};

// Colors aligned with plugin LEVEL_META: L1 red / L2 green / L3 blue
export const PERMISSION_BADGE_CLASSES: Record<number, string> = {
  1: 'bg-red-500/10 text-red-600 dark:text-red-400',
  2: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  3: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
};
