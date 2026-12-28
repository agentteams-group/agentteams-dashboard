import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SubscriptionEditor } from './subscription-editor';

const writes = vi.hoisted(() => ({ manager: vi.fn(), worker: vi.fn() }));
vi.mock('@/hooks/use-agentteams-mutations', () => ({
  useUpdateWorker: () => ({ mutate: writes.worker }),
  useUpdateManager: () => ({ mutate: writes.manager }),
}));
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

it.each(['manager', 'worker'] as const)('ChatGPT writes only the selected %s preference and preserves an explicit reset', async kind => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json([{ id: 'gpt-6.3-astra', name: 'From account', efforts: ['ultra', 'high'] }])));
  render(<QueryClientProvider client={new QueryClient()}>
    <SubscriptionEditor kind={kind} member={{ name: 'same', runtime: 'codex-chatgpt', nativeModel: 'gpt-6.3-astra', nativeEffort: 'ultra' }} />
  </QueryClientProvider>);
  await screen.findByText('From account');
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/chatgpt-' + kind + '/same'), expect.anything());
  fireEvent.change(screen.getByLabelText('思考强度'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: '保存模型设置' }));
  expect(writes[kind]).toHaveBeenCalledWith({ name: 'same', data: { nativeEffort: '' } }, expect.anything());
  expect(writes[kind === 'worker' ? 'manager' : 'worker']).not.toHaveBeenCalled();
});

it.each(['manager', 'worker'] as const)('writes only the selected %s preference and preserves an explicit reset', async kind => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json([{ id: 'available', name: 'From account', efforts: ['low', 'high'] }])));
  render(<QueryClientProvider client={new QueryClient()}>
    <SubscriptionEditor kind={kind} member={{ name: 'same', runtime: 'antigravity', nativeModel: 'available', nativeEffort: 'low' }} />
  </QueryClientProvider>);
  await screen.findByText('From account');
  fireEvent.change(screen.getByLabelText('思考强度'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: '保存模型设置' }));
  expect(writes[kind]).toHaveBeenCalledWith({ name: 'same', data: { nativeEffort: '' } }, expect.anything());
  expect(writes[kind === 'worker' ? 'manager' : 'worker']).not.toHaveBeenCalled();
});

it('shows account defaults without an unusable save action for Qoder', () => {
  render(<SubscriptionEditor kind="worker" member={{ name: 'writer', runtime: 'qoder' }} />);
  expect(screen.getByText(/Qoder 账号的默认模型/)).toBeTruthy();
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
});
