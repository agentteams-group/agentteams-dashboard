import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssistantTaskNote } from './AssistantTaskNote';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useSectionStore } from '@/lib/section-store';
import type { RoomInfo } from '../room-info';

const api = vi.hoisted(() => ({ listTaskRows: vi.fn(), notify: vi.fn() }));
vi.mock('@/lib/agentteams-projects-api', async importOriginal => ({ ...await importOriginal<typeof import('@/lib/agentteams-projects-api')>(), listTaskRows: api.listTaskRows }));
vi.mock('sonner', () => ({ toast: { info: api.notify } }));

const room: RoomInfo = { id: '!leader:test', name: '设计团队助手', type: 'manager', agentRole: 'leader', members: [], parentTeam: 'design', team: { name: 'design', teamName: '设计团队' } as RoomInfo['team'] };
const row = { task_id: 'project', main_task_id: 'project', team_id: 'design', title: '首页设计', status: 'submitted', assigned_to: 'designer' };
const wf = { tasks: [row] };

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={client}><AssistantTaskNote room={room} rooms={[room]} /></QueryClientProvider>);
  return client;
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }) });
  useHitlInboxStore.setState({ confirmations: {}, pendingProjectKey: null, pendingChatRoomId: null });
  useSectionStore.setState({ activeSection: 'chat' });
  api.listTaskRows.mockResolvedValue(wf);
});
afterEach(cleanup);

describe('human intervention entry', () => {
  async function open() {
    const trigger = await screen.findByRole('button', { name: /待我处理，1 项待处理/ });
    fireEvent.click(trigger);
  }

  it('starts collapsed and opens submitted task details in the correct team', async () => {
    setup();
    expect(screen.queryByText('首页设计')).toBeNull();
    await open();
    expect(screen.getByRole('heading', { name: /待验收/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '查看任务：首页设计' }));
    expect(window.location.hash).toBe('#workbench/tasks?task=project&team=design');
    expect(useSectionStore.getState().activeSection).toBe('tasks');
  });

  it('routes confirmation to the original conversation without approving it', async () => {
    api.listTaskRows.mockResolvedValue({ tasks: [{ ...row, status: 'completed' }] });
    useHitlInboxStore.setState({ confirmations: { approval: { id: 'approval', roomId: room.id, eventId: '$approval', sender: '@leader:test', toolName: '发布', question: '现在发布吗？', timestamp: 1, approveReply: 'yes', rejectReply: 'no' } } });
    setup();
    await open();
    fireEvent.click(screen.getByRole('button', { name: '去确认：现在发布吗？' }));
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBe(room.id);
    expect(useHitlInboxStore.getState().confirmations.approval).toBeDefined();
  });

  it('does not mix running or completed tasks into intervention items', async () => {
    const states = ['failed', 'blocked', 'revision', 'completed', 'in_progress'] as const;
    api.listTaskRows.mockResolvedValue({ tasks: states.map(status => ({ ...row, task_id: status, main_task_id: status, title: status + "任务", status })) });
    setup();
    fireEvent.click(await screen.findByRole('button', { name: /待我处理，3 项待处理/ }));
    for (const title of ['失败', '阻塞', '需修订']) expect(screen.getByRole('heading', { name: new RegExp(title) })).toBeInTheDocument();
    expect(screen.queryByText('completed任务')).toBeNull();
    expect(screen.queryByText('in_progress任务')).toBeNull();
  });

  it('shows zero without opening an empty panel', async () => {
    api.listTaskRows.mockResolvedValue({ tasks: [{ ...row, status: 'completed' }] });
    setup();
    await waitFor(() => expect(screen.getByRole('button', { name: /待我处理，0 项待处理/ })).toBeDisabled());
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps update failures visible rather than treating them as an empty inbox', async () => {
    api.listTaskRows.mockRejectedValue(new Error('unavailable'));
    setup();
    const trigger = await screen.findByRole('button', { name: /数据待更新/ }, { timeout: 3000 });
    expect(trigger).toBeEnabled();
    fireEvent.click(trigger);
    expect(screen.getByText(/任务暂时无法更新/)).toBeInTheDocument();
  });

  it('reminds about newly actionable tasks while closed once per state change', async () => {
    api.listTaskRows.mockResolvedValue({ tasks: [{ ...row, status: 'in_progress' }] });
    const client = setup();
    await waitFor(() => expect(screen.getByRole('button', { name: /待我处理，0 项待处理/ })).toBeDisabled());
    act(() => client.setQueryData(['agentteams-task-index'], wf));
    await waitFor(() => expect(api.notify).toHaveBeenCalledTimes(1));
    act(() => client.setQueryData(['agentteams-task-index'], { ...wf }));
    expect(api.notify).toHaveBeenCalledTimes(1);
  });
});
