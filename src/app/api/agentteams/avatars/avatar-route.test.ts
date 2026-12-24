import { createSession, SESSION_COOKIE_NAME } from '@/lib/dashboard-session';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { DELETE, GET, PUT } from './[kind]/[name]/route';
import { proxyToAgentTeams } from '../proxy-helper';
import { GET as getPresets } from './presets/route';
import { defaultAvatarPreset, type AvatarCatalog, type AvatarKind } from '@/lib/avatars';

vi.mock('../proxy-helper', () => ({
  getControllerUrl: () => 'http://controller',
  // Worker avatar reads fall back to the local file while the Controller reports
  // "not set" (404); writes mirror to the Controller (204). Other proxied calls
  // (e.g. the Worker existence check) succeed.
  proxyToAgentTeams: vi.fn(async (_request: NextRequest, _base: string, path: string, options?: { method?: string }) => {
    if (path.endsWith('/avatar')) {
      return new Response(null, { status: (options?.method ?? 'GET') === 'PUT' || (options?.method ?? 'GET') === 'DELETE' ? 204 : 404 });
    }
    return new Response('{}');
  }),
}));

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'agentteams-avatars-'));
  vi.stubEnv('DASHBOARD_CONFIG_FILE', join(directory, 'config.json'));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await rm(directory, { recursive: true, force: true });
});

function request(user: string, level: number, body?: string | Uint8Array<ArrayBuffer>, contentType = 'application/json') {
  return new NextRequest('http://dashboard.test/api/agentteams/avatars/human/alice/', {
    method: body ? 'PUT' : 'GET', body,
    headers: { 'Content-Type': contentType, 'x-agentteams-user': user, 'x-agentteams-user-level': String(level) },
  });
}

function deleteRequest(user: string, level: number) {
  return new NextRequest('http://dashboard.test/api/agentteams/avatars/', {
    method: 'DELETE', headers: { 'x-agentteams-user': user, 'x-agentteams-user-level': String(level) },
  });
}

const human = { params: Promise.resolve({ kind: 'human', name: 'alice' }) };
const agent = { params: Promise.resolve({ kind: 'agent', name: 'worker' }) };

it('defaults the system assistant to the AgentTeams brand and keeps a saved avatar', async () => {
  const assistant = { params: Promise.resolve({ kind: 'agent', name: 'default' }) };
  const logo = await GET(request('admin', 3), assistant);
  expect(Buffer.from(await logo.arrayBuffer())).toEqual(await readFile(join(process.cwd(), 'public/avatars/agentteams.png')));
  expect((await PUT(request('admin', 3, JSON.stringify({ preset: 'pixelbot-2' })), assistant)).status).toBe(204);
  const saved = await GET(request('admin', 3), assistant);
  expect(Buffer.from(await saved.arrayBuffer())).toEqual(await readFile(join(process.cwd(), 'public/avatars/pixelbot-2.png')));
});

it('assigns a stable preset and allows a member to save another for their own account', async () => {
  const first = await GET(request('alice', 2), human);
  const defaultImage = Buffer.from(await first.arrayBuffer());
  expect(first.headers.get('content-type')).toBe('image/png');
  expect(defaultImage).toEqual(Buffer.from(await (await GET(request('alice', 2), human)).arrayBuffer()));
  const result = await PUT(request('alice', 2, JSON.stringify({ preset: 'shapes-2' })), human);
  expect(result.status).toBe(204);
  const image = await GET(request('alice', 2), human);
  expect(Buffer.from(await image.arrayBuffer())).toEqual(await readFile(join(process.cwd(), 'public/avatars/shapes-2.png')));
});

