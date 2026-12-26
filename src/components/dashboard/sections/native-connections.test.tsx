import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { NativeConnections } from './native-connections';

vi.mock('@/lib/native-subscriptions', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/native-subscriptions')>(),
  subscriptions: [
    { title: 'First', account: 'First', runtime: 'first', manager: 'first-manager', worker: 'first-worker' },
    { title: 'Second', account: 'Second', runtime: 'second', worker: 'second-worker' },
  ],
}));
vi.mock('@/hooks/use-agentteams-managers', () => ({ useManagers: () => ({ data: [
  { name: 'same', runtime: 'first' }, { name: 'unsupported', runtime: 'second' },
] }) }));
vi.mock('@/hooks/use-agentteams-workers', () => ({ useWorkers: () => ({ data: [
  { name: 'same', runtime: 'first', role: 'team_leader', nativeModel: 'compact', nativeEffort: 'low' }, { name: 'other', runtime: 'second' },
] }) }));
vi.mock('@/lib/matrix-store', () => ({ useMatrixStore: (select: (_s: object) => string) =>
  select({ userId: '@test:localhost', accessToken: 'test' }) }));
vi.mock('./subscription-editor', () => ({ SubscriptionEditor: ({ kind }: { kind: string }) => <div>选项 {kind}</div> }));
vi.mock('./chat/secure-input-card', () => ({ SecureInputCard: () => <div>Active ticket</div> }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('isolates same-name roles, tickets and supported members across subscription providers', async () => {
  const request = vi.fn(async (_url: string, options: RequestInit) => {
    expect(JSON.parse(String(options.body))).toEqual({ recipient: '@test:localhost', provider: 'first-worker', name: 'same' });
    return Response.json({ recipient: '@test:localhost', id: '1'.repeat(32) });
  });
  vi.stubGlobal('fetch', request);
  render(<NativeConnections />);
  expect(screen.getByText('Manager · same')).toBeInTheDocument();
  expect(screen.getByText('Leader · same')).toBeInTheDocument();
  const member = screen.getByLabelText('授权成员');
  fireEvent.change(member, { target: { value: 'first-worker/same' } });
  expect(screen.getByText('选项 worker')).toBeInTheDocument();
  expect(screen.getByText('compact · 思考强度 低')).toBeInTheDocument();
  fireEvent.click(screen.getByText('管理授权'));
  await screen.findByText('Active ticket');
  fireEvent.change(screen.getByLabelText('订阅服务'), { target: { value: 'second' } });
  expect(member).toHaveValue('');
  expect(screen.getByText('Worker · other')).toBeInTheDocument();
  expect(screen.queryByText(/unsupported|same|Active ticket|管理授权/)).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
});
