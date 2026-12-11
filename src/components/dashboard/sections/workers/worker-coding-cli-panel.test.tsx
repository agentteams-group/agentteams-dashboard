import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { WorkerCodingCliPanel } from './worker-coding-cli-panel';

const PROBE = {
  clis: [
    { id: 'qwen-code', installed: true, version: '0.25.0', auth_configured: true },
    { id: 'opencode', installed: false, auth_configured: false },
    { id: 'qoder', installed: true, version: '1.2.3', auth_configured: true },
  ],
};

const SETTINGS = {
  model: { name: 'qwen3-coder' },
  api_key: { redacted: true, has_value: true },
};

// Controller probe response captured by the local Qoder PAT-only regression.
const CONTROLLER_PROBE = {
  'qwen-code': { cli: 'qwen-code', installed: false },
  opencode: { cli: 'opencode', installed: false },
  qoder: {
    cli: 'qoder',
    installed: true,
    version: '1.1.71',
    auth: { configured: true, method: 'env' },
  },
};

type FetchResult = { status: number; body: unknown };
let results: FetchResult[] = [];
let calls: Array<{ url: string; method: string; body?: string }> = [];

function mockFetch(results_: FetchResult[]) {
  results = results_;
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const idx = calls.length;
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? init.body : undefined;
    calls.push({ url, method, body });
    const r = results[idx] ?? results[results.length - 1];
    const status = r ? r.status : 200;
    const payload = r ? r.body : PROBE;
    return {
      ok: status >= 200 && status < 400,
      status,
      json: async () => payload,
    } as Response;
  });
  vi.stubGlobal('fetch', fn);
}

vi.setConfig({ testTimeout: 15_000 });

