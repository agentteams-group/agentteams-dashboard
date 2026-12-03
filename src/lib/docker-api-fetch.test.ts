import { afterEach, describe, expect, it, vi } from 'vitest';
import { dockerApiFetch } from './docker-api-fetch';

const endpoint = 'http://controller:8080/docker/v1.41/containers/worker/logs?tail=3';

afterEach(() => vi.unstubAllGlobals());

describe('dockerApiFetch', () => {
  it('retries a rejected request at the daemon minimum and preserves its options', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('client version 1.41 is too old', { status: 400 }))
      .mockResolvedValueOnce(Response.json({ MinAPIVersion: '1.44', ApiVersion: '1.52' }))
      .mockResolvedValueOnce(new Response('ok'));
    vi.stubGlobal('fetch', fetchMock);
    const init = { method: 'POST', headers: { Authorization: 'Bearer token' }, body: '{}' };
    expect(await (await dockerApiFetch(endpoint, init)).text()).toBe('ok');
    expect(fetchMock).toHaveBeenNthCalledWith(2, 'http://controller:8080/docker/version', expect.objectContaining({
      method: 'GET',
      headers: init.headers,
    }));
    expect(fetchMock).toHaveBeenNthCalledWith(3, 'http://controller:8080/docker/v1.44/containers/worker/logs?tail=3', init);
  });

  it('negotiates for HEAD responses, which have no error body', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 400 }))
      .mockResolvedValueOnce(Response.json({ MinAPIVersion: '1.44', ApiVersion: '1.52' }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    expect((await dockerApiFetch(endpoint, { method: 'HEAD' })).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not retry an unrelated 400 or successful request', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('invalid argument', { status: 400 }))
      .mockResolvedValueOnce(new Response('ok'));
    vi.stubGlobal('fetch', fetchMock);
    expect((await dockerApiFetch(endpoint, {})).status).toBe(400);
    expect((await dockerApiFetch(endpoint, {})).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('returns the original response if version discovery fails or is invalid', async () => {
    for (const versionResponse of [
      new Response('unauthorized', { status: 401 }),
      Response.json({ MinAPIVersion: '1.60', ApiVersion: '1.52' }),
      Response.json({ MinAPIVersion: '../bad', ApiVersion: '1.52' }),
    ]) {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(new Response('client version 1.41 is too old', { status: 400 }))
        .mockResolvedValueOnce(versionResponse);
      vi.stubGlobal('fetch', fetchMock);
      const result = await dockerApiFetch(endpoint, {});
      expect(result.status).toBe(400);
      expect(await result.text()).toBe('client version 1.41 is too old');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    }
  });
});