it('rejects another member, lets a team owner edit a Worker (scope enforced by the Controller), allows the administrator to edit an Agent, and normalizes uploads', async () => {
  const preset = JSON.stringify({ preset: 'pixelbot-2' });
  expect((await PUT(request('bob', 2, preset), human)).status).toBe(403);
  // L2 owners may edit Worker avatars; the Controller enforces team ownership.
  expect((await PUT(request('alice', 2, preset), agent)).status).toBe(204);
  expect((await PUT(request('admin', 3, preset), agent)).status).toBe(204);
  const svgAsPng = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"></svg>');
  expect((await PUT(request('alice', 2, svgAsPng, 'image/png'), human)).status).toBe(400);
  const photo = await sharp({ create: { width: 12, height: 8, channels: 3, background: '#3a6' } }).jpeg().toBuffer();
  expect((await PUT(request('alice', 2, new Uint8Array(photo), 'image/jpeg'), human)).status).toBe(204);
  const normalized = await GET(request('alice', 2), human);
  expect(await sharp(Buffer.from(await normalized.arrayBuffer())).metadata()).toMatchObject({ format: 'png', width: 192, height: 192 });
});

it.each(['gif', 'webp'] as const)('keeps animated %s frames and timing when stored as WebP', async format => {
  const frameSize = 32 * 24 * 3;
  const pixels = Buffer.concat([Buffer.alloc(frameSize, 30), Buffer.alloc(frameSize, 220)]);
  const source = sharp(pixels, { raw: { width: 32, height: 48, pageHeight: 24, channels: 3 } });
  const settings = { delay: [120, 240], loop: 3 };
  const data = await (format === 'gif' ? source.gif(settings) : source.webp(settings)).toBuffer();
  const saved = await PUT(request('alice', 2, new Uint8Array(data), `image/${format}`), human);
  expect(saved.status).toBe(204);
  const result = await GET(request('alice', 2), human);
  expect(result.headers.get('content-type')).toBe('image/webp');
  expect(await sharp(Buffer.from(await result.arrayBuffer()), { animated: true }).metadata()).toMatchObject({
    format: 'webp', pages: 2, delay: [120, 240], loop: 3,
  });
});

async function catalog(kind: AvatarKind): Promise<AvatarCatalog> {
  const response = await getPresets(new NextRequest(
    `http://dashboard.test/api/agentteams/avatars/presets/?kind=${kind}`,
    { headers: { 'x-agentteams-user': 'admin', 'x-agentteams-user-level': '3' } },
  ));
  expect(response.status).toBe(200);
  return response.json();
}

it('shows animal presets for Agents and keeps the account catalogs separate', async () => {
  const agentCatalog = await catalog('agent');
  expect(agentCatalog.series.map(({ id }) => id)).toEqual(['animal', 'pixelbot', 'model-girl']);
  expect(agentCatalog.series).toContainEqual({ id: 'model-girl', label: '模型娘' });
  expect(agentCatalog.presets.filter(({ series }) => series === 'animal')).toHaveLength(16);
  const humanCatalog = await catalog('human');
  const humanSeries = humanCatalog.series.map(({ id }) => id);
  expect(humanSeries).not.toContain('animal');
  expect(humanSeries).not.toContain('model-girl');
  expect((await PUT(request('alice', 2, JSON.stringify({ preset: 'model-girl-gpt' })), human)).status).toBe(400);

  const initial = await GET(request('admin', 3), agent);
  const preset = defaultAvatarPreset('agent', 'worker');
  expect(preset).toMatch(/^animal-/);
  expect(Buffer.from(await initial.arrayBuffer())).toEqual(await readFile(join(process.cwd(), 'public/avatars', `${preset}.png`)));
  expect((await PUT(request('alice', 2, JSON.stringify({ preset: 'animal-1' })), human)).status).toBe(400);
  expect((await PUT(request('admin', 3, JSON.stringify({ preset: 'animal-1' })), agent)).status).toBe(204);
});

