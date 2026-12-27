import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { SubscriptionHint } from './subscription-hint';
import type { NativeSelection } from '@/lib/native-subscriptions';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function Member({ runtime = 'antigravity', name, kind = 'worker' }: { runtime?: string; name?: string; kind?: 'manager' | 'worker' }) {
  const [value, setValue] = useState<NativeSelection>({});
  return <SubscriptionHint runtime={runtime} kind={kind} name={name} value={value}
    onChange={patch => setValue(prev => ({ ...prev, ...patch }))} />;
}

it.each(['manager', 'worker'] as const)('keeps ChatGPT %s models scoped to the selected resource', async kind => {
  const fetcher = vi.fn(async () => Response.json([{ id: 'gpt-test', name: 'Private model', efforts: ['high'] }]));
  vi.stubGlobal('fetch', fetcher);
  render(<QueryClientProvider client={new QueryClient()}><Member runtime="codex-chatgpt" name="alpha" kind={kind} /></QueryClientProvider>);
  await screen.findByText('Private model');
  expect(fetcher).toHaveBeenCalledWith(expect.stringContaining('/native-models/chatgpt-' + kind + '/alpha/'), expect.anything());
  const model = screen.getByLabelText('订阅模型');
  expect(model).toHaveValue('');
  fireEvent.change(model, { target: { value: 'gpt-test' } });
  expect(screen.queryByText('极高')).toBeNull();
  fireEvent.change(model, { target: { value: '' } });
  expect(model).toHaveValue('');
});

it('allows independent overrides, drops incompatible levels and restores defaults', () => {
  render(<Member />);
  const model = screen.getByLabelText('订阅模型');
  const effort = screen.getByLabelText('思考强度');
  expect(model).toHaveValue('');
  expect(effort).toHaveValue('');
  fireEvent.change(effort, { target: { value: 'xhigh' } });
  fireEvent.change(model, { target: { value: 'gemini-helium' } });
  expect(effort).toHaveValue('xhigh');
  fireEvent.change(model, { target: { value: 'gemini-4-carbon' } });
  expect(effort).toHaveValue('');
  expect(screen.queryByText('极高')).toBeNull();
  fireEvent.change(model, { target: { value: '' } });
  expect(model).toHaveValue('');
});

it.each(['worker', 'manager'] as const)('uses only the selected %s catalog, including fixed-effort models', async kind => {
  const fetcher = vi.fn(async () => Response.json([{ id: 'only', name: 'Member only', efforts: [] }]));
  vi.stubGlobal('fetch', fetcher);
  render(<QueryClientProvider client={new QueryClient()}><Member kind={kind} name="alpha" /></QueryClientProvider>);
  await screen.findByText('Member only');
  expect(fetcher).toHaveBeenCalledWith(expect.stringContaining('/native-models/antigravity-' + kind + '/alpha/'), expect.anything());
  expect(screen.queryByText('Gemini Neon')).toBeNull();
  fireEvent.change(screen.getByLabelText('订阅模型'), { target: { value: 'only' } });
  expect(screen.getByLabelText('思考强度')).toBeDisabled();
});

it('shows phone sign-in without manual model selection for a Qoder Worker', () => {
  render(<Member runtime="qoder-subscription" name="writer" />);
  expect(screen.getByText(/Qoder 账号的默认模型/)).toBeVisible();
  expect(screen.getByText(/每个 Worker 单独授权/)).toBeVisible();
  expect(screen.queryByRole('combobox')).toBeNull();
});
