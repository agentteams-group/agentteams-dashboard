import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import { RoomUsage } from './RoomUsage';

vi.mock('@/lib/matrix-store', () => ({
  useMatrixStore: () => ({ accessToken: 'token', userId: '@me:s', homeserver: 's', syncGeneration: 1 }),
}));

const record = { input: 4200000, output: 100000, cached: 3100000, turns: 11, updated: 1798028006, workers: { leader: 2150000, writer: 1075000 } };
function mount() {
  const client = new QueryClient();
  return render(<QueryClientProvider client={client}><RoomUsage room="!room:s" /></QueryClientProvider>);
}
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('refreshes when opened and polls while visible, using the event timestamp even on unchanged polls', async () => {
  vi.useFakeTimers();
  let usage = record;
  const request = vi.fn(async () => Response.json(usage));
  vi.stubGlobal('fetch', request);
  const view = mount();
  await advance(10);
  const trigger = screen.getByRole('button', { name: /Token 用量，累计 4,300,000/ });
  expect(trigger).toHaveTextContent(/^4.3M$/);
  expect(request).toHaveBeenCalledTimes(1);
  fireEvent.click(trigger);
  await advance(10);
  expect(request).toHaveBeenCalledTimes(2);
  expect(screen.queryByText(/数据可能有延迟/)).toBeNull();
  expect(screen.queryByText('3,100,000')).toBeNull();
  expect(screen.getByText('73.8%')).toBeVisible();
  expect(screen.getByText('leader')).toBeVisible();
  expect(screen.getByText('50.0%')).toBeVisible();
  expect(screen.getByText('未归属')).toBeVisible();
  const timestamp = () => screen.getByRole('dialog').querySelector('time')?.dateTime;
  expect(timestamp()).toBe(new Date(record.updated * 1000).toISOString());
  await advance(10010);
  expect(request).toHaveBeenCalledTimes(3);
  expect(timestamp()).toBe(new Date(record.updated * 1000).toISOString());
  usage = { ...record, input: 4400000, updated: record.updated + 65 };
  await advance(10010);
  expect(trigger).toHaveTextContent('4.5M');
  expect(timestamp()).toBe(new Date(usage.updated * 1000).toISOString());
  focusManager.setFocused(false);
  await advance(10010);
  expect(request).toHaveBeenCalledTimes(4);
  focusManager.setFocused(true);
  await advance(10);
  expect(request).toHaveBeenCalledTimes(5);
  view.unmount();
  await advance(10010);
  expect(request).toHaveBeenCalledTimes(5);
});

it('retries initially missing usage and immediately drops it on loss of membership', async () => {
  vi.useFakeTimers();
  const request = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(Response.json(record))
    .mockResolvedValueOnce(new Response(null, { status: 403 }));
  vi.stubGlobal('fetch', request);
  mount();
  await advance(10);
  expect(screen.queryByRole('button')).toBeNull();
  await advance(30010);
  expect(screen.getByRole('button')).toHaveTextContent('4.3M');
  await advance(10010);
  expect(screen.queryByRole('button')).toBeNull();
});

it('backs off to 30 seconds, stops at three failures and allows manual recovery', async () => {
  vi.useFakeTimers();
  let fail = false;
  const request = vi.fn(async () => fail ? new Response(null, { status: 503 }) : Response.json(record));
  vi.stubGlobal('fetch', request);
  mount();
  await advance(10);
  fail = true;
  await advance(10000);
  expect(request).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button'));
  expect(screen.getByText(/30 秒后重试/)).toBeVisible();
  await advance(29900);
  expect(request).toHaveBeenCalledTimes(2);
  await advance(100);
  expect(request).toHaveBeenCalledTimes(3);
  await advance(30000);
  expect(request).toHaveBeenCalledTimes(4);
  expect(screen.getByText(/已暂停更新/)).toBeVisible();
  expect(screen.getByText('4,300,000')).toBeVisible();
  focusManager.setFocused(false);
  focusManager.setFocused(true);
  await advance(90000);
  expect(request).toHaveBeenCalledTimes(4);
  fail = false;
  fireEvent.click(screen.getByRole('button', { name: '重新加载' }));
  await advance(10);
  expect(screen.queryByText(/已暂停更新/)).toBeNull();
  expect(request).toHaveBeenCalledTimes(5);
  await advance(10000);
  expect(request).toHaveBeenCalledTimes(6);
});

it('resets the failure count on a successful retry and resumes the 10 second cadence', async () => {
  vi.useFakeTimers();
  const fail = () => Promise.reject(new Error('offline'));
  const request = vi.fn(async () => Response.json(record))
    .mockImplementationOnce(fail).mockImplementationOnce(fail)
    .mockResolvedValueOnce(Response.json(record)).mockImplementationOnce(fail);
  vi.stubGlobal('fetch', request);
  mount();
  await advance(60010);
  expect(request).toHaveBeenCalledTimes(3);
  await advance(10000);
  expect(request).toHaveBeenCalledTimes(4);
  await advance(30000);
  expect(request).toHaveBeenCalledTimes(5);
});
