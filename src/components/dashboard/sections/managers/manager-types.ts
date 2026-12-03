import { $t } from '@/lib/i18n';
export type SortKey = 'name' | 'phase' | 'runtime';

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'name', get label() { return $t('components.dashboard.sections.managers.manager-types.SORT_OPTIONS.1'); } },
  { value: 'phase', get label() { return $t('components.dashboard.sections.managers.manager-types.SORT_OPTIONS.2'); } },
  { value: 'runtime', get label() { return $t('components.dashboard.sections.managers.manager-types.SORT_OPTIONS.3'); } },
];
