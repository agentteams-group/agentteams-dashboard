import { expect, it } from 'vitest';
import type { DisplayMessage } from '@/hooks/use-matrix';
import { buildGroupedMessages, historicalMessages } from './MainGrouper';

it('keeps a split turn mounted without aliasing supplements, other senders, threads or media', () => {
  const message = (id: string, patch: Partial<DisplayMessage> = {}): DisplayMessage => ({
    id, sender: '@a:test', senderShort: 'a', type: 'm.text', isMe: false,
    timestamp: 10, content: '', turnId: id, runId: 'r', ...patch,
  });
  const [partial] = buildGroupedMessages([message('$tool')]);
  const rows = buildGroupedMessages([
    message('$start', { executionStartId: '$notice' }), message('$supplement'),
    message('$peer', { sender: '@b:test' }), message('$thread', { threadId: '$root' }),
    message('$photo', { type: 'm.image' }),
  ]);
  expect(partial.renderKey).toBeTruthy();
  expect(rows[0].renderKey).toBe(partial.renderKey);
  expect(new Set(rows.map(row => row.renderKey ?? row.message.id)).size).toBe(rows.length);
});

it('folds an earlier report when the assistant posts again without a human prompt', () => {
  const first: DisplayMessage = { id: 'first', type: 'm.text', content: 'first report',
    sender: '@leader:test', senderShort: 'leader', timestamp: 1, isMe: false };
  const next = { ...first, id: 'next', content: 'second report' };
  const file = { ...first, id: 'file', type: 'm.file', content: 'design.md' };
  for (const pending of [{ ...next, isStreaming: true }, { ...next, status: 'error' as const }, { ...next, content: '' }]) {
    expect(historicalMessages([first, file, pending], false).has(first.id)).toBe(false);
  }
  const history = historicalMessages([first, file, next], false);
  expect(history.has(first.id)).toBe(true);
  expect(history.has(next.id)).toBe(false);
  expect(historicalMessages([first, next, { ...first, id: 'prompt', isMe: true }], false).has(next.id)).toBe(true);
});
