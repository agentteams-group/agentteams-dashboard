// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from './route';

const proxy = vi.hoisted(() => vi.fn());
vi.mock('../../../proxy-helper', () => ({ getControllerUrl: () => 'http://controller', proxyToAgentTeams: proxy }));
vi.mock('@/lib/audit-log', () => ({ appendAuditEvent: vi.fn().mockResolvedValue(undefined) }));

const params = Promise.resolve({ id: 'exec-1' });
function request(level: number, query = '?team=team%20one') {
  return new NextRequest(`http://dashboard/api/agentteams/tasks/exec-1/retry-execution${query}`, {
    method: 'POST', body: '{"mainTaskId":"main","generation":1,"reason":"stalled"}',
    headers: { 'x-agentteams-user': 'operator', 'x-agentteams-user-level': String(level) },
  });
}
beforeEach(() => vi.clearAllMocks());

it('forwards the team, original body and pending receipt', async () => {
  const req = request(3);
  proxy.mockResolvedValueOnce(Response.json({ dispatchStatus: 'pending' }, { status: 202 }));
  expect((await POST(req, { params })).status).toBe(202);
  expect(proxy).toHaveBeenCalledWith(req, 'http://controller', '/api/v1/tasks/exec-1/retry-execution?team=team%20one',
    { method: 'POST', forwardBody: true });
});
it('requires management access and an explicit team', async () => {
  expect((await POST(request(2), { params })).status).toBe(403);
  expect((await POST(request(3, ''), { params })).status).toBe(400);
  expect(proxy).not.toHaveBeenCalled();
});
