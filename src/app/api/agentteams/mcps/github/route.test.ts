// @vitest-environment node
import { constants, createPublicKey, publicEncrypt } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { requireHigressConsoleAccess } from '@/app/api/higress/access';
import { callControllerAsset } from '@/app/api/higress/controller-helper';
import { GET, POST } from './route';

vi.mock('@/app/api/higress/access', () => ({ requireHigressConsoleAccess: vi.fn() }));
vi.mock('@/app/api/higress/controller-helper', () => ({ callControllerAsset: vi.fn() }));

const url = 'http://dashboard/api/agentteams/mcps/github';
const token = 'synthetic-github-token';
const fetchGithub = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', fetchGithub);
  vi.mocked(requireHigressConsoleAccess).mockResolvedValue(null);
});
afterEach(() => vi.unstubAllGlobals());

function request(body: Record<string, unknown>) {
  return new NextRequest(url, { method: 'POST', body: JSON.stringify(body) });
}

async function encryptedRequest() {
  const result = await GET(new NextRequest(url));
  expect(result.headers.get('cache-control')).toBe('no-store');
  const { publicKey } = await result.json();
  const key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), type: 'spki', format: 'der' });
  const encryptedToken = publicEncrypt({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(token)).toString('base64');
  return request({ team: 'dev-team', repository: 'https://github.com/owner/demo/', encryptedToken });
}

it('saves and verifies GitHub MCP with an encrypted token and returns only its name', async () => {
  fetchGithub.mockResolvedValue(Response.json({ full_name: 'owner/demo' }));
  vi.mocked(callControllerAsset)
    .mockResolvedValueOnce({ response: Response.json({}), body: {} })
    .mockResolvedValueOnce({ response: Response.json({}), body: { success: true } });
  const response = await POST(await encryptedRequest());
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ name: 'github-dev-team' });
  expect(fetchGithub).toHaveBeenCalledWith('https://api.github.com/repos/owner/demo', expect.objectContaining({
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' }, redirect: 'error',
  }));
  expect(callControllerAsset).toHaveBeenNthCalledWith(1, expect.anything(), 'mcps', expect.objectContaining({
    action: 'save', input: expect.objectContaining({ name: 'github-dev-team', connection: expect.objectContaining({
      auth: { type: 'bearer', secret: token },
    }) }),
  }));
  expect(callControllerAsset).toHaveBeenNthCalledWith(2, expect.anything(), 'mcps', { action: 'verify', name: 'github-dev-team' });
});

it('does not save an MCP if the token cannot access the repository', async () => {
  fetchGithub.mockResolvedValue(Response.json({}, { status: 403 }));
  const response = await POST(await encryptedRequest());
  expect(response.status).toBe(400);
  expect(await response.text()).toContain('无法访问该仓库');
  expect(callControllerAsset).not.toHaveBeenCalled();
});

it('rejects unencrypted submissions and denies access without the management role', async () => {
  expect((await POST(request({ team: 'dev-team', repository: 'owner/demo', encryptedToken: token }))).status).toBe(400);
  vi.mocked(requireHigressConsoleAccess).mockResolvedValueOnce(Response.json({}, { status: 403 }) as Awaited<ReturnType<typeof requireHigressConsoleAccess>>);
  expect((await GET(new NextRequest(url))).status).toBe(403);
  expect(fetchGithub).not.toHaveBeenCalled();
});
