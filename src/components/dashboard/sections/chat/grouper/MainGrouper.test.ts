import { expect, it } from 'vitest';
import type { DisplayMessage } from '@/hooks/use-matrix';
import { buildGroupedMessages } from './MainGrouper';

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
