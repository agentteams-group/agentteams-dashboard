// @vitest-environment node
import { NextRequest, NextResponse } from 'next/server';
import { expect, it, vi } from 'vitest';
import { readServerIdentity } from '@/lib/server-auth';
import { proxyToAgentTeams } from '../../proxy-helper';
import { GET, POST } from './route';

vi.mock('@/lib/server-auth', () => ({ readServerIdentity: vi.fn(() => ({ name: 'alice', level: 3 })) }));
vi.mock('../../proxy-helper', () => ({
  getControllerUrl: () => 'https://controller',
  proxyToAgentTeams: vi.fn(async () => NextResponse.json({ status: 'saved' })),
}));

const id = '1'.repeat(32);
const context = (...path: string[]) => ({ params: Promise.resolve({ path }) });

it('forwards a sealed submission with the human credential and disables caching', async () => {
  const req = new NextRequest('https://dashboard/api/agentteams/secure-inputs/' + id + '/submit/', {
    method: 'POST', body: JSON.stringify({ ciphertext: 'opaque' }),
  });
  const res = await POST(req, context(id, 'submit'));
  expect(res.headers.get('Cache-Control')).toBe('no-store');
  expect(proxyToAgentTeams).toHaveBeenCalledWith(req, 'https://controller', '/api/v1/secure-inputs/' + id + '/submit',
    expect.objectContaining({ useChatCredential: true, redirect: 'error' }));
});

it('refuses target overrides, unsupported paths and anonymous access', async () => {
  vi.mocked(proxyToAgentTeams).mockClear();
  const url = 'https://dashboard/api/agentteams/secure-inputs/' + id;
  expect((await GET(new NextRequest(url + '?controllerUrl=http://localhost'), context(id))).status).toBe(400);
  expect((await POST(new NextRequest(url, { method: 'POST' }), context(id, 'save'))).status).toBe(400);
  vi.mocked(readServerIdentity).mockReturnValueOnce(null);
  expect((await GET(new NextRequest(url), context(id))).status).toBe(401);
  expect(proxyToAgentTeams).not.toHaveBeenCalled();
});
