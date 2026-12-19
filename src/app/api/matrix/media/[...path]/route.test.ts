// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from './route';

vi.mock('@/lib/homeserver-allowlist', () => ({
  validateHomeserverUrl: vi.fn(),
  HomeserverValidationError: class extends Error {},
}));

afterEach(() => vi.unstubAllGlobals());

function fetchMedia(range: string, upstream: Response, ifRange?: string) {
  const fetch = vi.fn().mockResolvedValue(upstream);
  vi.stubGlobal('fetch', fetch);
  const headers = new Headers({ Range: range });
  if (ifRange) headers.set('If-Range', ifRange);
  const request = new NextRequest('https://dashboard.test/api/matrix/media/v3/download/matrix.test/clip?homeserver=https://matrix.test', { headers });
  const response = GET(request, { params: Promise.resolve({ path: ['v3', 'download', 'matrix.test', 'clip'] }) });
  return { fetch, response };
}

it.each([
  ['bytes=0-1', 'ab', 'bytes 0-1/6'],
  ['bytes=2-', 'cdef', 'bytes 2-5/6'],
  ['bytes=-2', 'ef', 'bytes 4-5/6'],
  ['bytes=10-', '', 'bytes */6'],
])('serves %s for video when the homeserver ignores the range', async (range, body, contentRange) => {
  const upstream = new Response('abcdef', { headers: { 'Content-Type': 'video/mp4' } });
  const result = fetchMedia(range, upstream);
  const response = await result.response;
  expect(result.fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ headers: { Range: range } }));
  expect(response.status).toBe(body ? 206 : 416);
  expect(response.headers.get('Content-Range')).toBe(contentRange);
  expect(response.headers.get('Accept-Ranges')).toBe('bytes');
  expect(response.headers.get('Content-Length')).toBe(String(body.length));
  expect(await response.text()).toBe(body);
});

it('forwards the upstream partial response and If-Range validator', async () => {
  const upstream = new Response('ab', { status: 206, headers: { 'Content-Range': 'bytes 0-1/6', 'Accept-Ranges': 'bytes' } });
  const result = fetchMedia('bytes=0-1', upstream, '"one"');
  const response = await result.response;
  expect(result.fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
    headers: { Range: 'bytes=0-1', 'If-Range': '"one"' },
  }));
  expect(response.status).toBe(206);
  expect(response.headers.get('Content-Range')).toBe('bytes 0-1/6');
  expect(await response.text()).toBe('ab');
});

it.each([
  ['bytes=0-1', 'video/mp4', '"stale"'],
  ['bytes=0-1', 'application/pdf', undefined],
  ['bytes=0-1,3-4', 'video/mp4', undefined],
])('keeps a full response for %s with %s and If-Range %s', async (range, type, ifRange) => {
  const upstream = new Response('abcdef', { headers: { 'Content-Type': type } });
  const response = await fetchMedia(range, upstream, ifRange).response;
  expect(response.status).toBe(200);
  expect(response.headers.has('Content-Range')).toBe(false);
  expect(await response.text()).toBe('abcdef');
});
