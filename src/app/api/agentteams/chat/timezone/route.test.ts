// @vitest-environment node
import { NextRequest, NextResponse } from 'next/server';
import { expect, it, vi } from 'vitest';
import { readServerIdentity } from '@/lib/server-auth';
import { proxyToAgentTeams } from '../../proxy-helper';
import { GET, PUT } from './route';

vi.mock('@/lib/server-auth', () => ({ readServerIdentity: vi.fn(() => ({ name: 'a', level: 2 })) }));
vi.mock('../../proxy-helper', () => ({
  getControllerUrl: () => 'https://controller',
  proxyToAgentTeams: vi.fn(async () => NextResponse.json({ timezone: 'UTC' })),
}));

it('uses the chat identity and never proxies another sender', async () => {
  const url = 'https://dashboard/api/agentteams/chat/timezone/';
  vi.mocked(readServerIdentity).mockReturnValueOnce(null);
  expect((await GET(new NextRequest(url))).status).toBe(401);
  expect((await GET(new NextRequest(url + '?sender=b'))).status).toBe(400);
  expect(proxyToAgentTeams).not.toHaveBeenCalled();
  const request = new NextRequest(url, { method: 'PUT', body: '{"timezone":"UTC"}' });
  expect((await PUT(request)).headers.get('Cache-Control')).toBe('no-store');
  expect(proxyToAgentTeams).toHaveBeenCalledWith(request, 'https://controller', '/api/v1/chat/timezone',
    { useChatCredential: true, redirect: 'error' });
});
