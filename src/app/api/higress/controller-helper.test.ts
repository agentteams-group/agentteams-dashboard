// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as login } from '../auth/login/route';
import { callControllerAsset, callControllerGateway } from './controller-helper';
import { callHigressConsole, isFallbackConfigWriteEnabled } from './proxy-helper';
import { createSession, SESSION_COOKIE_NAME, __resetSessionStoreForTests } from '@/lib/dashboard-session';
import * as backendConfig from '@/lib/backend-config';

vi.mock('./proxy-helper', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./proxy-helper')>();
  return { ...actual, callHigressConsole: vi.fn() };
});

const consoleMock = vi.mocked(callHigressConsole);

describe('Controller gateway forwarding', () => {
  beforeEach(() => {
    __resetSessionStoreForTests();
    vi.stubEnv('DASHBOARD_SESSION_SECRET', 'a'.repeat(64));
    vi.stubEnv('AGENTTEAMS_HIGRESS_ADAPTER_MODE', 'direct');
    vi.stubEnv('AGENTTEAMS_API_URL', 'http://controller.test:8090');
    vi.stubEnv('AGENTTEAMS_AUTH_TOKEN', 'internal-sa-must-not-be-used');
    consoleMock.mockReset();
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  function request() {
    const { cookieValue } = createSession({ user: 'alice', crLevel: 1, credential: { kind: 'matrix', token: 'alice-token' } });
    return new NextRequest('http://dashboard.test/api/higress/ai-providers', {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${cookieValue}`, authorization: 'Bearer injected-token' },
    });
  }

  it('uses the user token and fixed Controller route, never the server SA or browser injection', async () => {
    vi.spyOn(backendConfig, 'backendAuthHeader').mockReturnValue({ Authorization: 'Bearer saved-admin-must-not-be-used' });
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ data: [{ name: 'provider', tokenCount: 2 }] }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await callControllerGateway(request(), '/v1/ai/providers');
    expect(result.response.status).toBe(200);
    expect(fetchMock.mock.calls[0][0]).toBe('http://controller.test:8090/api/v1/gateway/ai/providers');
    const headers = new Headers(fetchMock.mock.calls[0][1]?.headers);
    expect(headers.get('authorization')).toBe('Bearer alice-token');
    expect(headers.has('cookie')).toBe(false);
    expect(JSON.stringify(fetchMock.mock.calls)).not.toContain('internal-sa-must-not-be-used');
    expect(JSON.stringify(fetchMock.mock.calls)).not.toContain('injected-token');
  });

  it('uses a verified admin login for model list and save without a mounted SA', async () => {
    vi.stubEnv('AGENTTEAMS_AUTH_TOKEN', '');
    vi.stubEnv('AGENTTEAMS_AUTH_TOKEN_FILE', '');
    vi.stubEnv('NEXT_PUBLIC_MATRIX_API_URL', 'http://localhost:6167');
    vi.stubEnv('AGENTTEAMS_AI_GATEWAY_ADMIN_URL', 'http://higress-console:8080');
    consoleMock.mockResolvedValue({ response: new Response(null, { status: 200 }), body: {} });
    const upstream = vi.fn<typeof fetch>(async (input, init) => {
      if (String(input).endsWith('/_matrix/client/v3/login')) {
        return Response.json({ user_id: '@admin:example.org', access_token: 'own-token' });
      }
      if (new Headers(init?.headers).get('authorization') !== 'Bearer own-token') {
        return Response.json({ error: 'invalid or missing bearer token' }, { status: 401 });
      }
      if (String(input).endsWith('/api/v1/me')) return Response.json({ name: 'admin', permissionLevel: 1 });
      return Response.json({ data: [] });
    });
    vi.stubGlobal('fetch', upstream);
    const res = await login(new NextRequest('http://dashboard.test/api/auth/login', {
      method: 'POST', body: JSON.stringify({ username: 'admin', password: 'password' }),
    }));
    expect(res.status).toBe(200);
    const cookie = res.headers.get('set-cookie')!.split(';')[0];
    expect(cookie).not.toContain('own-token');
    const req = new NextRequest('http://dashboard.test/api/higress/ai-providers', {
      headers: { cookie, authorization: 'Bearer injected-token' },
    });
    const list = await callControllerGateway(req, '/v1/ai/providers', { method: 'GET' });
    expect(list.response.status).toBe(200);
    const save = await callControllerGateway(req, '/v1/ai/providers', { method: 'POST', body: { name: 'test' } });
    expect(save.response.status).toBe(200);
    expect(upstream.mock.calls.slice(-2).map(([url]) => new URL(String(url)).pathname))
      .toEqual(['/api/v1/gateway/ai/providers', '/api/v1/gateway/assets/models']);
  });

  function saRequest() {
    const { cookieValue } = createSession({ user: 'admin', crLevel: 1, credential: { kind: 'sa' } });
    return new NextRequest('http://dashboard.test/api/higress/ai-providers', {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${cookieValue}`, authorization: 'Bearer injected-token' },
    });
  }

  it('sends descriptions only to the supported Controller asset API', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ name: 'qwen-prod', description: '生产模型' }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await callControllerGateway(request(), '/v1/ai/providers', {
      method: 'POST', body: { name: 'qwen-prod', description: '生产模型' },
    });
    expect(result.response.status).toBe(200);
    expect(fetchMock.mock.calls[0][0]).toBe('http://controller.test:8090/api/v1/gateway/assets/models');
    expect(JSON.parse(fetchMock.mock.calls[0][1]?.body as string)).toEqual({
      action: 'save-with-description', input: { name: 'qwen-prod', description: '生产模型' }, update: false,
    });
    expect(consoleMock).not.toHaveBeenCalled();
  });

  it('does not send descriptions to a Console-only or older deployment', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({}, { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);
    const options = { method: 'PUT', body: { name: 'qwen-prod', description: '' } };
    expect((await callControllerGateway(request(), '/v1/ai/providers/qwen-prod', options)).response.status).toBe(501);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.stubEnv('AGENTTEAMS_HIGRESS_ADAPTER_MODE', 'external');
    expect((await callControllerGateway(request(), '/v1/ai/providers/qwen-prod', options)).response.status).toBe(501);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(consoleMock).not.toHaveBeenCalled();
  });

  it('uses the server SA for an sa session, never the browser token', async () => {
    vi.stubEnv('AGENTTEAMS_AUTH_TOKEN', 'server-sa-token');
    vi.spyOn(backendConfig, 'backendAuthHeader').mockReturnValue({});
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ data: [{ name: 'provider' }] }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await callControllerGateway(saRequest(), '/v1/ai/providers');

    expect(result.response.status).toBe(200);
    expect(fetchMock.mock.calls[0][0]).toBe('http://controller.test:8090/api/v1/gateway/ai/providers');
    const headers = new Headers(fetchMock.mock.calls[0][1]?.headers);
    expect(headers.get('authorization')).toBe('Bearer server-sa-token');
    expect(JSON.stringify(fetchMock.mock.calls)).not.toContain('injected-token');
  });

  it('falls back to the Console for an sa session when the Controller lacks the AI catalog', async () => {
    vi.stubEnv('AGENTTEAMS_AUTH_TOKEN', 'server-sa-token');
    vi.spyOn(backendConfig, 'backendAuthHeader').mockReturnValue({});
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ message: 'not found' }, { status: 404 })));
    consoleMock.mockResolvedValue({
      response: Response.json({ data: [{ name: 'openai' }] }),
      body: { data: [{ name: 'openai' }] },
    });

    const result = await callControllerGateway(saRequest(), '/v1/ai/providers');

    expect(result.response.status).toBe(200);
    expect(consoleMock).toHaveBeenCalledWith('/v1/ai/providers', expect.objectContaining({ method: 'GET' }));
  });

  it('keeps the browser bearer in stateless mode instead of the server SA', async () => {
    vi.stubEnv('DASHBOARD_STATELESS', '1');
    vi.stubEnv('AGENTTEAMS_AUTH_TOKEN', 'server-sa-token');
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ data: [{ name: 'provider' }] }));
    vi.stubGlobal('fetch', fetchMock);

    await callControllerGateway(
      new NextRequest('http://dashboard.test/api/higress/ai-providers', {
        headers: { authorization: 'Bearer browser-token' },
      }),
      '/v1/ai/providers',
    );

    const headers = new Headers(fetchMock.mock.calls[0][1]?.headers);
    expect(headers.get('authorization')).toBe('Bearer browser-token');
    expect(JSON.stringify(fetchMock.mock.calls)).not.toContain('server-sa-token');
  });

  it('preserves Controller authorization failures', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'permission denied' }, { status: 403 })));
    expect((await callControllerGateway(request(), '/v1/ai/providers')).response.status).toBe(403);
    expect(consoleMock).not.toHaveBeenCalled();
  });

  it('forwards write bodies without requiring Console cookies', async () => {
    const fetchMock = vi.fn(async () => Response.json({ data: { name: 'provider', tokenCount: 1 } }, { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const body = { name: 'provider', type: 'openai', tokens: ['new-key'] };
    await callControllerGateway(request(), '/v1/ai/providers', { method: 'POST', body });
    expect(fetchMock).toHaveBeenCalledWith('http://controller.test:8090/api/v1/gateway/assets/models', expect.objectContaining({ method: 'POST', body: JSON.stringify({ action: 'save', input: body, update: false }) }));
  });

  it.each([401, 403, 409, 500, 502, 503])('does not fall back from an asset failure %i', async (status) => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'failed' }, { status })));
    expect((await callControllerAsset(request(), 'mcps', { action: 'save' }))?.response.status).toBe(status);
    expect(consoleMock).not.toHaveBeenCalled();
  });

  it.each([404, 405, 501])('allows the legacy path only for missing capability %i', async (status) => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'unavailable' }, { status })));
    expect(await callControllerAsset(request(), 'mcps', { action: 'save' })).toBeNull();
    expect(consoleMock).not.toHaveBeenCalled();
  });

  it('does not borrow the server SA when no user session exists', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(callControllerGateway(new NextRequest('http://dashboard.test/'), '/v1/ai/providers')).rejects.toThrow('user credential');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects arbitrary downstream paths', async () => {
    await expect(callControllerGateway(request(), '/session/login')).rejects.toThrow('Unsupported');
  });

  describe('Console fallback', () => {
    function controllerStatus(status: number) {
      const fetchMock = vi.fn(async () => Response.json({ message: 'upstream body' }, { status }));
      vi.stubGlobal('fetch', fetchMock);
      return fetchMock;
    }

    it.each([404, 405, 501])('answers from the Console when the Controller returns %i', async (status) => {
      const fetchMock = controllerStatus(status);
      consoleMock.mockResolvedValue({
        response: Response.json({ data: [{ name: 'openai' }] }),
        body: { data: [{ name: 'openai' }] },
      });

      const result = await callControllerGateway(request(), '/v1/ai/providers');

      expect(result.response.status).toBe(200);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(consoleMock).toHaveBeenCalledWith('/v1/ai/providers', {
        method: 'GET',
        body: undefined,
        cookie: expect.stringContaining(`${SESSION_COOKIE_NAME}=`),
      });
    });

    it.each([401, 403, 500, 502])('does not fall back when the Controller returns %i', async (status) => {
      controllerStatus(status);
      const result = await callControllerGateway(request(), '/v1/ai/providers');
      expect(result.response.status).toBe(status);
      expect(consoleMock).not.toHaveBeenCalled();
    });

    it('surfaces a Console 401 instead of disguising it as a proxy failure', async () => {
      controllerStatus(404);
      consoleMock.mockResolvedValue({
        response: Response.json({ message: 'Login required' }, { status: 401 }),
        body: { message: 'Login required' },
      });

      const result = await callControllerGateway(request(), '/v1/ai/providers');

      expect(result.response.status).toBe(401);
      expect(result.body).toEqual({ message: 'Login required' });
    });

    it('sends no Cookie header when the request has no Console session', async () => {
      // Stateless mode carries the Controller token on Authorization, so the
      // fallback really is cookie-less (stateful requests always carry the
      // dashboard session cookie).
      vi.stubEnv('DASHBOARD_STATELESS', '1');
      controllerStatus(404);
      consoleMock.mockResolvedValue({
        response: Response.json({ message: 'A valid Higress Console session is required' }, { status: 401 }),
        body: { message: 'A valid Higress Console session is required' },
      });

      const result = await callControllerGateway(
        new NextRequest('http://dashboard.test/api/higress/ai-providers', {
          headers: { authorization: 'Bearer browser-token' },
        }),
        '/v1/ai/providers',
      );

      expect(result.response.status).toBe(401);
      expect(consoleMock.mock.calls[0][1]?.cookie).toBeNull();
    });

    it('prepares the route payload and keeps the fallbackConfigWritable contract', async () => {
      controllerStatus(404);
      consoleMock.mockResolvedValue({
        response: Response.json({ data: { name: 'team-chat' } }, { status: 201 }),
        body: { data: { name: 'team-chat' } },
      });
      const body = {
        name: 'team-chat',
        pathPredicate: { matchType: 'PRE', matchValue: '/v1/chat/completions' },
        upstreams: [{ provider: 'openai', weight: 100 }],
        fallbackConfig: { enabled: true },
      };

      const result = await callControllerGateway(request(), '/v1/ai/routes', { method: 'POST', body });

      const forwarded = consoleMock.mock.calls[0][1]?.body as Record<string, unknown>;
      expect(consoleMock).toHaveBeenCalledWith('/v1/ai/routes', expect.objectContaining({
        method: 'POST',
        cookie: expect.any(String),
      }));
      if (!isFallbackConfigWriteEnabled()) expect(forwarded).not.toHaveProperty('fallbackConfig');
      expect((result.body as Record<string, unknown>).fallbackConfigWritable).toBe(isFallbackConfigWriteEnabled());
    });
  });
});
