// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cachedOriginal, rememberOriginal } from './chat-originals';
import { fetchOriginal } from './chat-media-client';

vi.mock('./matrix-store', () => ({ useMatrixStore: { getState: () => ({
  isLoggedIn: true, historySession: 'session', homeserver: 'server', userId: 'alice', deviceId: 'phone',
}) } }));
vi.mock('./chat-originals', () => ({ cachedOriginal: vi.fn(), rememberOriginal: vi.fn() }));
const url = '/dashboard/api/matrix/media/v3/download/server/media/?homeserver=server';
beforeEach(() => {
  vi.stubGlobal('location', { origin: 'https://chat.example' });
  vi.stubGlobal('indexedDB', {});
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => { vi.unstubAllGlobals(); vi.resetAllMocks(); });

it('uses the same original for preview and explicit download offline', async () => {
  vi.mocked(cachedOriginal).mockResolvedValue(new Blob(['complete']));
  expect(await (await fetchOriginal(url)).text()).toBe('complete');
  expect(await (await fetchOriginal(url + '&download=true')).text()).toBe('complete');
  expect(vi.mocked(cachedOriginal).mock.calls[0]).toEqual(vi.mocked(cachedOriginal).mock.calls[1]);
  expect(fetch).not.toHaveBeenCalled();
});

it('only writes once the complete body was read', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(new Response('full'));
  const response = await fetchOriginal(url);
  expect(rememberOriginal).not.toHaveBeenCalled();
  expect(await response.text()).toBe('full');
  expect(await vi.mocked(rememberOriginal).mock.calls[0][1].text()).toBe('full');
});

it('keeps range responses, cancelled previews and mutable paths out of storage', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(new Response('part', { status: 206 }))
    .mockResolvedValueOnce(new Response('cancelled')).mockResolvedValueOnce(new Response('team'));
  await (await fetchOriginal(url)).text();
  await (await fetchOriginal(url)).body?.cancel();
  await (await fetchOriginal('/api/team/files/report')).text();
  expect(rememberOriginal).not.toHaveBeenCalled();
  expect(cachedOriginal).toHaveBeenCalledTimes(2);
});
