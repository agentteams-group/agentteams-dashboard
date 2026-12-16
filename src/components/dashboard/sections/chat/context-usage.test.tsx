import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ContextUsage, usageTone } from './context-usage';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const agent = { id: '@dev:s', name: 'dev', label: '开发助手', turn: 'first' };
const other = { id: '@test:s', name: 'test', label: '测试助手', turn: 'other' };
function view(client: QueryClient, agents = [agent], room = '!r:s') {
  return <QueryClientProvider client={client}>
    <TooltipProvider delayDuration={300}>
      <ContextUsage key={room} room={room} user="@me:s" token="token" group={agents.length > 1} agents={agents} />
    </TooltipProvider>
  </QueryClientProvider>;
}
const reply = (used: number, status = 'ready') => Response.json({ status, used_tokens: used, window_tokens: 100 });

it('applies thresholds before rounding', () => {
  expect([0, 49.99, 50, 64.99, 65, 79.99, 80, 101].map(usageTone)).toEqual([
    'green', 'green', 'yellow', 'yellow', 'orange', 'orange', 'red', 'red',
  ]);
});

it('shows cached usage on hover and replaces the hint with the panel on click', async () => {
  const request = vi.fn(async () => reply(21));
  vi.stubGlobal('fetch', request);
  render(view(new QueryClient()));
  const trigger = await screen.findByRole('button', { name: /上下文用量 21%/ });
  expect(trigger).not.toHaveAttribute('title');
  fireEvent.pointerMove(trigger, { pointerType: 'mouse' });
  expect(await screen.findByRole('tooltip')).toHaveTextContent('上下文用量 21% · 21 / 100 Token');
  fireEvent.click(trigger);
  expect(await screen.findByRole('dialog')).toBeVisible();
  expect(screen.queryByRole('tooltip')).toBeNull();
  const ring = screen.getByRole('img', { name: /21%/ });
  expect(ring).not.toHaveAttribute('title');
  fireEvent.pointerMove(ring, { pointerType: 'mouse' });
  expect(await screen.findByRole('tooltip')).toHaveTextContent('21% · 21 / 100 Token');
  fireEvent.pointerLeave(ring, { pointerType: 'mouse' });
  expect(screen.queryByRole('tooltip')).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
});

it('shows the largest usage without an inline number and targets only the confirmed agent', async () => {
  const fetch = vi.fn(async (url: string, init: RequestInit) =>
    init.method === 'POST' ? reply(15) : reply(url.includes('test') ? 84 : 24));
  vi.stubGlobal('fetch', fetch);
  render(view(new QueryClient(), [agent, other]));
  const trigger = await screen.findByRole('button', { name: /测试助手.*84%/ });
  expect(trigger.textContent).toBe('');
  expect(trigger.querySelector('g[fill]')).toBeTruthy();
  expect(fetch.mock.calls[0][1].headers).toMatchObject({ Authorization: 'Bearer token' });
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole('button', { name: '测试助手 · 优化上下文' }));
  expect(fetch.mock.calls.some(([,init]) => init.method === 'POST')).toBe(false);
  expect(screen.getByText(/摘要可能省略/)).toBeVisible();
  expect(screen.getByText(/预计用时几秒到几十秒/)).toBeVisible();
  fireEvent.click(screen.getByText('确认优化'));
  await screen.findByRole('button', { name: /开发助手.*24%/ });
  expect(fetch).toHaveBeenCalledWith('/api/agentteams/chat/context/compact/', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ room_id: '!r:s', agent_id: other.id }),
  }));
});

it('queues when busy, permits cancellation and never retargets a confirmation across rooms', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => reply(56, url.endsWith('/compact/') ? 'queued' : 'busy')));
  const client = new QueryClient();
  const { rerender } = render(view(client));
  const trigger = await screen.findByRole('button', { name: /上下文用量.*56%/ });
  expect(trigger.querySelector('g[fill]')).toBeNull();
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole('button', { name: /排队优化/ }));
  expect(screen.getByText(/本轮结束后开始/)).toBeVisible();
  fireEvent.click(screen.getByText('确认排队'));
  fireEvent.click(await screen.findByText('取消排队'));
  fireEvent.click(await screen.findByRole('button', { name: /排队优化/ }));
  rerender(view(client, [other], '!new:s'));
  await waitFor(() => expect(screen.queryByText('确认排队')).not.toBeInTheDocument());
  expect(fetch).toHaveBeenCalledWith('/api/agentteams/chat/context/cancel/', expect.objectContaining({ method: 'POST' }));
});

