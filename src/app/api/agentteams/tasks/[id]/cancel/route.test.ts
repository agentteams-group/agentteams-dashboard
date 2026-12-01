// @vitest-environment node
import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

const { authorize, proxy } = vi.hoisted(() => ({ authorize: vi.fn(), proxy: vi.fn() }));
vi.mock('@/lib/server-auth', () => ({ enforceLevelOnlyRbac: authorize }));
vi.mock('../../../proxy-helper', () => ({
  getControllerUrl: () => 'http://controller.test',
  proxyToAgentTeams: proxy,
}));

describe('main task cancellation proxy', () => {
  beforeEach(() => vi.resetAllMocks());

  it('forwards the scoped task ID and the original cancellation body', async () => {
    const receipt = NextResponse.json({ projection: 'pending' });
    proxy.mockResolvedValue(receipt);
    const request = new NextRequest('http://dashboard.test/api/agentteams/tasks/t-1/cancel?team=team%20one', {
      method: 'POST', body: '{"reason":"scope changed"}',
    });
    const response = await POST(request, { params: Promise.resolve({ id: 't-1' }) });
    expect(authorize).toHaveBeenCalledWith(request, 'update', 'task-meta', 't-1');
    expect(proxy).toHaveBeenCalledWith(request, 'http://controller.test', '/api/v1/tasks/t-1/cancel?team=team%20one',
      { method: 'POST', forwardBody: true });
    expect(response).toBe(receipt);
  });

  it('returns the authorization denial before contacting the controller', async () => {
    const denied = NextResponse.json({ error: 'denied' }, { status: 403 });
    authorize.mockResolvedValue(denied);
    const request = new NextRequest('http://dashboard.test/api/agentteams/tasks/t-1/cancel', { method: 'POST' });
    expect(await POST(request, { params: Promise.resolve({ id: 't-1' }) })).toBe(denied);
    expect(proxy).not.toHaveBeenCalled();
  });
});
