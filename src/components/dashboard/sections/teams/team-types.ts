import { tr } from '@/lib/tr';
export type SortKey = 'name' | 'phase' | 'readiness';

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'name', get label() { return tr('按名称'); } },
  { value: 'phase', get label() { return tr('按阶段'); } },
  { value: 'readiness', get label() { return tr('按就绪度'); } },
];

export const ITEMS_PER_PAGE = 12;
