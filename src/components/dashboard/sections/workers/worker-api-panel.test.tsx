import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { WorkerApiPanel } from './worker-api-panel';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('does not publish an unsupported Worker and leaves revocation available', async () => {
  const state = { domain: 'demo.localhost', available: false, revision: '', keys: [] };
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(Response.json({ ...state, enabled: false }))
    .mockResolvedValueOnce(Response.json({ ...state, enabled: true, keys: ['id'] })));
  render(<WorkerApiPanel name="demo" />);
  expect(await screen.findByText('开启 API')).toBeDisabled();
  fireEvent.click(screen.getByText('刷新'));
  expect(await screen.findByText('关闭 API')).toBeEnabled();
});

it('uses revisions, hides secrets from examples and confirms revocation', async () => {
  const fetcher = vi.fn();
  const reply = (keys: string[], revision: string, apiKey?: string) =>
    fetcher.mockResolvedValueOnce(Response.json({ domain: 'demo.localhost', enabled: keys.length > 0, keys, revision, apiKey }));
  reply([], '');
  reply(['first'], 'v1', 'secret1');
  reply(['second', 'first'], 'v2', 'secret2');
  reply(['second'], 'v3');
  reply([], '');
  vi.stubGlobal('fetch', fetcher);
  vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
  render(<WorkerApiPanel name="demo" />);
  const click = async (label: string) => fireEvent.click(await screen.findByText(label));
  await click('开启 API');
  await screen.findByText('secret1');
  expect(screen.getByText('Python')).not.toBeVisible();
  expect(screen.getByText('轮换密钥')).not.toBeVisible();
  expect(screen.getByText('本机域名')).toBeVisible();
  await click('调用示例');
  await click('Python');
  expect(screen.getByText(/from openai import/)).not.toHaveTextContent('secret1');
  await click('已保存，隐藏');
  expect(screen.queryByText('secret1')).toBeNull();
  await click('密钥管理');
  await click('轮换密钥');
  await screen.findByText('secret2');
  expect(JSON.parse(fetcher.mock.calls[2][1].body)).toEqual({ action: 'rotate', revision: 'v1' });
  await click('已保存，隐藏');
  await click('吊销旧密钥');
  await screen.findByText('轮换密钥');
  await click('关闭 API');
  await screen.findByText('未开启');
  expect(window.confirm).toHaveBeenCalledTimes(2);
});

it('issues the first usable credential after Teamy publishes the route', async () => {
  const state = { domain: 'demo.localhost', enabled: true, revision: 'v1', keys: ['placeholder'] };
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({ ...state, pendingKey: true }))
    .mockResolvedValueOnce(Response.json({ ...state, keys: ['new'], apiKey: 'secret' }));
  vi.stubGlobal('fetch', fetcher);
  render(<WorkerApiPanel name="demo" />);
  fireEvent.click(await screen.findByText('生成密钥'));
  expect(await screen.findByText('secret')).toBeVisible();
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ action: 'replace', revision: 'v1' });
});
