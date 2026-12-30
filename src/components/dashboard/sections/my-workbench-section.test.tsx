import { extractConfirmationFromEvent, useHitlInboxStore } from '@/lib/hitl-inbox';
import type { MatrixEvent } from '@/lib/matrix-api';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MyWorkbenchSection } from './my-workbench-section';
import { useInviteStore } from '@/lib/matrix-invite-store';
import { useSectionStore } from '@/lib/section-store';
import { useRoomMetaStore } from '@/hooks/use-matrix';

vi.mock('./welcome-steps', () => ({ WelcomeSteps: () => null }));
afterEach(() => { cleanup(); useInviteStore.getState().clear(); useRoomMetaStore.setState({ meta: {} }); });

it('shows every mentioned room counted by the banner and opens the mention itself', () => {
  useRoomMetaStore.setState({ meta: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`!room-${i}:test`, { roomName: `Room ${i}`, unreadHighlightCount: 1, updatedAt: 1 }])) });
  render(<MyWorkbenchSection />);
  expect(screen.getByText('@我的消息（10 个房间）')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Room 9/ }));
  expect(useSectionStore.getState().mentionRoomId).toBe('!room-9:test');
});

it('opens the team invitation inbox instead of an inaccessible assistant room', () => {
  useSectionStore.setState({ activeSection: 'my-workbench' });
  useInviteStore.getState().upsertInvite({ roomId: '!new-task:test', sender: '@leader:test', roomName: '新任务' });
  render(<MyWorkbenchSection />);
  fireEvent.click(screen.getByRole('button', { name: /房间邀请/ }));
  expect(useSectionStore.getState().activeSection).toBe('my-teams');
  expect(useInviteStore.getState().pendingInboxJump).toBe(true);
});

it('names the delivery in notifications and targets only the requester and original card', () => {
  const event = { type: 'm.room.message', sender: '@leader:test', event_id: '$approval', origin_server_ts: Date.now(),
    content: { msgtype: 'm.text', body: '歌词初稿 · 待你确认', 'm.mentions': { user_ids: ['@me:test'] },
      'org.agentteams.approval': { version: 1, runtime: 'task', reply_format: 'task_review', task_id: 'exec-a',
        request_id: 'task-review-v1:123', context_id: 'version1', status: 'pending', tool_name: '确认任务交付',
        risk_details: '是否批准「歌词初稿」这份提交？批准后继续。' } } } as MatrixEvent;
  expect(extractConfirmationFromEvent(event, '!room:test', '@other:test')).toBeNull();
  const item = extractConfirmationFromEvent(event, '!room:test', '@me:test')!;
  useHitlInboxStore.setState({ confirmations: { [item.id]: item } });
  try {
    render(<MyWorkbenchSection />);
    fireEvent.click(screen.getByRole('button', { name: /待审核 · 歌词初稿/ }));
    expect(useSectionStore.getState().reminderTarget).toEqual({ roomId: '!room:test', eventId: '$approval' });
    expect(useHitlInboxStore.getState().confirmations[item.id]).toBeTruthy();
  } finally {
    cleanup();
    useHitlInboxStore.setState({ confirmations: {}, pendingChatRoomId: null });
    useSectionStore.setState({ reminderTarget: null });
  }
});
