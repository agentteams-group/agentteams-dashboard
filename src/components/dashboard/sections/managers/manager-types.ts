import { tr } from '@/lib/tr';
export type SortKey = 'name' | 'phase' | 'runtime';

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'name', get label() { return tr('按名称'); } },
  { value: 'phase', get label() { return tr('按阶段'); } },
  { value: 'runtime', get label() { return tr('按运行时'); } },
];
