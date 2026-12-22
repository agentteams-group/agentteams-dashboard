import type { IndexedTask } from '@/hooks/use-projects';
import { pinyin } from 'pinyin-pro';

function normalize(value: string) {
  return value.normalize('NFKC').toLowerCase().replace(/[^\p{Letter}\p{Number}]/gu, '');
}

function sounds(value: string) {
  return ' ' + pinyin(value, { toneType: 'none' }) + ' ';
}

export function taskMatches(target: string, tasks: IndexedTask[]) {
  const query = normalize(target).replace(/(.+?)(这个任务|那个任务|的任务|任务|那个|这个|的)$/, '$1');
  const main = tasks.filter(t => !t.parent_task_id && (!t.main_task_id || t.main_task_id === t.task_id));
  if (!query) return [];
  const exact = main.filter(t => normalize(t.title) === query || t.task_id === target);
  if (exact.length) return exact;
  const literal = main.filter(t => normalize(t.title).includes(query));
  if (literal.length || query.length < 2 || !/\p{Script=Han}/u.test(query)) return literal;
  const syllables = sounds(query);
  return main.filter(t => sounds(normalize(t.title)).includes(syllables));
}

export function taskChoice(words: string, tasks: IndexedTask[]) {
  const text = normalize(words).replace(/^(帮我打开|我要看|选择|打开|我要|选)/, '');
  const number = text.match(/^第?(\d+|[一二三四五六七八九十])(?:个|项|号)?$/)?.[1];
  if (number) return tasks[(Number(number) || '一二三四五六七八九十'.indexOf(number) + 1) - 1];
  const matches = taskMatches(text, tasks);
  return matches.length === 1 ? matches[0] : undefined;
}
