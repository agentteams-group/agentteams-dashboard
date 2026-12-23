import { expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { DELETE } from './humans/[name]/files/[...path]/route';

const proxy = vi.fn();
vi.mock('./proxy-helper', () => ({
  getControllerUrl: () => 'http://controller:8080',
  proxyToAgentTeams: (...args: unknown[]) => proxy(...args),
}));

it.each([
  ['?emptyDirectory=1&recursive=1', '?emptyDirectory=1'],
  ['?recursive=1', ''],
])('preserves only the empty-folder check for DELETE %s', async (query, expected) => {
  const request = new NextRequest('http://localhost/api/agentteams/humans/alice/files/p%20p%20t/.keep' + query, { method: 'DELETE' });
  await DELETE(request, { params: Promise.resolve({ name: 'alice', path: ['p p t', '.keep'] }) });
  expect(proxy).toHaveBeenLastCalledWith(request, 'http://controller:8080', '/api/v1/humans/alice/files/p%20p%20t/.keep' + expected, {
    method: 'DELETE', forwardRequestHeaders: ['x-file-sha256'], forwardBody: false,
  });
});
