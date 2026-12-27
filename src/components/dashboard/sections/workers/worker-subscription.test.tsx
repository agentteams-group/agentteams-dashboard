import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { WorkerSubscription } from './worker-subscription';
import type { WorkerResponse } from '@/lib/agentteams-api';

vi.mock('@/lib/matrix-store', () => ({ useMatrixStore: (select: (_s: {userId: string; accessToken: string}) => string) => select({ userId: '@admin:test', accessToken: 'test' }) }));
vi.mock('../chat/secure-input-card', () => ({ SecureInputCard: () => <div>授权卡</div> }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function show(phase: string) {
  render(<QueryClientProvider client={new QueryClient()}>
    <WorkerSubscription worker={{ name: 'dev', phase } as WorkerResponse} provider="chatgpt-worker" />
  </QueryClientProvider>);
}

it('shows startup without issuing a ticket', async () => {
  const fetch = vi.fn(async () => new Response(null, { status: 503 }));
  vi.stubGlobal('fetch', fetch);
  show('Pending');
  await screen.findByText('授权服务启动中');
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('opens one member-bound card only on demand and refreshes when closed', async () => {
  let connected = false;
  const fetch = vi.fn(async (url: string, options: RequestInit) => {
    if (url.endsWith('/native-status/chatgpt-worker/dev/')) return Response.json({ authenticated: connected });
    expect(JSON.parse(String(options.body))).toEqual({ recipient: '@admin:test', provider: 'chatgpt-worker', name: 'dev' });
    return Response.json({ id: 'a'.repeat(32), recipient: '@admin:test' });
  });
  vi.stubGlobal('fetch', fetch);
  show('Running');
  fireEvent.click(await screen.findByText('待授权'));
  await screen.findByText('授权卡');
  expect(fetch).toHaveBeenCalledTimes(2);
  connected = true;
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  await screen.findByText('已连接 · 管理授权');
});
