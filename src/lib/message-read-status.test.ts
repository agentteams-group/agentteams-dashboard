import { describe, expect, it } from 'vitest';
import { groupReadReceipts, READ_AUDIENCE_KEY, SESSION_RECEIPT_TYPE, messageReadMembers, supplementReceiptLabel } from './message-read-status';
import type { MatrixEvent } from './matrix-api';

const audience = {
  version: 1,
  members: [
    { user_id: '@me:hs', display_name: '我', kind: 'human' },
    { user_id: '@alice:hs', display_name: 'Alice', kind: 'agent' },
    { user_id: '@bob:hs', display_name: 'Bob', kind: 'agent' },
    { user_id: '@old:hs', display_name: '旧 Agent', kind: 'agent' },
    { user_id: '@carol:hs', display_name: 'Carol', kind: 'human' },
  ],
};
const message = { eventId: '$m', sender: '@me:hs', rawContent: { [READ_AUDIENCE_KEY]: audience } };
const receipt = (sender: string, status: string, target = '$m'): MatrixEvent => ({
  event_id: `$${sender}-${status}`, sender, type: SESSION_RECEIPT_TYPE, origin_server_ts: 300,
  content: { version: 1, status, 'm.relates_to': { rel_type: SESSION_RECEIPT_TYPE, event_id: target } },
});

