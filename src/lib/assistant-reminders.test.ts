import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ingestAssistantReminders } from './assistant-reminders';
import { useNotificationStore } from './notification-store';
import type { MatrixEvent } from './matrix-api';
import { toast } from 'sonner';
import { useSectionStore } from './section-store';

vi.mock('sonner', () => ({ toast: vi.fn() }));
const event = { event_id: '$digest', sender: '@leader:test', type: 'm.room.message', origin_server_ts: 1,
  content: { body: '团队协作动态与今日待办', 'org.agentteams.assistant_reminder': { title: '研发团队助手', recipient: '@alice:test', requestId: 'daily-1' } } } as MatrixEvent;
beforeEach(() => { useNotificationStore.setState({ notifications: [], seenAssistantReminders: {} }); vi.clearAllMocks(); });
describe('assistant reminders', () => {
  it('shows a toast for a new live reminder and opens its original conversation', () => {
    ingestAssistantReminders('!assistant:test', [event], '@alice:test', true);
    expect(toast).toHaveBeenCalledOnce();
    expect(toast).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      position: 'top-center', closeButton: true, action: expect.objectContaining({ label: '查看提醒' }),
    }));
    const action = vi.mocked(toast).mock.calls[0][1]?.action;
    if (!action || typeof action !== 'object' || !('onClick' in action)) throw new Error('missing reminder action');
    action.onClick({} as React.MouseEvent<HTMLButtonElement>);
    expect(window.location.hash).toBe('#workbench/space/!assistant:test');
    expect(useSectionStore.getState().reminderTarget).toEqual({ roomId: '!assistant:test', eventId: '$digest' });
    expect(useNotificationStore.getState().notifications[0].read).toBe(true);
  });
  it('shows the analysis summary in the toast without the choice list', () => {
    const body = '[Issue #42](https://example.test/42) 的导出验收标准缺少空数据场景，可能导致回归。\n\n接下来怎么处理？\n1. 创建任务\n2. 暂不跟进';
    ingestAssistantReminders('!assistant:test', [{ ...event, content: { ...event.content, body } }], '@alice:test', true);
    expect(toast).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      description: 'Issue #42 的导出验收标准缺少空数据场景，可能导致回归。',
    }));
  });
  it('keeps one notification across repeated sync batches with its conversation target', () => {
    for (let i = 0; i < 2; i++) ingestAssistantReminders('!assistant:test', [event], '@alice:test', false);
    const notifications = useNotificationStore.getState().notifications;
    expect(notifications).toHaveLength(1);
    expect(toast).not.toHaveBeenCalled();
    expect(notifications[0]).toMatchObject({ roomId: '!assistant:test', recipientId: '@alice:test', sourceEventId: '$digest', kind: 'assistant', title: '研发团队助手发来一条提醒' });
  });
  it('does not notify another user, self echo, redaction or ordinary messages', () => {
    ingestAssistantReminders('!assistant:test', [event], '@bob:test', true);
    ingestAssistantReminders('!assistant:test', [{ ...event, sender: '@alice:test' }], '@alice:test', true);
    ingestAssistantReminders('!assistant:test', [{ ...event, content: {} }], '@alice:test', true);
    expect(useNotificationStore.getState().notifications).toHaveLength(0);
  });
});

it('uses original message time and respects another device’s read position', () => {
  ingestAssistantReminders('!assistant:test', [event, {...event,event_id:'$later',origin_server_ts:3}], '@alice:test', false, 2);
  expect(useNotificationStore.getState().notifications.map(n=>[n.timestamp,n.read])).toEqual([[3,false],[1,true]]);
  ingestAssistantReminders('!assistant:test', [], '@alice:test', false, 3);
  expect(useNotificationStore.getState().notifications.every(n=>n.read)).toBe(true);
});
