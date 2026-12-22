import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { WorkerTable } from './worker-table';
import type { WorkerResponse } from '@/lib/agentteams-api';

// The A17 session indicator now derives from the polled worker list
// (heartbeat-first); these component tests stay store-driven, so the worker
// poll is stubbed empty (typing / last-message fallback unchanged).
vi.mock('@/hooks/use-agentteams-workers', () => ({
  useWorkers: () => ({ data: [] }),
}));


function makeWorker(overrides: Partial<WorkerResponse> = {}): WorkerResponse {
  return {
    name: 'worker-a',
    phase: 'Running',
    state: 'Running',
    containerManaged: true,
    model: 'gpt-5',
    runtime: 'qwenpaw',
    image: 'img:latest',
    containerState: 'running',
    matrixUserID: '@worker-a:server',
    roomID: '!room:server',
    message: '',
    team: 'team-alpha',
    role: 'member',
    ...overrides,
  };
}

const noop = () => {};

afterEach(cleanup);

describe('WorkerTable', () => {
  it('opens chat when onOpenChat is supplied and worker has roomID', () => {
    const onOpenChat = vi.fn();
    render(
      <TooltipProvider>
        <WorkerTable
          workers={[makeWorker()]}
          selectedWorkers={new Set()}
          onToggleSelect={noop}
          onView={noop}
          onEdit={noop}
          onOpenChat={onOpenChat}
          onWake={noop}
          onSleep={noop}
          onEnsureReady={noop}
          onDelete={noop}
          isActionPending={false}
          deletingWorkerNames={new Set()}
        />
      </TooltipProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: '打开 worker-a 聊天' }));
    expect(onOpenChat).toHaveBeenCalledTimes(1);
  });

  it('disables open chat when the worker has no roomID', () => {
    render(
      <TooltipProvider>
        <WorkerTable
          workers={[makeWorker({ roomID: '' })]}
          selectedWorkers={new Set()}
          onToggleSelect={noop}
          onView={noop}
          onEdit={noop}
          onOpenChat={vi.fn()}
          onWake={noop}
          onSleep={noop}
          onEnsureReady={noop}
          onDelete={noop}
          isActionPending={false}
          deletingWorkerNames={new Set()}
        />
      </TooltipProvider>,
    );
    expect(screen.getByRole('button', { name: '打开 worker-a 聊天' })).toBeDisabled();
  });

  it('shows an upgrade action for leftover CoPaw workers', () => {
    const onUpgradeToQwenPaw = vi.fn();
    render(
      <TooltipProvider>
        <WorkerTable
          workers={[makeWorker({ runtime: 'copaw' })]}
          selectedWorkers={new Set()}
          onToggleSelect={noop}
          onView={noop}
          onEdit={noop}
          onWake={noop}
          onSleep={noop}
          onEnsureReady={noop}
          onUpgradeToQwenPaw={onUpgradeToQwenPaw}
          onDelete={noop}
          isActionPending={false}
          deletingWorkerNames={new Set()}
        />
      </TooltipProvider>,
    );
    fireEvent.pointerDown(screen.getByRole('button', { name: 'worker-a 更多操作' }), { button: 0, ctrlKey: false });
    fireEvent.click(screen.getByRole('menuitem', { name: '升级到 QwenPaw' }));
    expect(onUpgradeToQwenPaw).toHaveBeenCalledTimes(1);
  });
});

it('follows observed update, failure and recovery without treating desired Running as success', () => {
  const table = (worker: WorkerResponse) => (
    <TooltipProvider>
      <WorkerTable workers={[worker]} selectedWorkers={new Set()} onToggleSelect={noop}
        onView={noop} onEdit={noop} onWake={noop} onSleep={noop} onEnsureReady={noop}
        onDelete={noop} isActionPending={false} deletingWorkerNames={new Set()} />
    </TooltipProvider>
  );
  const view = render(table(makeWorker({ updating: true })));
  expect(screen.getByText('更新中')).toBeInTheDocument();
  view.rerender(table(makeWorker({ phase: 'Failed', containerState: 'create_failed', retrying: true,
    message: 'create container: docker image pull example/worker:v2 failed (status 404)' })));
  expect(screen.getByText(/启动失败.*镜像拉取失败.*重试中/)).toBeInTheDocument();
  expect(screen.queryByText('运行中')).not.toBeInTheDocument();
  view.rerender(table(makeWorker()));
  expect(screen.getByText('运行中')).toBeInTheDocument();
  expect(screen.queryByText(/重试中/)).not.toBeInTheDocument();
});
