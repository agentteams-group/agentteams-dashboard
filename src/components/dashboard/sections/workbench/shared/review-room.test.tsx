import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { openChatRoom } from '@/lib/open-chat-room';
import { formatMatrixEvents } from '@/hooks/use-matrix';
import { assembleChatTimeline } from '@/lib/chat-ir/assemble';
import type { MatrixEvent } from '@/lib/matrix-api';
import type { BoardTask } from '@/hooks/use-task-board';
import { useRuntimeMap } from '../../chat/runtime-map-context';
import { ReviewRoom } from './review-room';

afterEach(cleanup);
vi.mock('@/lib/open-chat-room', () => ({ openChatRoom: vi.fn() }));

it('opens native collaboration for the displayed execution room and task', () => {
  const task = { runId: 'example', roomId: '!source:host' } as BoardTask;
  const { rerender } = render(<ReviewRoom task={task} review={null} />);
  const button = screen.getByRole('button', { name: '原生任务协作' }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  rerender(<ReviewRoom task={task} roomId="!other:host" review={null} />);
  expect(button.disabled).toBe(true);
  rerender(<ReviewRoom task={task} roomId="room:!task:host" review={null} />);
  fireEvent.click(button);
  expect(openChatRoom).toHaveBeenCalledWith('!task:host', 'example');
});

vi.mock('@/hooks/use-chat-room-access', () => ({
  useChatRoomAccess: () => ({ state: 'joined', joinedRooms: ['!task:host'] }),
}));
vi.mock('@/hooks/use-agentteams-workers', () => ({
  useWorkers: () => ({ data: [{ matrixUserID: '@worker:host', name: 'worker', runtime: 'codex' }] }),
}));
vi.mock('@/hooks/use-agentteams-managers', () => ({ useManagers: () => ({}) }));
vi.mock('../../task-detail-sheet', () => ({ TASK_STATUS_COLUMNS: [] }));
vi.mock('../../chat/ChatStore', () => ({ ChatProvider: ({ children }: React.PropsWithChildren) => children }));
vi.mock('../../chat/ChatPanel', () => ({
  ChatPanel: function Panel() {
    const runtimeMap = useRuntimeMap();
    const currentUserId = '@me:host';
    const events = ['read', 'write'].map((tool, index) => ({
      type: 'm.room.message', sender: '@worker:host', event_id: '$' + tool, origin_server_ts: 1000 + index,
      content: {
        body: tool, msgtype: 'm.notice', 'org.agentteams.progress_only': true,
        'org.agentteams.run': { version: '1', run_id: 'task:example', blocks: [
          { type: 'tool_call', tool_call_id: tool, tool_name: tool, status: 'succeeded' },
        ] },
      },
    })) as MatrixEvent[];
    const { messages } = assembleChatTimeline(formatMatrixEvents(events, currentUserId), events,
      { currentUserId, runtimeMap, now: 1100 });
    return <output>{messages.map(message => message.precomputedBlocks?.length).join(',')}</output>;
  },
}));

it('groups both tool calls in one review chat turn using the room worker identity', () => {
  render(<ReviewRoom task={{ runId: 'example' } as BoardTask} roomId="!task:host" review={null} />);
  expect(screen.getByRole('status').textContent).toBe('2');
});
