// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { GET } from './route';

afterEach(() => { vi.unstubAllGlobals(); });

it('requests only the public template without browser credentials or redirects', async () => {
  const upstream = vi.fn().mockResolvedValue(Response.json({ version: '1.3.0' }));
  vi.stubGlobal('fetch', upstream);
  const res = await GET();
  expect(await res.json()).toEqual({ version: '1.3.0' });
  expect(upstream).toHaveBeenCalledWith('https://agentteams.cloud/skills/development-squad/manifest.json',
    { cache: 'no-store', redirect: 'error', signal: expect.any(AbortSignal) });
});

it('does not return an error page or a partial manifest on upstream failure', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('<html>failure</html>'))
    .mockResolvedValueOnce(new Response('{}', { status: 503 })).mockRejectedValueOnce(new Error('timeout')));
  for (let i = 0; i < 3; i++) expect((await GET()).status).toBe(502);
});