describe('B7 WorkerCodingCliPanel（#1360 消费）', () => {
  beforeEach(() => {
    calls = [];
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('① GET 200 → 渲染三行 CLI 状态（含 Qoder）', async () => {
    mockFetch([{ status: 200, body: PROBE }]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    expect(await screen.findByText('编码 CLI（探测 / 安装 / 配置）')).toBeInTheDocument();
    expect(screen.getByText('Qwen Code')).toBeInTheDocument();
    expect(screen.getByText('OpenCode')).toBeInTheDocument();
    expect(screen.getByText('Qoder')).toBeInTheDocument();
    expect(screen.getByText('0.25.0')).toBeInTheDocument();
    expect(screen.getByText('1.2.3')).toBeInTheDocument();
    expect(screen.getByText('未安装')).toBeInTheDocument();
    expect(calls[0].url).toBe('/api/agentteams/workers/w1/coding-cli/');
  });

  it('Controller 嵌套 auth.configured → 显示 Qoder PAT 已配置', async () => {
    mockFetch([{ status: 200, body: CONTROLLER_PROBE }]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    expect(await screen.findByText('1.1.71')).toBeInTheDocument();
    expect(screen.getAllByText('鉴权已配置')).toHaveLength(1);
  });

  it('Controller settings 包装 → 模型保存后回显，密钥补丁不带包装路径', async () => {
    const settings = {
      model: { name: 'qwen3-coder' },
      security: { auth: { apiKey: { redacted: true, has_value: true } } },
    };
    const envelope = {
      cli: 'qoder',
      path: '/root/.qoder/settings.json',
      exists: true,
      settings,
    };
    const saved = { ...envelope, settings: { ...settings, model: { name: 'auto' } } };
    mockFetch([
      { status: 200, body: CONTROLLER_PROBE },
      { status: 200, body: envelope },
      { status: 200, body: saved },
      { status: 200, body: saved },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: '编辑 Qoder 配置' }));
    await waitFor(() => expect(screen.getByLabelText('模型名')).toHaveValue('qwen3-coder'));
    expect(screen.getByLabelText(/security.auth.apiKey/)).toHaveValue('');
    expect(screen.getByLabelText('当前配置只读预览')).not.toHaveTextContent('/root/.qoder');
    fireEvent.change(screen.getByLabelText('模型名'), { target: { value: 'auto' } });
    fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
    await waitFor(() => {
      const put = calls.find((c) => c.method === 'PUT');
      expect(JSON.parse(put!.body!)).toEqual({
        model: { name: 'auto' },
        security: { auth: { apiKey: '***' } },
      });
      expect(calls).toHaveLength(4);
      expect(screen.getByLabelText('模型名')).toHaveValue('auto');
    });
  });

  it('Controller settings 文件不存在 → 空配置可创建且不提交包装元数据', async () => {
    mockFetch([
      { status: 200, body: CONTROLLER_PROBE },
      {
        status: 200,
        body: { cli: 'qoder', path: '/root/.qoder/settings.json', exists: false, settings: {} },
      },
      { status: 200, body: { settings: { model: { name: 'auto' } } } },
      { status: 200, body: { settings: { model: { name: 'auto' } } } },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: '编辑 Qoder 配置' }));
    expect(await screen.findByLabelText('当前配置只读预览')).toHaveTextContent('{}');
    fireEvent.change(screen.getByLabelText('模型名'), { target: { value: 'auto' } });
    fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
    await waitFor(() => {
      const put = calls.find((c) => c.method === 'PUT');
      expect(JSON.parse(put!.body!)).toEqual({ model: { name: 'auto' } });
    });
  });

  it('Controller state running → done 后刷新安装状态并解除按钮禁用', async () => {
    mockFetch([
      { status: 200, body: { qoder: { cli: 'qoder', installed: false } } },
      { status: 202, body: { task_id: 'qoder-install', state: 'running' } },
      { status: 200, body: { task_id: 'qoder-install', state: 'running' } },
      { status: 200, body: { task_id: 'qoder-install', state: 'done', exit_code: 0 } },
      { status: 200, body: CONTROLLER_PROBE },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: '安装 Qoder' }));
    expect(screen.getByRole('button', { name: '安装 Qoder' })).toBeDisabled();
    expect(await screen.findByText('Qoder 任务完成', {}, { timeout: 4000 })).toBeInTheDocument();
    expect(await screen.findByText('1.1.71')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '编辑 Qoder 配置' })).toBeEnabled();
    expect(calls.filter((c) => c.url.endsWith('/install/qoder-install/'))).toHaveLength(2);
  });

  it('Controller state failed → 显示 stderr_tail 并允许重试', async () => {
    mockFetch([
      { status: 200, body: { qoder: { cli: 'qoder', installed: false } } },
      { status: 202, body: { task_id: 'qoder-failed', state: 'running' } },
      { status: 200, body: { task_id: 'qoder-failed', state: 'failed', stderr_tail: 'npm ETARGET', exit_code: 1 } },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: '安装 Qoder' }));
    expect(await screen.findByText('npm ETARGET')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '安装 Qoder' })).toBeEnabled();
  });

  it('② GET 404 → 占位文案，不含 PR 数字', async () => {
    mockFetch([{ status: 404, body: { error: 'not found' } }]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    const banner = await screen.findByText(/编码 CLI 管理暂不可用/);
    expect(banner).toBeInTheDocument();
    expect(banner.textContent).not.toMatch(/1360|#\d+/);
    expect(screen.queryByText('编码 CLI（探测 / 安装 / 配置）')).not.toBeInTheDocument();
  });

  it('③ 密钥留空且 has_value → PUT body 含 ***', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 200, body: SETTINGS },
      { status: 200, body: { ok: true } },
      { status: 200, body: SETTINGS },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: '编辑 Qwen Code 配置' }));
    expect(await screen.findByLabelText(/api_key/)).toBeInTheDocument();
    const preview = screen.getByLabelText('当前配置只读预览');
    expect(preview).toHaveTextContent('***');
    expect(preview.textContent).not.toMatch(/"redacted"/);
    fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
    await waitFor(() => {
      const put = calls.find((c) => c.method === 'PUT');
      expect(put).toBeTruthy();
      expect(JSON.parse(put!.body!)).toEqual({ api_key: '***' });
    });
  });

  it('④ 安装 202 → 轮询到 done 后再次探测', async () => {
    mockFetch([
      {
        status: 200,
        body: {
          clis: [
            { id: 'qwen-code', installed: false, auth_configured: false },
            { id: 'opencode', installed: false, auth_configured: false },
          ],
        },
      },
      { status: 202, body: { task_id: 't1' } },
      { status: 200, body: { task_id: 't1', status: 'done' } },
      { status: 200, body: PROBE },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: '安装 Qwen Code' }));
    expect(await screen.findByText(/任务完成/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/qwen-code/install/'))).toBe(
      true,
    );
    expect(calls.some((c) => c.url.endsWith('/qwen-code/install/t1/'))).toBe(true);
    expect(calls.filter((c) => c.method === 'GET' && c.url.endsWith('/coding-cli/')).length).toBeGreaterThanOrEqual(
      2,
    );
  });

  it('⑤ 安装 failed → 展示 stderr', async () => {
    mockFetch([
      {
        status: 200,
        body: {
          clis: [
            { id: 'qwen-code', installed: false },
            { id: 'opencode', installed: false },
          ],
        },
      },
      { status: 202, body: { task_id: 't2' } },
      { status: 200, body: { status: 'failed', stderr: 'npm ETARGET', exit_code: 1 } },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: '安装 Qwen Code' }));
    expect(await screen.findByText('npm ETARGET')).toBeInTheDocument();
  });

  it('⑥ 503 → kube/embedded 文案', async () => {
    mockFetch([{ status: 503, body: { error: 'not embedded' } }]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    expect(
      await screen.findByText(/当前部署模式不支持容器内安装与配置/),
    ).toBeInTheDocument();
  });

  it('⑦ 应用鸿蒙 preset → PUT 仅为 model.name，并出现需确认清单', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 200, body: { ok: true } },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: '鸿蒙 AI 开发' }));
    await waitFor(() => {
      const put = calls.find((c) => c.method === 'PUT');
      expect(put).toBeTruthy();
      expect(JSON.parse(put!.body!)).toEqual({ model: { name: 'qwen3.6-27b-fp8' } });
    });
    expect(await screen.findByText(/建议清单（需人工确认/)).toBeInTheDocument();
    expect(screen.getByText(/CLT 26.0.0/)).toBeInTheDocument();
    expect(screen.getByText(/\/mnt\/agentteam\/toolchains\/harmony\//)).toBeInTheDocument();
    expect(screen.getByText(/团队级决策/)).toBeInTheDocument();
  });

  it('⑦b 应用 MCU/Embedded preset → 建议清单含共享卷与架构注意', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 200, body: { ok: true } },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'MCU / Embedded' }));
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PUT')).toBe(true);
    });
    expect(await screen.findByText(/建议清单（需人工确认/)).toBeInTheDocument();
    expect(screen.getByText(/\/mnt\/agentteam\/toolchains\/embedded\//)).toBeInTheDocument();
    expect(screen.getByText(/useRipgrep:false/)).toBeInTheDocument();
  });

  it('⑧ auth_configured 且未安装 → 重装提示', async () => {
    mockFetch([
      {
        status: 200,
        body: {
          clis: [
            { id: 'qwen-code', installed: false, auth_configured: true },
            { id: 'opencode', installed: false, auth_configured: false },
          ],
        },
      },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    expect(await screen.findByText(/容器重建后需重新安装/)).toBeInTheDocument();
  });

  it('⑨ POST 403（Leader 只读）→ 整面板转只读', async () => {
    mockFetch([
      {
        status: 200,
        body: {
          clis: [
            { id: 'qwen-code', installed: false },
            { id: 'opencode', installed: false },
          ],
        },
      },
      { status: 403, body: { error: 'forbidden' } },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: '安装 Qwen Code' }));
    expect(await screen.findByText('当前角色仅可查看，不能修改编码 CLI')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '安装 Qwen Code' })).toBeDisabled();
  });

  it('⑩ POST 409 → 占用中说明', async () => {
    mockFetch([
      {
        status: 200,
        body: {
          clis: [
            { id: 'qwen-code', installed: false },
            { id: 'opencode', installed: false },
          ],
        },
      },
      { status: 409, body: { error: 'busy' } },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: '安装 Qwen Code' }));
    expect(await screen.findByText('该 CLI 已有安装任务进行中')).toBeInTheDocument();
  });

  it('⑪ GET 502 → 容器不可达文案', async () => {
    mockFetch([{ status: 502, body: { error: 'unreachable' } }]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    expect(await screen.findByText(/无法在该 Worker 容器内执行管理命令/)).toBeInTheDocument();
  });

  it('⑫ settings 只读预览 + JSON 补丁并入 PUT', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 200, body: { model: { name: 'qwen3-coder' }, temperature: 0.2 } },
      { status: 200, body: { ok: true } },
      { status: 200, body: { model: { name: 'qwen3-coder' }, temperature: 0.2 } },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: '编辑 Qwen Code 配置' }));
    expect(await screen.findByLabelText('当前配置只读预览')).toHaveTextContent('temperature');
    fireEvent.change(screen.getByLabelText(/可选 JSON 补丁/), {
      target: { value: '{"mcp":{"enabled":true}}' },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
    await waitFor(() => {
      const put = calls.find((c) => c.method === 'PUT');
      expect(put).toBeTruthy();
      expect(JSON.parse(put!.body!)).toEqual({ mcp: { enabled: true } });
    });
  });

  it('⑬ 切换 CLI 加载失败时不串档上一份 settings', async () => {
    mockFetch([
      {
        status: 200,
        body: {
          clis: [
            { id: 'qwen-code', installed: true, version: '0.25.0' },
            { id: 'opencode', installed: true, version: '1.0.0' },
          ],
        },
      },
      { status: 200, body: SETTINGS },
      { status: 500, body: { error: 'boom' } },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: '编辑 Qwen Code 配置' }));
    expect(await screen.findByLabelText(/api_key/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '编辑 OpenCode 配置' }));
    expect(await screen.findByText('boom')).toBeInTheDocument();
    expect(screen.queryByLabelText(/api_key/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText('当前配置只读预览')).not.toBeInTheDocument();
    expect(screen.queryByText('加载 settings…')).not.toBeInTheDocument();
  });

  it('⑭ settings 404 → 占位横幅', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 404, body: { error: 'not found' } },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: '编辑 Qwen Code 配置' }));
    const banner = await screen.findByText(/编码 CLI 管理暂不可用/);
    expect(banner.textContent).not.toMatch(/1360|#\d+/);
  });

  it('⑮ 卸载需确认后才 POST', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 202, body: { task_id: 'u1' } },
      { status: 200, body: { task_id: 'u1', status: 'done' } },
      { status: 200, body: PROBE },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: '卸载 Qwen Code' }));
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    fireEvent.click(await screen.findByRole('button', { name: '确认卸载' }));
    expect(await screen.findByText(/任务完成/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/qwen-code/install/'))).toBe(
      true,
    );
  });

  it('⑯ POST 403 后编辑配置禁用', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 403, body: { error: 'forbidden' } },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: '卸载 Qwen Code' }));
    fireEvent.click(await screen.findByRole('button', { name: '确认卸载' }));
    expect(await screen.findByText('当前角色仅可查看，不能修改编码 CLI')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '编辑 Qwen Code 配置' })).toBeDisabled();
  });

  it('⑰ 未安装时场景模板禁用', async () => {
    mockFetch([
      {
        status: 200,
        body: {
          clis: [
            { id: 'qwen-code', installed: false },
            { id: 'opencode', installed: false },
          ],
        },
      },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    expect(await screen.findByText(/先安装当前 CLI/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '鸿蒙 AI 开发' })).toBeDisabled();
  });

  it('⑱ 慢请求返回后不覆盖后点开的 CLI settings', async () => {
    let releaseQwen = () => {};
    const qwenHold = new Promise<void>((resolve) => {
      releaseQwen = resolve;
    });
    const both = {
      clis: [
        { id: 'qwen-code', installed: true, version: '0.25.0' },
        { id: 'opencode', installed: true, version: '1.0.0' },
      ],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const method = (init?.method ?? 'GET').toUpperCase();
        const body = typeof init?.body === 'string' ? init.body : undefined;
        calls.push({ url, method, body });
        if (url.endsWith('/coding-cli/')) {
          return { ok: true, status: 200, json: async () => both } as Response;
        }
        if (url.includes('qwen-code/settings')) {
          await qwenHold;
          return { ok: true, status: 200, json: async () => SETTINGS } as Response;
        }
        if (url.includes('opencode/settings')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ model: { name: 'opencode-model' } }),
          } as Response;
        }
        return { ok: true, status: 200, json: async () => ({}) } as Response;
      }),
    );
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: '编辑 Qwen Code 配置' }));
    fireEvent.click(await screen.findByRole('button', { name: '编辑 OpenCode 配置' }));
    expect(await screen.findByLabelText('当前配置只读预览')).toHaveTextContent('opencode-model');
    releaseQwen();
    await waitFor(() => {
      expect(screen.queryByLabelText(/api_key/)).not.toBeInTheDocument();
    });
    expect(screen.getByLabelText('当前配置只读预览')).toHaveTextContent('opencode-model');
  });

  it('⑲ JSON 补丁含脱敏占位则拒绝 PUT', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 200, body: { model: { name: 'qwen3-coder' } } },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: '编辑 Qwen Code 配置' }));
    await screen.findByLabelText('当前配置只读预览');
    fireEvent.change(screen.getByLabelText(/可选 JSON 补丁/), {
      target: { value: '{"api_key":{"redacted":true,"has_value":true}}' },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
    expect(await screen.findByText(/补丁不能包含脱敏占位/)).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
  });

  it('⑳ 通用 Coding 空补丁不发 PUT', async () => {
    mockFetch([{ status: 200, body: PROBE }]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: '通用 Coding（最小形态）' }));
    expect(await screen.findByText(/已套用 通用 Coding/)).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
  });
});

