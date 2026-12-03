import { $t } from '@/lib/i18n';
export type SortKey = 'name' | 'phase' | 'runtime' | 'team';

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'name', get label() { return $t('components.dashboard.sections.workers.worker-types.SORT_OPTIONS.1'); } },
  { value: 'phase', get label() { return $t('components.dashboard.sections.workers.worker-types.SORT_OPTIONS.2'); } },
  { value: 'runtime', get label() { return $t('components.dashboard.sections.workers.worker-types.SORT_OPTIONS.3'); } },
  { value: 'team', get label() { return $t('components.dashboard.sections.workers.worker-types.SORT_OPTIONS.4'); } },
];

export const ITEMS_PER_PAGE = 12;
