import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { ManagerModelSetup } from './manager-model-setup';
import { configureManagerModel } from '@/lib/configure-manager-model';

vi.mock('@/hooks/use-model-selection', () => ({ useModelSelection: () => ({ options: [] }) }));
vi.mock('@/lib/configure-manager-model', () => ({ configureManagerModel: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); window.location.hash = ''; });

it('saves the first API key and returns to the originating conversation after validation', async () => {
  window.location.hash = '#console/resources/models?manager=default&returnTo=workbench%2Fspace';
  const client = new QueryClient();
  render(<QueryClientProvider client={client}><ManagerModelSetup /></QueryClientProvider>);
  fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'synthetic-key' } });
  fireEvent.click(screen.getByRole('button', { name: '保存并开始对话' }));
  await waitFor(() => expect(configureManagerModel).toHaveBeenCalledWith('default', {
    model: 'qwen3.6-plus', baseUrl: 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1', apiKey: 'synthetic-key',
  }, expect.any(Function)));
  await waitFor(() => expect(window.location.hash).toBe('#workbench/space'));
});

it('keeps the form open and reports validation failure', async () => {
  vi.mocked(configureManagerModel).mockRejectedValueOnce(new Error('API Key 无效'));
  window.location.hash = '#console/resources/models?manager=default';
  render(<QueryClientProvider client={new QueryClient()}><ManagerModelSetup /></QueryClientProvider>);
  fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'invalid-key' } });
  fireEvent.click(screen.getByRole('button', { name: '保存并开始对话' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('API Key 无效');
  expect(window.location.hash).toContain('console/resources/models');
});

it('localizes provider options and validation while preserving preset values', async () => {
  localStorage.setItem('agentteams-dashboard-locale', 'en');
  try {
    let fail = () => {};
    vi.mocked(configureManagerModel).mockImplementationOnce((_manager, _input, onProgress) => {
      onProgress('正在保存模型配置…');
      return new Promise<void>((_resolve, reject) => {
        fail = () => reject(new Error('API Key 无效'));
      });
    });
    window.location.hash = '#console/resources/models?manager=default&returnTo=workbench%2Fspace';
    render(<QueryClientProvider client={new QueryClient()}><ManagerModelSetup /></QueryClientProvider>);
    const provider = screen.getByRole('combobox', { name: 'Model provider' });
    expect(screen.getByRole('option', { name: 'Alibaba Cloud Token Plan' })).toHaveValue('tokenplan');
    expect(screen.getByRole('option', { name: 'Other OpenAI-compatible provider' })).toHaveValue('custom');
    fireEvent.change(provider, { target: { value: 'bailian' } });
    expect(screen.getByRole('option', { name: 'Alibaba Cloud Model Studio' })).toHaveProperty('selected', true);
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'synthetic-key' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save and open chat' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Saving model configuration…');
    await act(async () => fail());
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid API key');
    expect(configureManagerModel).toHaveBeenCalledWith('default', {
      model: 'qwen3.6-plus', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', apiKey: 'synthetic-key',
    }, expect.any(Function));
  } finally {
    localStorage.removeItem('agentteams-dashboard-locale');
  }
});