describe('per-message read members', () => {
  const evidence = [receipt('@alice:hs', 'read'), receipt('@bob:hs', 'received')];

  it('shows only explicitly mentioned members and hides unsupported Agents', () => {
    expect(messageReadMembers({ ...message, rawContent: { ...message.rawContent, 'm.mentions': { user_ids: ['@bob:hs', '@old:hs'] } } }, evidence, {}))
      .toEqual([{ userId: '@bob:hs', displayName: 'Bob', state: 'unread', kind: 'agent' }]);
  });

  it('limits legacy addressed messages to their original recipients', () => {
    const readers = (body: string) => messageReadMembers({ ...message, rawContent: { ...message.rawContent, body } }, evidence, {}).map(m => m.userId);
    expect(readers('@bob 继续')).toEqual(['@bob:hs']);
    expect(readers('@alice @bob:hs hello')).toEqual(['@alice:hs', '@bob:hs']);
    expect(readers('联系 bob@example.org')).toHaveLength(3);
  });

  it.each(['@bob @room 继续', '@bob @missing 继续', '@room @bob 继续'])(
    'does not keep a partial inferred audience for %s',
    (body) => {
      expect(messageReadMembers({ ...message, rawContent: { ...message.rawContent, body } }, evidence, {}).map(m => m.userId))
        .toEqual(['@alice:hs', '@bob:hs', '@carol:hs']);
    },
  );

  it('does not keep a partial inferred audience when a leading name is shared', () => {
    const sharedNameAudience = { ...audience, members: audience.members.map(member =>
      member.user_id === '@carol:hs' ? { ...member, display_name: 'Alice' } : member) };
    expect(messageReadMembers({ ...message, rawContent: { [READ_AUDIENCE_KEY]: sharedNameAudience, body: '@bob @Alice 继续' } }, evidence, {}).map(m => m.userId))
      .toEqual(['@alice:hs', '@bob:hs', '@carol:hs']);
  });

  it('never infers recipients over explicit or explicitly empty mentions', () => {
    const readWith = (user_ids: string[]) => messageReadMembers({
      ...message, rawContent: { ...message.rawContent, body: '@bob 继续', 'm.mentions': { user_ids } },
    }, evidence, {}).map(m => m.userId);
    expect(readWith(['@alice:hs'])).toEqual(['@alice:hs']);
    expect(readWith([])).toEqual(['@alice:hs', '@bob:hs', '@carol:hs']);
  });

  it('uses the captured audience without adding later joins or the sender', () => {
    expect(messageReadMembers(message, evidence, {}).map((m) => [m.userId, m.state]))
      .toEqual([['@alice:hs', 'read'], ['@bob:hs', 'unread'], ['@carol:hs', 'unread']]);
  });

  it('room mentions include the whole captured audience', () => {
    expect(messageReadMembers({ ...message, rawContent: { ...message.rawContent, 'm.mentions': { room: true, user_ids: ['@alice:hs'] } } }, evidence, {})).toHaveLength(3);
  });

  it('ignores a delayed receipt for another message and does not regress read', () => {
    expect(messageReadMembers(message, [receipt('@alice:hs', 'read', '$older'), receipt('@bob:hs', 'read'), receipt('@bob:hs', 'received')], {})
      .map((m) => [m.userId, m.state])).toEqual([['@bob:hs', 'read'], ['@carol:hs', 'unread']]);
  });

  it('shows an accepted supplement as read only for its matching agent and run', () => {
    const supplement = { ...message, rawContent: {
      ...message.rawContent,
      version: 1, action: 'steer', targets: [{ agent_id: '@alice:hs', run_id: 'current-run' }],
      'm.mentions': { user_ids: ['@alice:hs'] },
    } };
    const ack: MatrixEvent = {
      event_id: '$ack', type: 'com.agentteams.group_control_ack', sender: '@alice:hs', origin_server_ts: 350,
      content: { version: 1, status: 'accepted', request_event_id: '$m', run_id: 'current-run' },
    };
    expect(supplementReceiptLabel(supplement, [ack])).toBe("已加入当前执行");
    expect(supplementReceiptLabel(supplement, [{ ...ack, sender: '@bob:hs' }])).toBe("补充待确认");
    const rejected = { ...ack, content: { ...ack.content, status: 'rejected', reason: 'run_ended' } };
    expect(supplementReceiptLabel(supplement, groupReadReceipts([rejected]).get('$m') ?? [])).toBe("本轮已结束，补充未加入");
    expect(supplementReceiptLabel({ ...supplement, latestEventId: '$edit' }, [ack])).toBeNull();
    expect(messageReadMembers(supplement, [ack], {})).toEqual([
      { userId: '@alice:hs', displayName: 'Alice', state: 'read', kind: 'agent' },
    ]);
    expect(messageReadMembers(supplement, [
      { ...ack, sender: '@bob:hs' },
      { ...ack, content: { ...ack.content, status: 'rejected' } },
      { ...ack, content: { ...ack.content, request_event_id: '$other' } },
      { ...ack, content: { ...ack.content, run_id: 'old-run' } },
    ], {})).toEqual([]);
    expect(messageReadMembers({ ...message, rawContent: { ...message.rawContent, 'm.mentions': { user_ids: ['@alice:hs'] } } }, [ack], {})).toEqual([]);
  });

  it('uses resolved event positions for humans, never receipt send time', () => {
    expect(messageReadMembers(message, [], { '@carol:hs': { eventId: '$older', ts: 9999 } })[0].state).toBe('unread');
    expect(messageReadMembers(message, [], { '@carol:hs': { eventId: '$m', ts: 0 } })[0].state).toBe('read');
  });

  it('hides legacy messages without a captured audience', () => {
    expect(messageReadMembers({ ...message, rawContent: {} }, evidence, {})).toEqual([]);
  });

  it('requires acknowledgement of an edit instead of reusing the original read', () => {
    expect(messageReadMembers({ ...message, latestEventId: '$edit' }, [...evidence, receipt('@alice:hs', 'received', '$edit')], {})[0].state).toBe('unread');
  });

  it('does not count another thread as a human read of this message', () => {
    expect(messageReadMembers({ ...message, threadId: '$thread-a' }, [], { '@carol:hs': { eventId: '$m', ts: 9999, threadId: '$thread-b' } })[0].state).toBe('unread');
  });
});

it('indexes historical session receipts by the message they acknowledge', () => {
  const event = receipt('@alice:hs', 'read');
  expect(groupReadReceipts([event]).get('$m')).toEqual([event]);
});
