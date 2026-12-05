import { expect, it } from 'vitest';
import { getGroupExecutions, groupSteerTargets, groupMessageTarget } from './group-execution';
import type { MatrixEvent } from './matrix-api';
import { formatMatrixEvent, type DisplayMessage } from '@/hooks/use-matrix';

it('binds a multi-mention to both currently authorized turns or leaves it as ordinary chat', () => {
  const notice = (sender: string, run_id: string, status = 'running', ts = 1) => ({
    sender, type: 'm.room.message', origin_server_ts: ts, event_id: '$' + run_id + status,
    content: { 'com.agentteams.execution': {
      run_id, message_run_id: run_id + '-source', status,
      capabilities: ['group_steer', 'group_stop'], controllers: ['@human:test'],
    } },
  } as MatrixEvent);
  const first = '@first:test', second = '@second:test';
  const events = [notice(first, 'r1'), notice(second, 'r2')];
  const active = getGroupExecutions(events, '@human:test', [first, second]);
  expect(groupSteerTargets(active, [first, second, first])).toEqual([
    { agent_id: first, run_id: 'r1' }, { agent_id: second, run_id: 'r2' },
  ]);
  expect(groupSteerTargets(active, [first, '@legacy:test'])).toBeUndefined();
  expect(groupSteerTargets(getGroupExecutions([...events, notice(first, 'r1', 'stopped', 2)], '@human:test', [first, second]), [first, second])).toBeUndefined();
  expect(groupMessageTarget(active, { sender: first, runId: 'r1-source', content: '' } as DisplayMessage, 'stop'))
    .toEqual({ agent_id: first, run_id: 'r1' });
  expect(groupMessageTarget(active, { sender: second, runId: 'r1-source', content: '' } as DisplayMessage, 'stop'))
    .toBeUndefined();
});

it('renders a group steer as a normal text message and omits the stop request', () => {
  const sender = '@human:test', body = '@开发助手 先处理安装问题';
  const event: MatrixEvent = { sender, event_id: '$group', origin_server_ts: 1, type: 'com.agentteams.group_control',
    content: { body, msgtype: 'm.text', version: 1, action: 'steer' } };
  expect(formatMatrixEvent(event, sender)).toMatchObject({ content: body, type: 'm.text', isMe: true });
  expect(formatMatrixEvent({ ...event, content: { ...event.content, action: 'stop' } }, sender)).toBeNull();
});
