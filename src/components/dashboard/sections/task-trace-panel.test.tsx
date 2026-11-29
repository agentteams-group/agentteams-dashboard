import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { TaskTracePanel } from './task-trace-panel';
import type { TaskTraceAgentSummary, TaskTraceOverview } from '@/lib/task-tracing';

const agent = (name: string, tokens: number): TaskTraceAgentSummary => ({
  agent: name, tokens, traces: 1, model_calls: 1, tool_calls: 2, error_spans: 0, failed_tools: 0,
});
const overview: TaskTraceOverview = {
  task_id: 'main', team_id: 'team', as_of: '2026-11-29T10:56:00Z', agents: [agent('developer', 100), agent('tester', 40)],
  total: agent('', 140), metrics_available: true, scope_partial: false,
};
const step = { id: 'span1', traceId: 'trace1', name: 'model.call', type: 'GENERATION', startTime: '2026-11-29T10:55:00Z', tokens: 12 };

function start(data = overview) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><TaskTracePanel overview={data} /></QueryClientProvider>);
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('shows summary only, fetches one Agent page on click, and opens one body on demand', async () => {
  const logged: URLSearchParams[] = [];
  const fetcher = vi.fn(async (request: string) => {
    const query = new URL(request, 'https://dashboard.test').searchParams;
    logged.push(query);
    if (query.get('view') === 'span') return Response.json({ ...step, input: 'this is the selected body' });
    return Response.json({ agent: query.get('agent'), page: Number(query.get('page')), total_pages: 2, trace_page: 1, trace_pages: 1, steps: [step] });
  });
  vi.stubGlobal('fetch', fetcher);
  start();
  expect(screen.getByLabelText('任务执行概要')).toBeTruthy();
  expect(screen.getByText('140')).toBeTruthy();
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '查看 developer 的 Trace' }));
  const action = await screen.findByRole('button', { name: '查看步骤 model.call' });
  expect(logged.map(p => [p.get('view'), p.get('agent'), p.get('page')])).toEqual([['timeline', 'developer', '1']]);
  expect(screen.queryByText(/selected body/)).toBeNull();
  fireEvent.click(action);
  expect(await within(await screen.findByRole('dialog')).findByText(/selected body/)).toBeTruthy();
  expect(logged[1].get('view')).toBe('span');
  expect(logged[1].get('trace_id')).toBe('trace1');
  expect(logged[1].get('span_id')).toBe('span1');
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: '下一页' }));
  await waitFor(() => expect(logged.at(-1)?.get('page')).toBe('2'));
  fireEvent.click(screen.getByRole('button', { name: '查看 tester 的 Trace' }));
  await waitFor(() => expect(logged.at(-1)?.get('agent')).toBe('tester'));
  expect(logged.at(-1)?.get('page')).toBe('1');
});

it('shows Agent access without pretending unavailable aggregate values are zero', () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  start({ ...overview, metrics_available: false });
  expect(screen.getByText('统计暂不可用，仍可打开 Agent 时间线。')).toBeTruthy();
  expect(screen.getByRole('button', { name: '查看 tester 的 Trace' })).toBeTruthy();
  expect(screen.queryByText('140')).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
});
