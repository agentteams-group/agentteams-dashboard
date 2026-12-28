import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { NativeConnections } from './native-connections';

vi.mock('@/hooks/use-agentteams-managers', () => ({ useManagers: () => ({ data: [
  { name: 'same', runtime: 'codex-chatgpt' }, { name: 'unsupported', runtime: 'qwenpaw-chatgpt' },
] }) }));
vi.mock('@/hooks/use-agentteams-workers', () => ({ useWorkers: () => ({ data: [
  { name: 'same', runtime: 'qwenpaw-chatgpt', role: 'team_leader', nativeModel: 'compact', nativeEffort: 'low' },
  { name: 'failed', runtime: 'deepseek-harness-chatgpt' },
  { name: 'asleep', runtime: 'codex-chatgpt', phase: 'Sleeping' },
  { name: 'gateway', runtime: 'codex' }, { name: 'other', runtime: 'qoder' },
] }) }));
vi.mock('@/lib/matrix-store', () => ({ useMatrixStore: (select: (_s: object) => string) =>
  select({ userId: '@test:localhost', accessToken: 'test' }) }));
vi.mock('./subscription-editor', () => ({ SubscriptionEditor: ({ kind }: { kind: string }) => <div>选项 {kind}</div> }));
vi.mock('./chat/secure-input-card', () => ({ SecureInputCard: () => <div>Active ticket</div> }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('groups three services, checks each live binding and isolates same-name tickets', async () => {
  const request = vi.fn(async (url: string, options: RequestInit) => {
    if (options.method === 'POST') {
      expect(JSON.parse(String(options.body))).toEqual({ recipient: '@test:localhost', provider: 'qwenpaw-chatgpt-worker', name: 'same' });
      return Response.json({ recipient: '@test:localhost', id: '1'.repeat(32) });
    }
    if (url.endsWith('/failed/')) return new Response(null, { status: 503 });
    return Response.json({ authenticated: url.endsWith('/qwenpaw-chatgpt-worker/same/') });
  });
  vi.stubGlobal('fetch', request);
  render(<QueryClientProvider client={new QueryClient()}><NativeConnections /></QueryClientProvider>);
  const service = screen.getByLabelText('订阅服务');
  expect(within(service).getAllByRole('option').map(o => o.textContent)).toEqual(['ChatGPT', 'Qoder', 'Google Antigravity']);
  await screen.findByText('已授权 1 / 4');
  expect(request.mock.calls.map(([url]) => url.split('/native-status/')[1].slice(0, -1)).sort()).toEqual([
    'chatgpt-manager/same', 'deepseek-harness-chatgpt-worker/failed', 'qwenpaw-chatgpt-worker/same',
  ]);
  const list = within(screen.getByRole('list', { name: '成员授权状态' }));
  expect(list.getAllByRole('button')[0]).toHaveTextContent('Leader · QwenPaw已授权');
  expect(list.getByText('待授权')).toBeInTheDocument();
  expect(list.getByText('无法查询')).toBeInTheDocument();
  expect(list.getByText('服务未运行')).toBeInTheDocument();
  expect(screen.queryByText(/unsupported|gateway/)).toBeNull();
  fireEvent.click(list.getAllByRole('button')[0]);
  expect(screen.getByText('选项 worker')).toBeInTheDocument();
  expect(screen.getByText('compact · 思考强度 低')).toBeInTheDocument();
  fireEvent.click(screen.getByText('管理授权'));
  await screen.findByText('Active ticket');
  fireEvent.change(service, { target: { value: 'qoder' } });
  expect(screen.getByLabelText('授权成员')).toHaveValue('');
  expect(screen.getByText('other')).toBeInTheDocument();
  expect(screen.queryByText(/same|Active ticket|管理授权/)).toBeNull();
});
