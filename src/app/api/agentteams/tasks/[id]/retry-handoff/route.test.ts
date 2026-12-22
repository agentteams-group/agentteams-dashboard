// @vitest-environment node
import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET, POST } from './route';

const { authorize, proxy } = vi.hoisted(() => ({ authorize: vi.fn(), proxy: vi.fn() }));
vi.mock('@/lib/server-auth', () => ({ enforceLevelOnlyRbac: authorize }));
vi.mock('../../../proxy-helper', () => ({
  getControllerUrl: () => 'http://controller.test',
  proxyToAgentTeams: proxy,
}));

describe('failed handoff proxy', () => {
  const params = Promise.resolve({ id: 't-1' });
  const url = 'http://dashboard.test/api/agentteams/tasks/t-1/retry-handoff?team=team%20one';
  beforeEach(() => vi.resetAllMocks());

  it('loads the caller-scoped task with its handoff receipt', async () => {
    const request = new NextRequest(url);
    await GET(request, { params });
    expect(authorize).toHaveBeenCalledWith(request, 'view', 'task-meta', 't-1');
    expect(proxy).toHaveBeenCalledWith(request, 'http://controller.test', '/api/v1/tasks/t-1?team=team%20one',
      { method: 'GET', forwardBody: false });
  });

  it('passes the failed attempt and Team to the recovery action', async () => {
    const request = new NextRequest(url, { method: 'POST', body: '{"nativeId":"matrix:$failed"}' });
    await POST(request, { params });
    expect(authorize).toHaveBeenCalledWith(request, 'update', 'task-meta', 't-1');
    expect(proxy).toHaveBeenCalledWith(request, 'http://controller.test', '/api/v1/tasks/t-1/retry-handoff?team=team%20one',
      { method: 'POST', forwardBody: true });
  });

  it('does not call the Controller after an authorization denial', async () => {
    const denial = NextResponse.json({ error: 'denied' }, { status: 403 });
    authorize.mockResolvedValue(denial);
    expect(await POST(new NextRequest(url, { method: 'POST' }), { params })).toBe(denial);
    expect(proxy).not.toHaveBeenCalled();
  });
});
