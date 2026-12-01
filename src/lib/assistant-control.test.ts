import { describe, expect, it } from 'vitest';
import { isAssistantControlEvent, assistantControlRunIds, isAssistantProgressEvent } from './assistant-control';

describe('assistant control carrier', () => {
  const content = { msgtype: 'm.notice', 'org.agentteams.coordination': {
    channel_meta: { sender_id: '@leader:test', agent_matrix_user_id: '@leader:test',
      teamharness_coordination: { kind: 'assistant_digest' } },
  } };
  it('identifies the self-addressed background wake only', () => {
    expect(isAssistantControlEvent({ type: 'm.room.message', sender: '@leader:test', content })).toBe(true);
    expect(isAssistantControlEvent({ type: 'm.room.message', sender: '@human:test', content })).toBe(false);
    expect(isAssistantControlEvent({ type: 'm.room.message', sender: '@leader:test', content: { msgtype: 'm.notice', body: 'ordinary notice' } })).toBe(false);
    expect(isAssistantControlEvent({ type: 'm.room.message', sender: '@leader:test', content: { msgtype: 'm.text', 'org.agentteams.assistant_reminder': { recipient: '@human:test' } } })).toBe(false);
  });
  it('hides old progress only for the matching assistant wake in this room', () => {
    const room_id = '!assistant:test';
    const wake = { type: 'm.room.message', event_id: '$wake', room_id, sender: '@leader:test', content };
    const terminal = {
      type: 'm.room.message', sender: wake.sender, room_id,
      content: { 'org.agentteams.progress_only': true, 'org.agentteams.run': {
        run_id: 'codex:message:!assistant:test:$wake',
      } },
    };
    const assistantRuns = assistantControlRunIds([wake], room_id);
    expect(isAssistantProgressEvent(terminal, assistantRuns)).toBe(true);
    expect(isAssistantProgressEvent({ ...terminal, sender: '@other:test' }, assistantRuns)).toBe(false);
    expect(isAssistantProgressEvent({ ...terminal, content: {
      ...terminal.content, 'org.agentteams.assistant_reminder': { recipient: '@human:test' },
    } }, assistantRuns)).toBe(false);
    expect(isAssistantProgressEvent(terminal, assistantControlRunIds([], room_id))).toBe(false);
  });
});