it('keeps unknown windows neutral and does not offer unsupported actions', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ status: 'unsupported' })));
  render(view(new QueryClient()));
  fireEvent.click(screen.getByRole('button', { name: /上下文用量/ }));
  expect(await screen.findByText('不支持优化')).toBeVisible();
  expect(screen.queryByRole('button', {name:/优化上下文/})).not.toBeInTheDocument();
});

it('shows read-only usage and never offers a mutation', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({
    status: 'ready', used_tokens: 70, window_tokens: 100, read_only: true,
  })));
  render(view(new QueryClient()));
  fireEvent.click(await screen.findByRole('button', { name: /上下文用量.*70%/ }));
  expect(await screen.findByText('只读')).toBeVisible();
  expect(screen.queryByRole('button', { name: /优化上下文/ })).not.toBeInTheDocument();
});

it('tracks an optimization through the next reply and exposes failures for retry', async () => {
  const request = vi.fn()
    .mockResolvedValueOnce(reply(82, 'busy'))
    .mockResolvedValueOnce(reply(82, 'queued'))
    .mockResolvedValueOnce(reply(83, 'compacting'))
    .mockResolvedValueOnce(reply(82, 'failed'));
  vi.stubGlobal('fetch', request);
  const client = new QueryClient();
  const { rerender } = render(view(client));
  fireEvent.click(await screen.findByRole('button', { name: /上下文用量.*82%/ }));
  fireEvent.click(await screen.findByRole('button', { name: /排队优化/ }));
  fireEvent.click(screen.getByText('确认排队'));
  await screen.findByText('取消排队');
  expect(screen.getByText(/本轮结束后开始/)).toBeVisible();
  rerender(view(client, [{ ...agent, turn: 'second' }]));
  expect(await screen.findByText('优化中')).toBeVisible();
  expect(screen.queryByText(/本轮结束后开始/)).not.toBeInTheDocument();
  expect(screen.getByText(/预计用时几秒到几十秒/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '刷新用量' }));
  expect(await screen.findByText('优化失败')).toBeVisible();
  expect(screen.queryByText(/预计用时/)).not.toBeInTheDocument();
  expect(await screen.findByRole('button', { name: /重试优化/ })).toBeEnabled();
});

it('does not let a read-only viewer cancel an agent queue', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ status: 'queued', read_only: true })));
  render(view(new QueryClient()));
  fireEvent.click(await screen.findByRole('button', { name: '优化已排队' }));
  expect(await screen.findByText('只读')).toBeVisible();
  expect(screen.queryByText('取消排队')).not.toBeInTheDocument();
});

it.each(['compacting', 'failed', 'unavailable', 'queued'])('does not claim cancellation after a %s response', async status => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(reply(50, 'queued')).mockResolvedValueOnce(reply(50, status)));
  render(view(new QueryClient()));
  fireEvent.click(await screen.findByRole('button', { name: '优化已排队' }));
  fireEvent.click(await screen.findByText('取消排队'));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.getByRole('button', { name: '刷新用量' })).toBeEnabled());
  expect(screen.queryByText('已取消排队')).not.toBeInTheDocument();
});

it('shows no usage for an idle agent and rechecks only the completed turn once', async () => {
  const request = vi.fn(async (url: string) =>
    url.includes('dev') && request.mock.calls.length > 2 ? reply(31) : Response.json({ status: 'unavailable' }));
  vi.stubGlobal('fetch', request);
  render(view(new QueryClient(), [agent, { ...other, turn: '' }]));
  fireEvent.click(await screen.findByRole('button', { name: /上下文用量/ }));
  expect(await screen.findAllByText('暂无用量')).toHaveLength(2);
  await waitFor(() => expect(screen.getByRole('img', { name: /31%/ })).toBeInTheDocument(), { timeout: 2500 });
  expect(request).toHaveBeenCalledTimes(3);
});

it('shows zero against the reported window without offering compaction', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ status: 'unavailable', used_tokens: 0, window_tokens: 258400 })));
  render(view(new QueryClient(), [{ ...agent, turn: '' }]));
  fireEvent.click(await screen.findByRole('button', { name: /上下文用量 0%/ }));
  expect(await screen.findByText('0 / 258,400')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /优化上下文/ })).toBeNull();
});