it('saves and serves each model girl portrait offered to Workers', async () => {
  const { presets } = await catalog('agent');
  const choices = presets.filter(item => item.series === 'model-girl');
  expect(choices.map(item => item.label)).toEqual(['DeepSeek', 'GPT', '千问', 'Claude', 'Kimi', 'GLM', 'Gemini', 'Grok']);
  for (const { id } of choices) {
    const saved = await PUT(request('admin', 3, JSON.stringify({ preset: id })), agent);
    expect(saved.status).toBe(204);
    const avatar = await GET(request('admin', 3), agent);
    expect(avatar.headers.get('content-type')).toBe('image/png');
    const data = Buffer.from(await avatar.arrayBuffer());
    expect(data.equals(await readFile(join(process.cwd(), 'public/avatars', `${id}.png`)))).toBe(true);
    expect(await sharp(data).metadata()).toMatchObject({ format: 'png', width: 256, height: 256 });
  }
});

it('saves and serves all 24 cartoon portraits offered to human accounts', async () => {
  const { presets } = await catalog('human');
  const choices = presets.filter(item => item.series === 'open-peeps');
  expect(choices.map(({ id }) => id)).toEqual(Array.from({ length: 24 }, (_, index) => `open-peeps-${index + 1}`));
  for (const { id } of choices) {
    const saved = await PUT(request('alice', 2, JSON.stringify({ preset: id })), human);
    expect(saved.status).toBe(204);
    const avatar = await GET(request('alice', 2), human);
    const data = Buffer.from(await avatar.arrayBuffer());
    expect(data.equals(await readFile(join(process.cwd(), 'public/avatars', `${id}.png`)))).toBe(true);
    expect(await sharp(data).metadata()).toMatchObject({ format: 'png', width: 256, height: 256 });
  }
});

function matrixRequest(consoleLogin = false) {
  vi.stubEnv('DASHBOARD_SESSION_SECRET', 'a'.repeat(64));
  vi.stubEnv('AGENTTEAMS_MATRIX_URL', 'http://matrix:6167');
  const { cookieValue } = createSession({ user: 'alice', crLevel: 2, credential: consoleLogin ? { kind: 'sa' } : { kind: 'matrix', token: 'own-token' } });
  const req = request('alice', 2, JSON.stringify({ preset: 'open-peeps-2' }));
  req.headers.set('authorization', consoleLogin ? 'Bearer own-token' : 'Bearer ignored');
  req.headers.set('cookie', SESSION_COOKIE_NAME + '=' + cookieValue);
  return req;
}

it.each([true, false])('updates only the signed-in Matrix profile (console login %s)', async consoleLogin => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ user_id: '@alice:matrix:6167' }))
    .mockResolvedValueOnce(Response.json({ content_uri: 'mxc://matrix:6167/image' }))
    .mockResolvedValueOnce(Response.json({}));
  vi.stubGlobal('fetch', fetcher);
  expect((await PUT(matrixRequest(consoleLogin), human)).status).toBe(204);
  const [who, upload, profile] = fetcher.mock.calls;
  expect(who[0]).toBe('http://matrix:6167/_matrix/client/v3/account/whoami');
  expect(who[1].headers.Authorization).toBe('Bearer own-token');
  expect(upload[1].method).toBe('POST');
  expect(Buffer.from(upload[1].body)).toEqual(await readFile(join(process.cwd(), 'public/avatars/open-peeps-2.png')));
  expect(decodeURIComponent(profile[0])).toBe('http://matrix:6167/_matrix/client/v3/profile/@alice:matrix:6167/avatar_url');
  expect(profile[1].method).toBe('PUT');
  expect(JSON.parse(profile[1].body)).toEqual({ avatar_url: 'mxc://matrix:6167/image' });
  await PUT(request('admin', 3, JSON.stringify({ preset: 'animal-1' })), agent);
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it('reports a partial save and never uploads to a mismatched Matrix account', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ user_id: '@alice2:matrix' }));
  vi.stubGlobal('fetch', fetcher);
  const response = await PUT(matrixRequest(), human);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ matrixSynced: false });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('serves the shared Controller Worker avatar when set, before the local file', async () => {
  const sharedImage = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#36c' } }).png().toBuffer();
  vi.mocked(proxyToAgentTeams).mockImplementationOnce(async () => new NextResponse(new Uint8Array(sharedImage), {
    status: 200, headers: { 'content-type': 'image/png' },
  }));
  const avatar = await GET(request('alice', 2), agent);
  expect(avatar.headers.get('content-type')).toBe('image/png');
  expect(Buffer.from(await avatar.arrayBuffer()).equals(sharedImage)).toBe(true);
  expect(proxyToAgentTeams).toHaveBeenCalledWith(
    expect.anything(), 'http://controller', '/api/v1/workers/worker/avatar',
    { method: 'GET', forwardBody: false },
  );
});

