// @vitest-environment node
import { NextRequest, NextResponse } from 'next/server';
import { expect, it, vi } from 'vitest';
import { readServerIdentity } from '@/lib/server-auth';
import { proxyToAgentTeams } from '../../../proxy-helper';
import { GET, POST } from './route';

vi.mock('@/lib/server-auth', () => ({ readServerIdentity: vi.fn(() => ({ name: 'a', level: 2 })) }));
vi.mock('../../../proxy-helper', () => ({
  getControllerUrl: () => 'https://controller',
  proxyToAgentTeams: vi.fn(async () => NextResponse.json({ status: 'ready' })),
}));
const url = 'https://dashboard/api/agentteams/chat/context/';
const ids = { room_id: '!r:s', agent_id: '@a:s' };
const params = (...action: string[]) => ({ params: Promise.resolve({ action }) });

it('preserves Matrix session scope, query encoding and no-store responses', async () => {
  const query = '?' + new URLSearchParams(ids);
  const req = new NextRequest(url + query);
  expect((await GET(req, params())).headers.get('Cache-Control')).toBe('no-store');
  expect(proxyToAgentTeams).toHaveBeenCalledWith(req, 'https://controller', '/api/v1/chat/context' + query,
    expect.objectContaining({ useChatCredential: true, redirect: 'error' }));
  for (const action of ['compact', 'cancel']) {
    const post = new NextRequest(url + action, { method: 'POST', body: JSON.stringify(ids) });
    await POST(post, params(action));
    expect(proxyToAgentTeams).toHaveBeenCalledWith(post, 'https://controller', '/api/v1/chat/context/' + action,
      expect.objectContaining({ useChatCredential: true, redirect: 'error' }));
  }
});

it('does not forward anonymous requests, destination overrides or invalid actions', async () => {
  vi.mocked(proxyToAgentTeams).mockClear();
  vi.mocked(readServerIdentity).mockReturnValueOnce(null);
  expect((await GET(new NextRequest(url), params())).status).toBe(401);
  expect((await GET(new NextRequest(url + '?controllerUrl=http://localhost'), params())).status).toBe(400);
  expect((await GET(new NextRequest(url), params('compact'))).status).toBe(400);
  expect((await POST(new NextRequest(url, { method: 'POST' }), params('compact', 'x'))).status).toBe(400);
  expect(proxyToAgentTeams).not.toHaveBeenCalled();
});
