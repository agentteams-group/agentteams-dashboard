import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import type { BoardTask } from '@/hooks/use-task-board';
import { RoomTaskDetailsLink } from './RoomTaskDetailsLink';
import { RoomContextTabs } from './RoomContextTabs';

const roomId = '!room:test';
const main: BoardTask = {
  runId: 'main', kind: 'main', teamId: 'travel', roomId: '!assistant:test',
  title: '南京旅行规划', assignedTo: 'travel-leader', status: 'in_progress', source: 'api', dependsOn: [], createdAt: 1, outcome: null,
};
const child: BoardTask = {
  ...main, runId: 'itinerary', kind: undefined, parentTaskId: main.runId, title: '行程规划', executionRoomId: roomId,
};

afterEach(cleanup);

it('links a child execution room to the main task page and preserves the original room', () => {
  const other = { ...child, teamId: 'another-team', executionRoomId: '!other:test' };
  render(<RoomTaskDetailsLink roomId={roomId} taskId={child.runId}
    roomTaskData={{ board: { tasks: [other, main, child] }, roots: [main], snapshots: [], count: 1 }} />);
  const link = screen.getByRole('link', { name: '任务详情' });
  expect(link).toHaveAttribute('href', '#workbench/tasks?fromRoom=%21room%3Atest&fromTask=itinerary&task=main&team=travel');
  fireEvent.pointerEnter(link, { pointerType: 'mouse' });
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('keeps the room task link available while the task board loads', () => {
  render(<RoomTaskDetailsLink roomId={roomId} taskId={main.runId} />);
  expect(screen.getByRole('link', { name: '任务详情' }))
    .toHaveAttribute('href', '#workbench/tasks?fromRoom=%21room%3Atest&fromTask=main&task=main');
});

it('keeps file and member tabs in task rooms', () => {
  const select = vi.fn();
  render(<RoomContextTabs activeTab="files" showTasks={false} onTabChange={select} />);
  expect(screen.queryByRole('button', { name: '任务' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '成员' }));
  expect(select).toHaveBeenCalledWith('members');
  expect(screen.getByRole('button', { name: '文件' })).toBeInTheDocument();
});
