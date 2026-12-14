// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { GET } from './route';

afterEach(() => vi.unstubAllGlobals());

it('uses only published directories and keeps valid siblings in catalog order', async () => {
  const upstream = vi.fn()
    .mockResolvedValueOnce(Response.json({ version: 1, squads: ['docs-squad', '../other', 'bad-squad', 'docs-squad', 'empty-squad'] }))
    .mockResolvedValueOnce(Response.json({
      version: '1.4.0', team: { name: 'docs' },
      form: { title: '文档', description: '部署文档小队', submitLabel: '部署', fields: [{ key: 'name', label: '小队' }] },
      agents: [{ role: 'leader', title: '主编', runtime: 'codex' }],
      skills: [{ role: 'leader', name: 'docs-leader', path: 'v1/docs-leader/SKILL.md' }], mcps: [],
    }))
    .mockResolvedValueOnce(new Response('missing', { status: 404 }))
    .mockResolvedValueOnce(Response.json({}));
  vi.stubGlobal('fetch', upstream);
  const result = await (await GET()).json();
  expect(result).toMatchObject([{ id: 'docs-squad', form: { title: '文档' } }]);
  expect(upstream.mock.calls.map(([url]) => url)).toEqual(['squads.json','docs-squad/manifest.json','bad-squad/manifest.json','empty-squad/manifest.json'].map(p => 'https://agentteams.cloud/skills/' + p));
  for (const [, init] of upstream.mock.calls) expect(init).toEqual({ cache: 'no-store', redirect: 'error', signal: expect.any(AbortSignal) });
});

it('returns no templates when the catalog is missing, invalid or unavailable', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('<html>failure</html>'))
    .mockResolvedValueOnce(new Response('{}', { status: 404 })).mockRejectedValueOnce(new Error('timeout')));
  for (let i = 0; i < 3; i++) expect(await (await GET()).json()).toEqual([]);
});
