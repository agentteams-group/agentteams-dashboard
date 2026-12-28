import { NextRequest } from 'next/server';
import { afterEach, expect, it, vi } from 'vitest';
import { POST } from './route';

vi.mock('@/lib/homeserver-allowlist', () => ({ validateHomeserverUrl: vi.fn() }));

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it.each([
  ['17', '400', 17000],
  ['1', 2300, 2300],
  ['Mon, 28 Dec 2026 00:00:07 GMT', 1000, 7000],
  ['invalid', -1, 30000],
] as const)('returns one rate limit with Retry-After %s and a bounded response shape', async (header, body, wait) => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-28T00:00:00Z'));
  const upstream = vi.fn(async () => Response.json({ retry_after_ms: body, debug: 'private' },
    { status: 429, headers: { 'Retry-After': header } }));
  vi.stubGlobal('fetch', upstream);
  const res = await POST(new NextRequest('http://localhost/api/matrix/login', { method: 'POST',
    body: JSON.stringify({ username: 'user', password: 'example', homeserver: 'https://matrix.test' }) }));
  expect(upstream).toHaveBeenCalledOnce();
  expect(res.status).toBe(429);
  expect(res.headers.get('retry-after')).toBe(String(Math.ceil(wait / 1000)));
  expect(await res.json()).toEqual({ error: 'Matrix 登录频率过高', errcode: 'M_LIMIT_EXCEEDED', retry_after_ms: wait });
});
