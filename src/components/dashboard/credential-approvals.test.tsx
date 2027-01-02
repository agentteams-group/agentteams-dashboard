import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CredentialApprovals, CredentialHosts } from './credential-approvals';

vi.mock('@/lib/matrix-store', () => {
  const state = { userId: '@admin:fixture', historySession: 'test', accessToken: 'fixture-only' };
  return { useMatrixStore: Object.assign((fn: (_s: typeof state) => unknown) => fn(state), { getState: () => state }) };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function mount(hosts = false) {
  const client = new QueryClient();
  render(<QueryClientProvider client={client}>{hosts
    ? <CredentialHosts worker="alice" fields={['API_KEY']} />
    : <CredentialApprovals />}</QueryClientProvider>);
  return client;
}

it.each([['拒绝本次', 'deny'], ['仅允许本次', 'once'], ['始终允许此域名', 'always']])('binds %s to the pending request', async (label, decision) => {
  const item = { id: 'fresh', field: 'API_KEY', worker: 'alice', host: 'safe.test', method: 'POST', path: '/use', expiresAt: Date.now()+60000 };
  const fn = vi.fn(async (_url: string, init: RequestInit) => {
    if (!init.body) return Response.json([item]);
    const body = JSON.parse(String(init.body));
    return Response.json({ status: body.decision, id: body.id });
  });
  vi.stubGlobal('fetch', fn);
  mount();
  fireEvent.click(await screen.findByRole('button', {name: label}));
  await waitFor(() => expect(fn.mock.calls.some(([, init]) => init.body === JSON.stringify({ id: 'fresh', decision }))).toBe(true));
});
it('removes a single field binding with optimistic concurrency', async () => {
  const fn = vi.fn(async (_url: string, init: RequestInit) => Response.json(init.body
    ? {status: 'saved'} : {version: 'v1', hosts: { API_KEY: ['safe.test'] }}));
  vi.stubGlobal('fetch', fn);
  mount(true);
  fireEvent.click(await screen.findByRole('button', {name: '撤销'}));
  await waitFor(() => expect(fn.mock.calls.some(([, init]) => init.body === JSON.stringify({
    worker: 'alice', field: 'API_KEY', host: 'safe.test', decision: 'remove', version: 'v1',
  }))).toBe(true));
});

// Optional integration with the isolated Go Docker fixture. Use real React
// controls; replace only the same-origin transport and Matrix session.
const fixture = process.env.ENVPROXY_TEST_SERVER;
it.runIf(!!fixture)('resolves Docker requests through the rendered confirmation card', async () => {
  expect(fixture).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  const original = globalThis.fetch;
  let count = 0;
  let once = 0;
  const expected = ['claudecode','antigravity'].includes(process.env.ENVPROXY_TEST_WORKER ?? '') ? 7 : 8;
  let error = '';
  const clicked = new Set<string>();
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const response = await original(fixture!, init);
    if (init.body) {
      if (response.status !== 200) error = 'decision failed ' + response.status;
      else count++;
    }
    return response;
  });
  const client = mount();
  await waitFor(async () => {
    await client.refetchQueries();
    const items = client.getQueryData<Array<{ id: string; host: string; field: string; worker: string }>>(['credential-approvals','test']);
    const item = items?.[0];
    if (item && !clicked.has(item.id)) {
      expect(['wrong.test','once.test','api.test','second.test','fixture.cn-beijing.maas.aliyuncs.com']).toContain(item.host);
      expect(item.worker).toBe(process.env.ENVPROXY_TEST_WORKER);
      const dialog = screen.getByRole('dialog');
      expect(dialog.textContent).toContain(item.id);
      expect(dialog.textContent).toContain('https://' + item.host);
      const label = item.host === 'once.test' ? (++once === 1 ? '仅允许本次' : '拒绝本次') :
        item.host === 'wrong.test' ? '仅允许本次' : '始终允许此域名';
      fireEvent.click(screen.getByRole('button', { name: label }));
      clicked.add(item.id);
      process.stdout.write(['card', item.worker, item.field, item.host, label].join(' ') + '\n');
    }
    expect(count).toBe(expected);
  }, {timeout: 65000, interval: 65});
  expect(error).toBe('');
  expect(once).toBe(2);
}, 70000);
