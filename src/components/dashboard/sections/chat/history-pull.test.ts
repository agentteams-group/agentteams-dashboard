import { expect, it } from 'vitest';
import type { DisplayMessage } from '@/hooks/use-matrix';
import { historyPull } from './history-pull';

function answer(id: string): DisplayMessage {
  return { id, sender: '@user:test', senderShort: 'user', content: id, timestamp: 1, type: 'm.text', isMe: true };
}

it('counts five older answers across pages, ignoring process rows and new live messages', () => {
  const start = [answer('existing')];
  const more = historyPull(start);
  const tools = Array.from({ length: 26 }, (_, i) => ({
    ...answer('tool' + i), precomputedBlocks: [{ type: 'tool_call' as const }],
  }));
  const four = ['a','b','c','d'].map(answer);
  expect(more([...tools, ...four, ...start, answer('live')], 'page2')).toBe(true);
  expect(more([answer('older'), ...tools, ...four, ...start], 'page3')).toBe(false);
});

it('stops on repeated cursors and exhausted history, even without five rows', () => {
  const more = historyPull([]);
  expect(more([], 'a')).toBe(true);
  expect(more([], 'b')).toBe(true);
  expect(more([], 'a')).toBe(false);
  expect(more([], undefined)).toBe(false);
});
