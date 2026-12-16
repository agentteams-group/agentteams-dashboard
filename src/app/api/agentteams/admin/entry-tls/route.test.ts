// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { SESSION_COOKIE_NAME, __resetSessionStoreForTests, createSession } from '@/lib/dashboard-session';
import { GET, POST } from './route';

const { proxy } = vi.hoisted(() => ({ proxy: vi.fn() }));
vi.mock('../../proxy-helper', () => ({
  getControllerUrl: () => 'http://controller:8090',
  proxyToAgentTeams: proxy,
}));

function request(level: 1 | 2 | null, options: { post?: boolean; query?: string; site?: string } = {}) {
  const { post, query = '', site } = options;
  const headers = new Headers();
  if (level) {
    const credential = level === 1 ? { kind: 'sa' as const } : { kind: 'matrix' as const, token: 'test-matrix-token' };
    const { cookieValue } = createSession({ user: 'admin', crLevel: level, credential });
    headers.set('cookie', `${SESSION_COOKIE_NAME}=${cookieValue}`);
  }
  if (site) headers.set('sec-fetch-site', site);
  if (post) headers.set("origin", "https://dashboard.test");
  return new NextRequest(`http://dashboard.test/api/agentteams/admin/entry-tls${query}`, {
    headers,
    method: post ? 'POST' : 'GET',
    ...(post && { body: '{"domain":"teams.test","generate":true}' }),
  });
}

beforeEach(() => {
  __resetSessionStoreForTests();
  vi.stubEnv('DASHBOARD_SESSION_SECRET', 'ab'.repeat(32));
  proxy.mockReset();
  proxy.mockImplementation(async () => Response.json({ changed: true }));
});

afterEach(() => {
  __resetSessionStoreForTests();
  vi.unstubAllEnvs();
});

it('requires an administrator session', async () => {
  expect((await GET(request(null))).status).toBe(403);
  expect((await POST(request(2, { post: true }))).status).toBe(403);
  expect(proxy).not.toHaveBeenCalled();
});

it('rejects controller overrides and cross-site submissions', async () => {
  expect((await POST(request(1, { post: true, query: '?controllerUrl=http://override.local' }))).status).toBe(400);
  expect((await POST(request(1, { post: true, site: 'cross-site' }))).status).toBe(400);
  expect((await POST(request(1, { post: true, site: 'same-site' }))).status).toBe(400);
  expect(proxy).not.toHaveBeenCalled();
});

it('forwards the certificate update only to the configured Controller endpoint', async () => {
  const input = request(1, { post: true, site: 'same-origin' });
  const result = await POST(input);
  expect(proxy).toHaveBeenCalledWith(input, 'http://controller:8090', '/api/v1/admin/entry-tls', {
    forwardBody: true, redirect: 'manual',
  });
  expect(result.headers.get('cache-control')).toBe('no-store');
  expect(await result.json()).toEqual({ changed: true });
});

it('blocks insecure remote origins before forwarding sensitive material', async () => {
  const input = request(1, { post: true, site: 'same-origin' });
  input.headers.set('origin', 'http://dashboard.test');
  expect((await POST(input)).status).toBe(400);
  expect(proxy).not.toHaveBeenCalled();
});