describe('CodingCLI QwenCode 语音模型（voiceModel，对齐插件 16.142）', () => {
  beforeEach(() => {
    calls = [];
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('㉑ QwenCode settings 渲染「语音（Voice）」分组 + 字段，触控 ≥44', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 200, body: { model: { name: 'qwen3-coder' } } },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: '编辑 Qwen Code 配置' }));
    const input = await screen.findByLabelText('语音模型');
    expect(screen.getByText('语音（Voice）')).toBeInTheDocument();
    expect(screen.getByText(/语音模型 \/ Voice model/)).toBeInTheDocument();
    expect(input).toHaveAttribute('placeholder', '留空使用 CLI 默认');
    // 触控目标 44px（h-11），窄屏 w-full + min-w-0 不横溢
    expect(input).toHaveClass('h-11');
    expect(input).toHaveClass('w-full');
    expect(input).toHaveClass('min-w-0');
  });

  it('㉒ 输入语音模型 → PUT body 含顶层 voiceModel', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 200, body: { model: { name: 'qwen3-coder' } } },
      { status: 200, body: { ok: true } },
      {
        status: 200,
        body: { model: { name: 'qwen3-coder' }, voiceModel: 'qwen-voice-tts-1' },
      },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: '编辑 Qwen Code 配置' }));
    fireEvent.change(await screen.findByLabelText('语音模型'), {
      target: { value: 'qwen-voice-tts-1' },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
    await waitFor(() => {
      const put = calls.find((c) => c.method === 'PUT');
      expect(put).toBeTruthy();
      expect(JSON.parse(put!.body!)).toEqual({ voiceModel: 'qwen-voice-tts-1' });
    });
    await waitFor(() =>
      expect(screen.getByLabelText('语音模型')).toHaveValue('qwen-voice-tts-1'),
    );
  });

  it('㉓ 已有值回填；清空 → 空串清除覆盖（merge 无删键语义）', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 200, body: { model: { name: 'qwen3-coder' }, voiceModel: 'old-voice' } },
      { status: 200, body: { ok: true } },
      { status: 200, body: { model: { name: 'qwen3-coder' }, voiceModel: '' } },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: '编辑 Qwen Code 配置' }));
    const input = await screen.findByLabelText('语音模型');
    expect(input).toHaveValue('old-voice');
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
    await waitFor(() => {
      const put = calls.find((c) => c.method === 'PUT');
      expect(put).toBeTruthy();
      // controller settings PUT 只深合并、不删键：空串=清除覆盖（插件 16.142 同口径）
      expect(JSON.parse(put!.body!)).toEqual({ voiceModel: '' });
    });
  });

  it('㉔ 从未设置过 + 留空 → 不写空值、payload 无 voiceModel 键', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 200, body: { model: { name: 'qwen3-coder' } } },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: '编辑 Qwen Code 配置' }));
    const input = await screen.findByLabelText('语音模型');
    expect(input).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
    await waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(2));
    // 无实际改动 → 不 PUT；即使 PUT，body 也不会带空 voiceModel
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
  });

  it('㉕ OpenCode / Qoder 编辑配置不显示语音分组', async () => {
    mockFetch([
      {
        status: 200,
        body: {
          clis: [
            { id: 'qwen-code', installed: true, version: '0.25.0' },
            { id: 'opencode', installed: true, version: '1.0.0' },
            { id: 'qoder', installed: true, version: '1.2.3' },
          ],
        },
      },
      { status: 200, body: { model: { name: 'opencode-model' } } },
      { status: 200, body: { model: { name: 'qoder-model' } } },
    ]);
    render(<WorkerCodingCliPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: '编辑 OpenCode 配置' }));
    await waitFor(() =>
      expect(screen.getByLabelText('当前配置只读预览')).toHaveTextContent('opencode-model'),
    );
    expect(screen.queryByText('语音（Voice）')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('语音模型')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '编辑 Qoder 配置' }));
    await waitFor(() =>
      expect(screen.getByLabelText('当前配置只读预览')).toHaveTextContent('qoder-model'),
    );
    expect(screen.queryByText('语音（Voice）')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('语音模型')).not.toBeInTheDocument();
  });

  // CodingCLI 桥的唯一入口：QwenCode 卡展开、且 Worker 是 qwenpaw 运行时。
  it('㉖ qwenpaw + QwenCode 卡展开 → 显示「QwenPaw × QwenCode 桥」', async () => {
    mockFetch([{ status: 200, body: PROBE }]);
    render(<WorkerCodingCliPanel workerName="w1" runtime="qwenpaw" />);
    expect(
      await screen.findByLabelText('QwenPaw × QwenCode 桥'),
    ).toBeInTheDocument();
  });

  it('㉗ 非 qwenpaw 运行时 → QwenCode 卡内不渲染桥栏', async () => {
    mockFetch([{ status: 200, body: PROBE }]);
    render(<WorkerCodingCliPanel workerName="w1" runtime="openclaw" />);
    await screen.findByText('编码 CLI（探测 / 安装 / 配置）');
    expect(screen.queryByLabelText('QwenPaw × QwenCode 桥')).not.toBeInTheDocument();
  });
});