it('falls back to the local file when the shared Worker avatar is not set', async () => {
  vi.mocked(proxyToAgentTeams).mockClear();
  const initial = await GET(request('admin', 3), agent);
  expect(initial.headers.get('content-type')).toBe('image/png');
  const preset = defaultAvatarPreset('agent', 'worker');
  expect(Buffer.from(await initial.arrayBuffer())).toEqual(await readFile(join(process.cwd(), 'public/avatars', `${preset}.png`)));
  expect(vi.mocked(proxyToAgentTeams).mock.calls.some(([, , path]) => path === '/api/v1/workers/worker/avatar')).toBe(true);
});

it('mirrors Worker avatar saves to the Controller as image bytes', async () => {
  vi.mocked(proxyToAgentTeams).mockClear();
  const saved = await PUT(request('admin', 3, JSON.stringify({ preset: 'animal-1' })), agent);
  expect(saved.status).toBe(204);
  const mirrored = vi.mocked(proxyToAgentTeams).mock.calls.find(([, , path, options]) => path === '/api/v1/workers/worker/avatar' && options?.method === 'PUT');
  expect(mirrored).toBeTruthy();
  const options = mirrored![3] as { contentType?: string; bodyBytes?: Uint8Array };
  expect(options.contentType).toBe('image/png');
  expect(options.bodyBytes && options.bodyBytes.length).toBeGreaterThan(0);
  expect(Buffer.from(options.bodyBytes!).equals(await readFile(join(process.cwd(), 'public/avatars', 'animal-1.png')))).toBe(true);
});

it('surfaces Controller write errors instead of saving locally', async () => {
  vi.mocked(proxyToAgentTeams).mockImplementationOnce(async () => new NextResponse(JSON.stringify({ error: 'forbidden' }), { status: 403 }));
  const result = await PUT(request('admin', 3, JSON.stringify({ preset: 'animal-2' })), agent);
  expect(result.status).toBe(403);
});

const team = { params: Promise.resolve({ kind: 'team', name: 'deepteam' }) };

it('serves a Team avatar through the Controller and passes through an unset 404', async () => {
  vi.mocked(proxyToAgentTeams).mockClear();
  const unset = await GET(request('alice', 2), team);
  expect(unset.status).toBe(404);
  expect(proxyToAgentTeams).toHaveBeenCalledWith(
    expect.anything(), 'http://controller', '/api/v1/teams/deepteam/avatar',
    { method: 'GET', forwardBody: false },
  );
  const sharedImage = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#36c' } }).png().toBuffer();
  vi.mocked(proxyToAgentTeams).mockImplementationOnce(async () => new NextResponse(new Uint8Array(sharedImage), {
    status: 200, headers: { 'content-type': 'image/png' },
  }));
  const avatar = await GET(request('alice', 2), team);
  expect(avatar.status).toBe(200);
  expect(avatar.headers.get('content-type')).toBe('image/png');
  expect(Buffer.from(await avatar.arrayBuffer()).equals(sharedImage)).toBe(true);
});

it('writes Team avatars through the Controller without keeping a local file', async () => {
  vi.mocked(proxyToAgentTeams).mockClear();
  const saved = await PUT(request('alice', 2, JSON.stringify({ preset: 'animal-1' })), team);
  expect(saved.status).toBe(204);
  const mirrored = vi.mocked(proxyToAgentTeams).mock.calls.find(([, , path, options]) => path === '/api/v1/teams/deepteam/avatar' && options?.method === 'PUT');
  expect(mirrored).toBeTruthy();
  const options = mirrored![3] as { contentType?: string; bodyBytes?: Uint8Array };
  expect(options.contentType).toBe('image/png');
  expect(options.bodyBytes && options.bodyBytes.length).toBeGreaterThan(0);
});

