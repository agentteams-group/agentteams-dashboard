import { $t } from '@/lib/i18n';
export type SortKey = 'name' | 'phase' | 'readiness';

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'name', get label() { return $t('components.dashboard.sections.teams.team-types.SORT_OPTIONS.1'); } },
  { value: 'phase', get label() { return $t('components.dashboard.sections.teams.team-types.SORT_OPTIONS.2'); } },
  { value: 'readiness', get label() { return $t('components.dashboard.sections.teams.team-types.SORT_OPTIONS.3'); } },
];

export const ITEMS_PER_PAGE = 12;
