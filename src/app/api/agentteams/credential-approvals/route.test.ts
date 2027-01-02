// @vitest-environment node
import { NextRequest, NextResponse } from 'next/server';
import { expect, it, vi } from 'vitest';
import { readServerIdentity } from '@/lib/server-auth';
import { proxyToAgentTeams } from '../proxy-helper';
import { GET, POST } from './route';

vi.mock('@/lib/server-auth', () => ({ readServerIdentity: vi.fn(() => ({ name: 'admin', level: 3 })) }));
vi.mock('../proxy-helper', () => ({
  getControllerUrl: () => 'http://controller',
  proxyToAgentTeams: vi.fn(async () => NextResponse.json([])),
}));
const api = 'https://dashboard/api/agentteams/credential-approvals';
it('only forwards fixed approval routes with the human credential', async () => {
  const req = new NextRequest(api + '?worker=demo');
  expect((await GET(req)).headers.get('cache-control')).toBe('no-store');
  expect(proxyToAgentTeams).toHaveBeenCalledWith(req, 'http://controller', '/api/v1/credential-approvals?worker=demo',
    expect.objectContaining({ useChatCredential: true, redirect: 'error' }));
  const post = new NextRequest(api, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  expect((await POST(post)).status).toBe(200);
});
it('rejects target overrides, cross-site changes and non-admin sessions', async () => {
  vi.mocked(proxyToAgentTeams).mockClear();
  expect((await GET(new NextRequest(api + '?controllerUrl=http://localhost'))).status).toBe(400);
  expect((await POST(new NextRequest(api, { method: 'POST', headers: {
    'content-type': 'application/json', 'sec-fetch-site': 'cross-site',
  } }))).status).toBe(400);
  vi.mocked(readServerIdentity).mockReturnValueOnce({ name: 'other', level: 2 });
  expect((await GET(new NextRequest(api))).status).toBe(403);
  vi.mocked(readServerIdentity).mockReturnValueOnce(null);
  expect((await GET(new NextRequest(api))).status).toBe(401);
  expect(proxyToAgentTeams).not.toHaveBeenCalled();
});
