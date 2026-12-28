import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { BoardTask } from '@/hooks/use-task-board';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { toast } from 'sonner';
import { TaskDetailPage } from './task-detail-page';

vi.mock('@/hooks/use-agentteams-teams', () => ({
  useTeams: () => ({ data: [{ name: 'team-cr', teamName: 'team one', admin: { name: 'owner' } }] }),
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));

const main: BoardTask = {
  kind: 'main', runId: 'main', title: 'Build', teamId: 'team one', status: 'in_progress',
  assignedTo: 'leader', roomId: '', dependsOn: [], createdAt: 1, outcome: null, source: 'api',
};
const running = {
  task_id: 'exec-test', main_task_id: 'main', task_kind: 'execution', team_id: 'team one',
  status: 'in_progress', execution: { state: 'active', generation: 3 },
};
const retryLabel = '重新执行节点 testing';
const post = vi.fn();
let replaced = false;

beforeEach(() => {
  replaced = false;
  post.mockReset();
  useAgentTeamsStore.setState({ userLevel: 3, sessionUser: 'member' });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function selectNode(meta: Record<string, unknown> = running) {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') return post(url, JSON.parse(String(init.body)));
    if (url.includes('/main/meta/')) return Response.json({ tasks: [
      { task_id: 'accepted', title: 'design', status: 'completed' },
      { task_id: replaced ? 'new-id' : 'exec-test', title: replaced ? 'replacement' : 'testing',
        status: replaced ? 'assigned' : 'in_progress', depends_on: ['accepted'] },
    ] });
    return Response.json(url.includes('/exec-test/meta/') ? meta : { task: {} });
  }));
  const client = new QueryClient();
  render(<QueryClientProvider client={client}><TooltipProvider>
    <TaskDetailPage task={main} tasks={[main]} onClose={vi.fn()} />
  </TooltipProvider></QueryClientProvider>);
  fireEvent.mouseDown(screen.getByRole('tab', { name: '拓扑图' }), { button: 0 });
  fireEvent.click(await screen.findByRole('button', { name: /testing · 进行中/ }));
  await waitFor(() => expect(client.getQueryState(['task-detail', 'exec-test', main.teamId])?.status).toBe('success'));
  return client;
}
async function confirmRetry() {
  fireEvent.click(await screen.findByRole('button', { name: retryLabel }));
  const dialog = within(screen.getByRole('dialog'));
  const submit = dialog.getByRole('button', { name: '确认重新执行' });
  expect(submit).toBeDisabled();
  fireEvent.change(dialog.getByLabelText('重新执行原因'), { target: { value: '  stalled  ' } });
  fireEvent.click(submit);
  return submit;
}

it('retries only the selected attempt and refreshes the main graph', async () => {
  await selectNode();
  post.mockImplementation(() => {
    replaced = true;
    return Response.json({ replacementTaskId: 'new-id', dispatchStatus: 'ready' });
  });
  expect(post).not.toHaveBeenCalled();
  await confirmRetry();
  expect(await screen.findByRole('button', { name: /replacement · 已派发/ })).toBeVisible();
  expect(post).toHaveBeenCalledExactlyOnceWith('/api/agentteams/tasks/exec-test/retry-execution/?team=team%20one',
    { mainTaskId: 'main', generation: 3, reason: 'stalled' });
  expect(screen.getByRole('button', { name: /design · 已完成/ })).toBeVisible();
});

it('distinguishes a pending projection from an assigned replacement', async () => {
  await selectNode();
  post.mockResolvedValue(Response.json({ replacementTaskId: 'new-id', dispatchStatus: 'pending' }, { status: 202 }));
  await confirmRetry();
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('已提交重新执行请求，正在同步任务'));
  expect(screen.getByRole('button', { name: retryLabel })).toBeDisabled();
  expect(post).toHaveBeenCalledTimes(1);
});

it('prevents duplicate requests and keeps a conflict visible', async () => {
  await selectNode();
  let finish!: (_r: Response) => void;
  post.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const submit = await confirmRetry();
  await waitFor(() => expect(submit).toBeDisabled());
  fireEvent.click(submit);
  finish(Response.json({ message: 'execution changed' }, { status: 409 }));
  expect(await screen.findByRole('alert')).toHaveTextContent('execution changed');
  expect(post).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText('重新执行原因')).toHaveValue('  stalled  ');
});

it('clears consent when selecting another node', async () => {
  await selectNode();
  fireEvent.click(await screen.findByRole('button', { name: retryLabel }));
  fireEvent.change(screen.getByLabelText('重新执行原因'), { target: { value: 'draft' } });
  fireEvent.click(screen.getByRole('button', { name: '关闭' }));
  fireEvent.click(screen.getByRole('button', { name: /design · 已完成/ }));
  expect(screen.queryByText('重新执行')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /testing · 进行中/ }));
  fireEvent.click(await screen.findByRole('button', { name: retryLabel }));
  expect(screen.getByLabelText('重新执行原因')).toHaveValue('');
  expect(post).not.toHaveBeenCalled();
});

it.each([
  { level: 2 }, { status: 'submitted' }, { status: 'cancelled' }, { status: 'completed' },
  { main_task_id: 'wrong' }, { team_id: 'elsewhere' }, { task_id: 'other' }, { execution: null },
  { execution: { ...running.execution, checkpoint: { operation: { state: 'started' } } } },
  { execution: { ...running.execution, checkpoint: { delivery: 'pending' } } },
  { execution: { ...running.execution, interrupted_operation: { state: 'unknown' } } },
  { execution: { state: 'needs_verification', generation: 1 } },
])('does not offer unsafe retries %#', async (patch) => {
  if ('level' in patch) useAgentTeamsStore.setState({ userLevel: patch.level });
  await selectNode({ ...running, ...patch });
  expect(screen.queryByRole('button', { name: retryLabel })).toBeNull();
  expect(post).not.toHaveBeenCalled();
});

it('offers retry to the owning Team Admin', async () => {
  useAgentTeamsStore.setState({ userLevel: 2, sessionUser: 'owner' });
  await selectNode();
  expect(await screen.findByRole('button', { name: retryLabel })).toBeEnabled();
});