it('deletes a Team avatar through the Controller for an L2 owner', async () => {
  vi.mocked(proxyToAgentTeams).mockClear();
  const removed = await DELETE(deleteRequest('alice', 2), team);
  expect(removed.status).toBe(204);
  expect(proxyToAgentTeams).toHaveBeenCalledWith(
    expect.anything(), 'http://controller', '/api/v1/teams/deepteam/avatar',
    { method: 'DELETE', forwardBody: false },
  );
});

it('deletes a Worker avatar through the Controller and clears the local fallback', async () => {
  vi.mocked(proxyToAgentTeams).mockClear();
  const removed = await DELETE(deleteRequest('alice', 2), agent);
  expect(removed.status).toBe(204);
  expect(proxyToAgentTeams).toHaveBeenCalledWith(
    expect.anything(), 'http://controller', '/api/v1/workers/worker/avatar',
    { method: 'DELETE', forwardBody: false },
  );
});

it('rejects avatar deletion below level 2 and for human accounts', async () => {
  vi.mocked(proxyToAgentTeams).mockClear();
  expect((await DELETE(deleteRequest('bob', 1), team)).status).toBe(403);
  expect((await DELETE(deleteRequest('alice', 1), human)).status).toBe(405);
  expect(proxyToAgentTeams).not.toHaveBeenCalled();
});

it('passes the Controller Team Matrix sync result through on save and reset', async () => {
  vi.mocked(proxyToAgentTeams).mockClear();
  vi.mocked(proxyToAgentTeams).mockImplementationOnce(async () => NextResponse.json({ ok: true, matrixSynced: false, matrixError: 'room state failed' }));
  const saved = await PUT(request('alice', 2, JSON.stringify({ preset: 'animal-1' })), team);
  expect(saved.status).toBe(200);
  expect(await saved.json()).toEqual({ ok: true, matrixSynced: false, matrixError: 'room state failed' });

  vi.mocked(proxyToAgentTeams).mockImplementationOnce(async () => NextResponse.json({ ok: true, matrixSynced: true }));
  const savedOk = await PUT(request('alice', 2, JSON.stringify({ preset: 'animal-2' })), team);
  expect(savedOk.status).toBe(200);
  expect(await savedOk.json()).toEqual({ ok: true, matrixSynced: true });

  vi.mocked(proxyToAgentTeams).mockImplementationOnce(async () => NextResponse.json({ ok: true, matrixSynced: false, matrixError: 'clear failed' }));
  const resetFailed = await DELETE(deleteRequest('alice', 2), team);
  expect(resetFailed.status).toBe(200);
  expect(await resetFailed.json()).toEqual({ ok: true, matrixSynced: false, matrixError: 'clear failed' });

  vi.mocked(proxyToAgentTeams).mockImplementationOnce(async () => NextResponse.json({ ok: true, matrixSynced: true }));
  const resetOk = await DELETE(deleteRequest('alice', 2), team);
  expect(resetOk.status).toBe(200);
  expect(await resetOk.json()).toEqual({ ok: true, matrixSynced: true });
});

it('treats a legacy empty 204 from an older Controller as a plain Team success', async () => {
  vi.mocked(proxyToAgentTeams).mockClear();
  vi.mocked(proxyToAgentTeams).mockImplementationOnce(async () => new NextResponse(null, { status: 204 }));
  const saved = await PUT(request('alice', 2, JSON.stringify({ preset: 'animal-1' })), team);
  expect(saved.status).toBe(204);
  vi.mocked(proxyToAgentTeams).mockImplementationOnce(async () => new NextResponse(null, { status: 204 }));
  const reset = await DELETE(deleteRequest('alice', 2), team);
  expect(reset.status).toBe(204);
});
