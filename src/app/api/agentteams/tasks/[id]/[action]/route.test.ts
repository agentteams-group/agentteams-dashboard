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

describe('roomless task lifecycle', () => {
  beforeEach(() => vi.resetAllMocks());

  it.each(['archive', 'unarchive', 'delete'])('forwards %s to the matching scoped operation', async action => {
    const req = new NextRequest(`http://dashboard.test/api/agentteams/tasks/t-1/${action}?team=team%20one`, { method: 'POST' });
    const receipt = NextResponse.json({ id: 't-1' });
    proxy.mockResolvedValue(receipt);
    expect(await POST(req, { params: Promise.resolve({ id: 't-1', action }) })).toBe(receipt);
    expect(authorize).toHaveBeenCalledWith(req, 'update', 'task-meta', 't-1');
    expect(proxy).toHaveBeenCalledWith(req, 'http://controller.test', `/api/v1/tasks/t-1/${action}?team=team%20one`,
      { method: 'POST', forwardBody: true });
  });

  it('does not proxy other actions', async () => {
    const req = new NextRequest('http://dashboard.test/api/agentteams/tasks/t-1/other', { method: 'POST' });
    expect((await POST(req, { params: Promise.resolve({ id: 't-1', action: 'other' }) })).status).toBe(404);
    expect(proxy).not.toHaveBeenCalled();
  });
});
