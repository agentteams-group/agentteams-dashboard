import { afterEach, describe, expect, it, vi } from 'vitest';
import { matrixApi, MatrixRequestError, getRateLimitRetryDelay } from '@/lib/matrix-api';

const originalFetch = globalThis.fetch;

it('sends the execution target through the actual Matrix client', async () => {
  const control = { action: 'steer' as const, run_id: '$run', agent_id: '@agent:test' };
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ event_id: '$sent' })));
  globalThis.fetch = fetch;
  await matrixApi.sendMessage('https://hs.test', 'token', '!room:test', '只看杭州', { 'com.agentteams.control': control });
  expect(JSON.parse(fetch.mock.calls[0][1].body)['com.agentteams.control']).toEqual(control);
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function rateLimitedResponse(body: Record<string, unknown>, status = 429) {
  return vi.fn(async () => new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  }));
}

describe('MatrixRequestError', () => {
  it('exposes errcode, status and retry_after_ms from a rate-limit response', async () => {
    globalThis.fetch = rateLimitedResponse({
      errcode: 'M_LIMIT_EXCEEDED',
      error: 'Too Many Requests',
      retry_after_ms: 5000,
    }) as unknown as typeof fetch;

    const err = await matrixApi
      .sendMessage('https://hs.test', 'token', '!room:test', 'hello')
      .catch((e) => e);

    expect(err).toBeInstanceOf(MatrixRequestError);
    expect(err.errcode).toBe('M_LIMIT_EXCEEDED');
    expect(err.status).toBe(429);
    expect(err.retryAfterMs).toBe(5000);
    expect(err.isRateLimited).toBe(true);
    expect(err.message).toBe('Too Many Requests');
  });

  it('treats a plain 429 without errcode as rate limited', async () => {
    globalThis.fetch = rateLimitedResponse({ error: 'slow down' }) as unknown as typeof fetch;

    const err = await matrixApi
      .sendMessage('https://hs.test', 'token', '!room:test', 'hello')
      .catch((e) => e);

    expect(err).toBeInstanceOf(MatrixRequestError);
    expect(err.status).toBe(429);
    expect(err.isRateLimited).toBe(true);
  });

  it('does not flag non-429 errors as rate limited', async () => {
    globalThis.fetch = rateLimitedResponse(
      { errcode: 'M_FORBIDDEN', error: 'Forbidden' },
      403
    ) as unknown as typeof fetch;

    const err = await matrixApi
      .sendMessage('https://hs.test', 'token', '!room:test', 'hello')
      .catch((e) => e);

    expect(err).toBeInstanceOf(MatrixRequestError);
    expect(err.isRateLimited).toBe(false);
  });
});

describe('getRateLimitRetryDelay', () => {
  it('returns retry_after_ms when present', () => {
    const err = new MatrixRequestError('x', 'M_LIMIT_EXCEEDED', 429, 8000);
    expect(getRateLimitRetryDelay(err)).toBe(8000);
  });

  it('caps excessively long server delays to 5 minutes', () => {
    const err = new MatrixRequestError('x', 'M_LIMIT_EXCEEDED', 429, 10 * 60 * 1000);
    expect(getRateLimitRetryDelay(err)).toBe(5 * 60 * 1000);
  });

  it('falls back to a 30s default for unknown errors', () => {
    expect(getRateLimitRetryDelay(new Error('boom'))).toBe(30 * 1000);
  });
});

describe('sendReadReceipt', () => {
  it('POSTs an m.read receipt to the receipt proxy route', async () => {
    globalThis.fetch = vi.fn(async () => new Response(null, { status: 200 })) as unknown as typeof fetch;

    await matrixApi.sendReadReceipt('https://hs.test', 'token', '!room:test', '$event:example.com');

    const [url, options] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe(
      `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/api/matrix/rooms/!room%3Atest/receipt/?homeserver=` +
        encodeURIComponent('https://hs.test')
    );
    expect(options.method).toBe('POST');
    expect(JSON.parse(options.body as string)).toEqual({ eventId: '$event:example.com' });
    expect(options.headers.Authorization).toBe('Bearer token');
  });

  it('throws when the homeserver rejects the receipt', async () => {
    globalThis.fetch = vi.fn(async () => new Response('nope', { status: 403 })) as unknown as typeof fetch;

    const err = await matrixApi
      .sendReadReceipt('https://hs.test', 'token', '!room:test', '$event:example.com')
      .catch((e) => e);

    expect(err).toBeInstanceOf(MatrixRequestError);
    expect(err.status).toBe(403);
  });
});

it('preserves reference metadata in the actual serialized Matrix request', async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ event_id: '$ref' }), { status: 200 }));
  globalThis.fetch = fetchMock;
  const refs = [{ name: '报告.pptx', key: 'default/docs/报告.pptx', workspace: { kind: 'worker' as const, ownerName: 'default' } }];
  await matrixApi.sendMessage('https://hs.test', 'token', '!room:test', '分析下这个文档', { 'com.agentteams.file_refs': { refs } });
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)['com.agentteams.file_refs']).toEqual({ refs });
});