describe('CodingCLI 模型名候选（与 Worker 模型编辑同源）', () => {
  beforeEach(() => {
    calls = [];
    if (!('ResizeObserver' in window)) {
      Object.defineProperty(window, 'ResizeObserver', {
        value: class {
          observe() {}
          unobserve() {}
          disconnect() {}
        },
        configurable: true,
      });
    }
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('模型名有别名候选，且仍可自由输入', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 200, body: { model: { name: 'qwen3-coder' } } },
    ]);
    render(
      <WorkerCodingCliPanel
        workerName="w1"
        modelAliases={['qwen3.5-plus', 'team-chat']}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: '编辑 Qwen Code 配置' }));

    const field = (await screen.findByLabelText('模型名')) as HTMLInputElement;
    expect(field).toHaveValue('qwen3-coder');

    fireEvent.focus(field);
    expect(
      within(screen.getByRole('listbox'))
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['qwen3.5-plus', 'team-chat']);

    fireEvent.change(field, { target: { value: 'custom-cli-model' } });
    expect(field).toHaveValue('custom-cli-model');

    fireEvent.click(screen.getByRole('button', { name: '保存配置' }));
    await waitFor(() => {
      const put = calls.find((call) => call.method === 'PUT');
      expect(put).toBeTruthy();
      expect(JSON.parse(put!.body!)).toEqual({ model: { name: 'custom-cli-model' } });
    });
  });
});
