// @vitest-environment node
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

const { authorize, proxy } = vi.hoisted(() => ({ authorize: vi.fn(), proxy: vi.fn() }));
vi.mock('@/lib/server-auth', () => ({ enforceLevelOnlyRbac: authorize }));
vi.mock('../../../proxy-helper', () => ({
  getControllerUrl: () => 'http://controller.test',
  proxyToAgentTeams: proxy,
}));

describe('task review decision', () => {
  const params = Promise.resolve({ id: 'exec-1' });
  const request = new NextRequest('http://dashboard.test/api/agentteams/tasks/exec-1/review-decision', { method: 'POST' });
  beforeEach(() => vi.resetAllMocks());

  it('forwards the authenticated decision to the controller', async () => {
    await POST(request, { params });
    expect(authorize).toHaveBeenCalledWith(request, 'update', 'task-meta', 'exec-1');
    expect(proxy).toHaveBeenCalledWith(request, 'http://controller.test', '/api/v1/tasks/exec-1/review-decision',
      { method: 'POST', forwardBody: true, useChatCredential: true, redirect: 'error' });
  });

  it('stops before forwarding when denied', async () => {
    authorize.mockResolvedValue(new Response(null, { status: 403 }));
    expect((await POST(request, { params })).status).toBe(403);
    expect(proxy).not.toHaveBeenCalled();
  });
});
