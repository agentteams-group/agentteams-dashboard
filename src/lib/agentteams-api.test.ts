import { afterEach, describe, it, expect, vi } from 'vitest';
import { normalizeKubeMode, agentteamsApi } from '@/lib/agentteams-api';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('normalizeKubeMode', () => {
  it('passes booleans through', () => {
    expect(normalizeKubeMode(true)).toBe(true);
    expect(normalizeKubeMode(false)).toBe(false);
  });

  it('treats v1.2.0 string values correctly', () => {
    expect(normalizeKubeMode('incluster')).toBe(true);
    expect(normalizeKubeMode('k8s')).toBe(true);
    expect(normalizeKubeMode('embedded')).toBe(false);
  });

  it('treats unknown or missing values as not k8s', () => {
    expect(normalizeKubeMode(undefined)).toBe(false);
    expect(normalizeKubeMode(null)).toBe(false);
    expect(normalizeKubeMode('')).toBe(false);
    expect(normalizeKubeMode('something-else')).toBe(false);
  });
});

describe('agentteamsApi.deleteTeam', () => {
  it('actually issues a DELETE to the agentteams proxy route', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await agentteamsApi.deleteTeam('alpha-team');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [unknown, RequestInit];
    expect(String(url)).toContain('/api/agentteams/teams/alpha-team');
    expect((init as RequestInit).method).toBe('DELETE');
  });

  it('throws ApiError on non-2xx instead of swallowing the error', async () => {
    globalThis.fetch = vi.fn(async () => new Response('{"error":"forbidden"}', {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    })) as unknown as typeof fetch;

    await expect(agentteamsApi.deleteTeam('alpha-team')).rejects.toMatchObject({ status: 403 });
  });

  it('throws ApiError when the proxy returns a 200 non-JSON body', async () => {
    globalThis.fetch = vi.fn(async () => new Response('plain text', {
      status: 200,
      headers: { 'Content-Type': 'text/plain' },
    })) as unknown as typeof fetch;

    await expect(agentteamsApi.deleteTeam('alpha-team')).rejects.toThrow(/non-JSON/);
  });

  it('resolves on 204 No Content', async () => {
    globalThis.fetch = vi.fn(async () => new Response(null, { status: 204 })) as unknown as typeof fetch;

    await expect(agentteamsApi.deleteTeam('alpha-team')).resolves.toBeUndefined();
  });
});

describe('agentteamsApi.getTeamAttention', () => {
  const payload = {
    team_id: 'biz-team',
    items: [],
    count: 0,
    truncated: false,
  };

  function mockFetch() {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    return fetchMock;
  }

  it('GETs the team attention proxy route with encoded name', async () => {
    const fetchMock = mockFetch();
    const res = await agentteamsApi.getTeamAttention('biz team');

    expect(res.team_id).toBe('biz-team');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [unknown, RequestInit];
    expect(String(url)).toContain('/api/agentteams/teams/biz%20team/attention');
    expect((init as RequestInit).method ?? 'GET').toBe('GET');
  });

  it('omits the query string when no filter is given', async () => {
    const fetchMock = mockFetch();
    await agentteamsApi.getTeamAttention('biz-team');
    const [url] = fetchMock.mock.calls[0] as unknown as [unknown];
    expect(String(url)).toContain('/teams/biz-team/attention/');
    expect(String(url)).not.toContain('?');
  });

  it('forwards status and limit', async () => {
    const fetchMock = mockFetch();
    await agentteamsApi.getTeamAttention('biz-team', { status: 'overdue', limit: 25 });
    const [url] = fetchMock.mock.calls[0] as unknown as [unknown];
    expect(String(url)).toContain('status=overdue');
    expect(String(url)).toContain('limit=25');
  });

  it('surfaces a 404 so callers can render the upgrade placeholder', async () => {
    globalThis.fetch = vi.fn(async () => new Response('{"message":"team not found"}', {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })) as unknown as typeof fetch;

    await expect(agentteamsApi.getTeamAttention('ghost')).rejects.toMatchObject({ status: 404 });
  });
});

describe('Harness and subscription fields', () => {
  it.each([
    ['codex-chatgpt', 'codex', 'chatgpt'],
    ['qwenpaw-chatgpt', 'qwenpaw', 'chatgpt'],
    ['deepseek-harness-chatgpt', 'deepseek-harness', 'chatgpt'],
    ['qoder', 'qoder', 'qoder'],
    ['antigravity', 'antigravity', 'antigravity'],
  ] as const)('round-trips %s without sending an adapter key as runtime', async (adapter, runtime, subscription) => {
    const member = { name: 'writer', runtime, subscription };
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => Response.json(member));
    globalThis.fetch = fetchMock;
    const created = await agentteamsApi.createWorker({ name: 'writer', runtime: adapter });
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual(member);
    expect(created.runtime).toBe(adapter);
    expect((await agentteamsApi.getWorker('writer')).runtime).toBe(adapter);
  });

  it('clears a subscription explicitly only for a connection change', async () => {
    const bodies: unknown[] = [];
    globalThis.fetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return Response.json({ name: 'controller', runtime: 'codex' });
    });
    await agentteamsApi.updateManager('controller', { runtime: 'codex-chatgpt' });
    await agentteamsApi.updateManager('controller', { nativeEffort: 'low' });
    await agentteamsApi.updateManager('controller', { runtime: 'codex' });
    expect(bodies).toEqual([{ runtime: 'codex', subscription: 'chatgpt' }, { nativeEffort: 'low' }, { runtime: 'codex', subscription: '' }]);
  });
});

it.each(['openclaw', 'openhuman'] as const)('blocks new %s Workers without restricting existing Workers', async runtime => {
  const request = vi.fn(async () => Response.json({ name: 'existing', runtime }));
  globalThis.fetch = request;
  await expect(agentteamsApi.createWorker({ name: 'new', runtime })).rejects.toThrow('已停止新建');
  expect(request).not.toHaveBeenCalled();
  expect((await agentteamsApi.getWorker('existing')).runtime).toBe(runtime);
  expect((await agentteamsApi.updateWorker('existing', { approvalMode: 'ask' })).runtime).toBe(runtime);
});
