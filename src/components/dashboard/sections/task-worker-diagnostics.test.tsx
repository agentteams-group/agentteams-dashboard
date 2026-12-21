import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { agentteamsApi } from '@/lib/agentteams-api';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import type { BoardTask } from '@/hooks/use-task-board';
import type { RuntimeTarget } from '@/lib/runtime-monitoring';
import { TaskDetailPage } from './task-detail-page';

const task: BoardTask = {
  runId: 'build', teamId: 'web', title: 'Build', status: 'blocked', assignedTo: 'dev',
  roomId: '', dependsOn: [], createdAt: 1, outcome: null, source: 'api',
};
const metrics = {
  state: 'running', startedAt: null, restartCount: 1, oomKilled: false, exitCode: 0,
  memoryLimitBytes: 8 * 1024 ** 3, cpuPercent: null, memoryUsageBytes: null, sampledAt: null,
  lastExit: { reason: 'OOMKilled', exitCode: 137, finishedAt: '2026-01-01T00:00:00Z' },
};
const row = { kind: 'worker', name: 'dev-cr', matchedWorker: 'dev', availability: 'available', metrics } as const;
function snapshot(...items: RuntimeTarget[]) {
  return { mode: 'incluster', items, total: items.length, limit: 1, page: 1, totalPages: 1, sampledAt: '2026-01-01T00:05:00Z' };
}
function mount(initial = task) {
  const client = new QueryClient();
  function detail(value: BoardTask) {
    return <QueryClientProvider client={client}>
      <TaskDetailPage task={value} tasks={[value]} onClose={vi.fn()} />
    </QueryClientProvider>;
  }
  const view = render(detail(initial));
  return (next: BoardTask) => view.rerender(detail(next));
}
const button = () => screen.getByRole('button', { name: /Worker 运行诊断/ });

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ task: {} })));
  vi.spyOn(agentteamsApi, 'getMonitoring').mockResolvedValue(snapshot(row));
  useAgentTeamsStore.setState({ userLevel: 3 });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads once on demand and separates the previous exit from the current limit', async () => {
  mount();
  expect(agentteamsApi.getMonitoring).not.toHaveBeenCalled();
  fireEvent.click(button());
  expect(await screen.findByText(/OOMKilled/)).toBeVisible();
  expect(agentteamsApi.getMonitoring).toHaveBeenCalledExactlyOnceWith({ page: 1, limit: 1, search: '', worker: 'dev' });
  expect(screen.getByText(/2026-01-01 00:00:00 UTC/)).toBeVisible();
  expect(screen.getByText(/8.00 GiB/)).toBeVisible();
  expect(screen.getByText(/退出时内存上限未记录/)).toBeVisible();
  expect(screen.queryByText(/CPU/)).toBeNull();
});

it('does not infer OOM from exit 137 or use the response time as a usage sample', async () => {
  const current = { ...metrics, cpuPercent: 0, memoryUsageBytes: 1048576, lastExit: { exitCode: 137, reason: 'Error' } };
  vi.mocked(agentteamsApi.getMonitoring).mockResolvedValueOnce(snapshot({ ...row, metrics: current }))
    .mockResolvedValueOnce(snapshot({ ...row, metrics: { ...current, sampledAt: '2026-01-01T00:04:00Z' } }));
  mount();
  fireEvent.click(button());
  expect(await screen.findByText(/137/)).toBeVisible();
  expect(screen.queryByText(/OOMKilled|CPU/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '刷新' }));
  expect(await screen.findByText(/CPU 0.0%/)).toBeVisible();
  expect(screen.getByText(/1.0 MiB/)).toBeVisible();
  expect(screen.getByText(/00:04:00 UTC/)).toBeVisible();
});

it.each([[], [{ ...row, matchedWorker: undefined }], [{ ...row, kind: 'manager' as const }], [row, row]])(
  'ignores absent, legacy or ambiguous records %#', async (...items) => {
    vi.mocked(agentteamsApi.getMonitoring).mockResolvedValue(snapshot(...items));
    mount();
    fireEvent.click(button());
    expect(await screen.findByText(/无法确认/)).toBeVisible();
    expect(screen.queryByText(/OOMKilled/)).toBeNull();
  },
);

it('discards a pending response on reassignment', async () => {
  let resolve!: (_result: ReturnType<typeof snapshot>) => void;
  vi.mocked(agentteamsApi.getMonitoring).mockReturnValue(new Promise(done => { resolve = done; }));
  const update = mount();
  fireEvent.click(button());
  expect(button()).toBeDisabled();
  update({ ...task, assignedTo: 'other' });
  resolve(snapshot(row));
  expect(await screen.findByText('other')).toBeVisible();
  expect(button()).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByText(/OOMKilled/)).toBeNull();
});

it('offers a retry without exposing upstream errors', async () => {
  vi.mocked(agentteamsApi.getMonitoring).mockRejectedValueOnce(new Error('private details'));
  mount();
  fireEvent.click(button());
  expect(await screen.findByText(/诊断暂不可用/)).toBeVisible();
  expect(screen.queryByText(/private details/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '刷新' }));
  expect(await screen.findByText(/OOMKilled/)).toBeVisible();
});

it('hides diagnostics for unassigned tasks and scoped users', () => {
  const update = mount({ ...task, assignedTo: '' });
  expect(screen.queryByText(/Worker 运行诊断/)).toBeNull();
  useAgentTeamsStore.setState({ userLevel: 2 });
  update(task);
  expect(screen.queryByText(/Worker 运行诊断/)).toBeNull();
  expect(agentteamsApi.getMonitoring).not.toHaveBeenCalled();
});
