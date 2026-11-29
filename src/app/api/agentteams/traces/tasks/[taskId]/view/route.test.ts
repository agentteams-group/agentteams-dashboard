import { expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { observabilityController } from '@/lib/observability-controller';
import { GET } from './route';

vi.mock('@/lib/observability-controller', () => ({
  observabilityController: vi.fn(async () => Response.json({})),
}));

it('requires a signed-in identity and forwards only supported selection keys', async () => {
  const ctx = { params: Promise.resolve({ taskId: 'task-a' }) };
  expect((await GET(new NextRequest('http://localhost/api/agentteams/traces/tasks/task-a/view'), ctx)).status).toBe(401);
  const request = new NextRequest('http://localhost/api/agentteams/traces/tasks/task-a/view?view=timeline&team=own&agent=a&page=2&controllerUrl=http://untrusted', {
    headers: { 'x-agentteams-user': 'alice' },
  });
  await GET(request, ctx);
  expect(observabilityController).toHaveBeenCalledWith(request, '/api/v1/tasks/task-a/trace-view?team=own&view=timeline&agent=a&page=2', 'GET', undefined, 90000);
});
