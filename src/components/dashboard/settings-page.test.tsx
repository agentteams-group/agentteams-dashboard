import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';

const store = {
  controllerUrl: '',
  setControllerUrl: vi.fn(),
  isConnected: true,
  isChecking: false,
  connectionError: null,
  settingsOpen: true,
  closeSettings: vi.fn(),
  autoReconnect: false,
  setAutoReconnect: vi.fn(),
  reconnectInterval: 5000,
  setReconnectInterval: vi.fn(),
  connectionLatency: 10,
  lastConnectedAt: null,
  connectionHistory: [],
  taskBoardVisible: true,
  setTaskBoardVisible: vi.fn(),
  userLevel: 3,
  replyEnterAction: 'send',
  setReplyEnterAction: vi.fn(),
};

vi.mock('@/lib/agentteams-store', () => ({
  useAgentTeamsStore: Object.assign((selector?: (_state: typeof store) => unknown) =>
    selector ? selector(store) : store, { setState: vi.fn() }),
}));

vi.mock('@/hooks/use-agentteams-infrastructure', () => ({
  useInfrastructure: () => ({ data: null }),
}));

vi.mock('./connection-status', () => ({ ConnectionStatus: () => <span>已连接</span> }));
vi.mock('@/hooks/use-deployment-mode', () => ({ useDeploymentMode: () => ({ mode: 'embedded' }) }));
vi.mock('@/hooks/use-agentteams-version', () => ({ useVersion: () => ({}) }));
vi.mock('./settings/theme-tab', () => ({ ThemeTab: () => <div>theme-tab</div> }));
vi.mock('./settings/plugins-tab', () => ({ PluginsTab: () => <div>plugins-tab</div> }));
vi.mock('./settings/backend-tab', () => ({ BackendTab: () => <div>backend-tab</div> }));
vi.mock('./settings/speech-settings', () => ({
  SpeechSettings: ({ canManage }: { canManage: boolean }) => <div>{canManage ? '语音识别配置' : '语音配置只读'}</div>,
}));
vi.mock('./settings/client-config-tab', () => ({ ClientConfigTab: () => <div>client-tab</div> }));
vi.mock('./settings/update-tab', () => ({ UpdateTab: () => <div>update-tab</div> }));
vi.mock('./sections/plugins/plugin-gallery', () => ({
  PluginGallery: () => <div>plugin-gallery</div>,
}));

import { SettingsPage } from './settings-page';

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ authMode: 'session' }),
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('SettingsPage · 模块更新已迁出', () => {
  it('设置里不再有「模块」tab / 模块更新入口', () => {
    render(<SettingsPage />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('设置')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: '模块' })).toBeNull();
    expect(screen.queryByText('模块更新')).toBeNull();
    expect(screen.queryByTestId('modules-tab')).toBeNull();
  });

  it('保留既有 tab 集合', () => {
    render(<SettingsPage />);
    expect(screen.queryByRole('tab', { name: 'Beta功能' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: '管理' })).not.toBeInTheDocument();
    for (const name of ['连接', '聊天', '后端', '外观', '插件', '更新', '实验性']) {
      expect(screen.getByRole('tab', { name })).toBeInTheDocument();
    }
  });

  it('keeps reply preferences and speech configuration together in chat settings', () => {
    render(<SettingsPage />);
    fireEvent.mouseDown(screen.getByRole('tab', { name: '聊天' }), { button: 0, ctrlKey: false });
    expect(screen.getByRole('combobox', { name: '回复中按 Enter' })).toHaveTextContent('立即发送');
    expect(screen.getByRole('region', { name: '语音输入偏好' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Agent 回复时区' })).toBeInTheDocument();
    expect(screen.getByText('语音识别配置')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('tab', { name: '后端' }), { button: 0, ctrlKey: false });
    expect(screen.queryByText('语音识别配置')).not.toBeInTheDocument();
  });

  it('keeps retired automation out of settings and experimental tabs', () => {
    render(<SettingsPage />);
    expect(screen.queryByRole('button', { name: '自动化' })).not.toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('tab', { name: '实验性' }), { button: 0, ctrlKey: false });
    expect(screen.queryByRole('button', { name: '自动化' })).not.toBeInTheDocument();
    expect(screen.queryByText('打开观测与治理')).not.toBeInTheDocument();
  });

  it('shows network and Controller settings without chat diagnostics', async () => {
    render(<SettingsPage />);
    fireEvent.mouseDown(screen.getByRole('tab', { name: '连接' }), { button: 0, ctrlKey: false });
    expect(screen.queryByText('聊天连接')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /服务端能力/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Controller 地址')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: '局域网' })).toBeInTheDocument();
  });
});
