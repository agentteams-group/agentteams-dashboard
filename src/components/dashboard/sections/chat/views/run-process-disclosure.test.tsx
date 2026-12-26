import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { RunProcessDisclosure } from './run-process-disclosure';
import { parseAgentRunBlocks, type ParsedA2uiBlock } from '@/lib/a2ui/parser';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const thinking = (content: string): ParsedA2uiBlock[] => [{ type: 'thinking', content }];

describe('live process preview', () => {
  it('shows subagent assignments from both native and normalized tool events', () => {
    const blocks = parseAgentRunBlocks({ version: '1', run_id: 'delegation', blocks: [
      { type: 'tool_call', tool_name: 'spawn_agent', status: 'succeeded', arguments: { target: 'Laplace · 扫描目录' } },
      { type: 'tool_call', tool_name: 'delegate_task', status: 'running',
        subagent_action: 'spawn_agent', subagent_target: '检查测试' },
    ] }) ?? [];
    render(<RunProcessDisclosure blocks={blocks} active />);
    expect(screen.getByText('Laplace')).toBeVisible();
    expect(screen.getByText('扫描目录')).toBeVisible();
    expect(screen.getByTitle('检查测试')).toBeVisible();
    expect(screen.getByText('创建中')).toBeVisible();
  });

  it('links a shared wait to both named children and keeps distinct statuses and avatars', () => {
    const a = { id: 'child-1', name: 'Hubble', task: '核对湖畔厅', status: 'running' };
    const b = { id: 'child-2', name: 'Bacon', task: '核对云杉厅', status: 'running' };
    const blocks = parseAgentRunBlocks({ version: '1', run_id: 'venue', blocks: [
      ...[a, b].map(child => ({ type: 'tool_call', tool_name: 'spawn_agent', status: 'succeeded', subagents: [child] })),
      { type: 'tool_call', tool_name: 'wait_agent', status: 'succeeded', subagents: [{ ...a, status: 'completed' }, b] },
    ] }) ?? [];
    const { rerender } = render(<RunProcessDisclosure blocks={blocks} active />);
    expect(screen.getByText('3 步 · 3 次工具 · 1 个子智能体工作中')).toBeVisible();
    const first = screen.getByText('Hubble').closest('details')!;
    const second = screen.getByText('Bacon').closest('details')!;
    expect(first.querySelector('summary')).toHaveClass('min-h-[var(--step)]');
    expect(first.querySelector('summary')).not.toHaveClass('pointer-coarse:min-h-11');
    expect(first).toHaveTextContent('已完成');
    expect(second).toHaveTextContent('工作中');
    expect(first.querySelector('img')?.src).not.toEqual(second.querySelector('img')?.src);
    expect(first.querySelector('img')).toHaveAttribute('width', '20');
    expect(first.querySelector('img')).toHaveAttribute('height', '20');
    fireEvent.click(first.querySelector('summary')!);
    expect(first).toHaveTextContent('等待子智能体');
    expect(first.querySelector('summary span[title="核对湖畔厅"]')).toHaveClass('truncate');
    expect(first.querySelector('button span')).toHaveClass('group-open/child:font-normal');
    expect(second.open).toBe(false);
    rerender(<RunProcessDisclosure blocks={blocks} active={false} />);
    expect(screen.getByTestId('run-process')).toHaveAttribute('data-state', 'open');
    expect(first.open).toBe(true);
    expect(screen.getByRole('button', { name: /^执行过程/ })).toHaveTextContent(/^3 步 · 3 次工具 · 2 个子智能体$/);
  });

  it('shows an adjacent thought gap separately from tool time, excluding overlaps and reversed clocks', () => {
    const tool: ParsedA2uiBlock = { type:'tool_call', payload:{ tool_name:'bash', status:'succeeded', started_at:1000, finished_at:1083 } };
    const thought: ParsedA2uiBlock = { type:'thinking', content:'检查状态', processTimestamp:2775 };
    const { rerender } = render(<RunProcessDisclosure blocks={[tool,thought]} active />);
    expect(screen.getByTitle('距上一步结束 1692 ms')).toHaveTextContent('1.7s');
    expect(screen.getByTitle('工具耗时 83ms')).toHaveTextContent('83ms');
    rerender(<RunProcessDisclosure blocks={[tool, { ...thought, processTimestamp:900 }]} active />);
    expect(screen.queryByTitle(/距上一步/)).toBeNull();
    rerender(<RunProcessDisclosure blocks={[{ type:'tool_call', payload:{tool_name:'bash',status:'running'} },tool,thought]} active />);
    expect(screen.queryByTitle(/距上一步/)).toBeNull();
  });

  it('shows individual step durations without using the turn offset as a duration', () => {
    const startedAt = 1_700_000_000_000;
    const blocks: ParsedA2uiBlock[] = [
      { type: 'tool_call', processTimestamp: startedAt + 4_000, payload: { tool_name: 'read_file', status: 'succeeded', started_at: startedAt + 3_600, finished_at: startedAt + 4_000 } },
      { type: 'tool_call', processTimestamp: startedAt + 7_000, payload: { tool_name: 'write_file', status: 'succeeded' } },
      { type: 'tool_call', payload: { tool_name: 'apply_patch', status: 'succeeded', started_at: startedAt + 9_000, finished_at: startedAt + 8_000 } },
    ];
    render(<RunProcessDisclosure blocks={blocks} active={false} />);
    fireEvent.click(screen.getByRole('button', { name: /^执行过程/ }));
    const [measured, observed, unknown] = screen.getAllByRole('listitem');
    expect(measured).toHaveTextContent('0.4s');
    expect(screen.getByTitle('工具耗时 400ms')).toBeVisible();
    expect(measured).not.toHaveTextContent('耗时');
    expect(observed).not.toHaveTextContent(/耗时|\+/);
    expect(unknown).not.toHaveTextContent(/耗时|\+/);
  });

  it('uses milliseconds only below 100 milliseconds for completed and running tools', () => {
    vi.useFakeTimers();
    const now = Date.now();
    const blocks: ParsedA2uiBlock[] = [
      { type: 'tool_call', payload: { tool_name: 'bash', status: 'succeeded', started_at: now - 99, finished_at: now, timing_estimated: true } },
      { type: 'tool_call', payload: { tool_name: 'bash', status: 'succeeded', started_at: now - 100, finished_at: now } },
      { type: 'tool_call', payload: { tool_name: 'bash', status: 'running', started_at: now - 99 } },
      { type: 'tool_call', payload: { tool_name: 'bash', status: 'running', started_at: now - 100 } },
    ];
    render(<RunProcessDisclosure blocks={blocks} active />);
    const completed = screen.getByTitle('工具耗时 99ms（按开始和结束事件估算）');
    expect(completed).toHaveTextContent('99ms');
    expect(completed.closest('li')?.querySelector('svg.lucide-clock-3')).not.toBeInTheDocument();
    expect(screen.getByTitle('工具耗时 100ms')).toHaveTextContent('0.1s');
    expect(screen.getByTitle('工具已运行 99ms')).toHaveTextContent('99ms');
    expect(screen.getByTitle('工具已运行 100ms')).toHaveTextContent('0.1s');
  });

  it.each([
    [60_000, '1 分 00 秒'],
    [3_600_000, '1 小时 0 分 00 秒'],
    [86_400_000, '1 天 0 小时 0 分 00 秒'],
  ])('preserves long-duration formatting at %i milliseconds for completed and running tools', (elapsed, label) => {
    vi.useFakeTimers();
    const now = Date.now();
    const blocks: ParsedA2uiBlock[] = [
      { type: 'tool_call', payload: { tool_name: 'bash', status: 'succeeded', started_at: now - elapsed, finished_at: now } },
      { type: 'tool_call', payload: { tool_name: 'bash', status: 'running', started_at: now - elapsed } },
    ];
    render(<RunProcessDisclosure blocks={blocks} active />);
    expect(screen.getByTitle(`工具耗时 ${elapsed}ms`)).toHaveTextContent(label);
    expect(screen.getByTitle(`工具已运行 ${elapsed}ms`)).toHaveTextContent(label);
  });

  it('updates the elapsed time of a running tool with a recorded start', () => {
    vi.useFakeTimers();
    const startedAt = Date.now() - 1_300;
    const blocks: ParsedA2uiBlock[] = [
      { type: 'tool_call', payload: { tool_name: 'read_file', status: 'running', started_at: startedAt } },
    ];
    render(<RunProcessDisclosure blocks={blocks} active />);
    expect(screen.getByText('1.3s')).toBeVisible();
    act(() => { vi.advanceTimersByTime(1_000); });
    expect(screen.getByText('2.3s')).toBeVisible();
  });

  it('follows a streaming summary on one line until expanded, then resets when finished', () => {
    vi.useFakeTimers();
    const step = (text: string) => <RunProcessDisclosure blocks={thinking(text)} runtime="codex" isStreaming active />;
    const { rerender } = render(step('核对范围'));
    act(() => { vi.advanceTimersByTime(550); });
    const preview = screen.getByText('核对范围');
    expect(preview).toHaveClass('whitespace-nowrap');
    Object.defineProperty(preview, 'scrollWidth', { value: 120 });
    rerender(step('核对范围，检查最近两天的记录'));
    act(() => { vi.advanceTimersByTime(1600); });
    expect(preview.scrollLeft).toBe(120);
    fireEvent.click(preview);
    expect(preview).toHaveClass('whitespace-pre-wrap');
    expect(preview.scrollLeft).toBe(0);
    rerender(step('核对范围，检查最近两天的记录并汇总'));
    act(() => { vi.advanceTimersByTime(1600); });
    expect(preview.scrollLeft).toBe(0);
    expect(preview).toHaveTextContent('核对范围，检查最近两天的记录并汇总');
    fireEvent.click(preview);
    expect(preview.scrollLeft).toBe(120);
    rerender(<RunProcessDisclosure blocks={[
      ...thinking('核对范围，检查最近两天的记录并汇总'),
      { type: 'tool_call', payload: { tool_name: 'read_file', status: 'running' } },
    ]} runtime="codex" isStreaming active />);
    expect(preview.scrollLeft).toBe(0);
    expect(preview).toHaveClass('truncate');
  });

  it('keeps the public Codex summary visible while the next tool runs', () => {
    const blocks: ParsedA2uiBlock[] = [
      ...thinking('核对原请求和补充条件'),
      { type: 'tool_call', payload: { tool_name: 'read_file', status: 'running' } },
    ];
    const { rerender } = render(<TooltipProvider><RunProcessDisclosure blocks={blocks} runtime="codex" active /></TooltipProvider>);
    expect(screen.getByText('核对原请求和补充条件')).toBeVisible();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    rerender(<TooltipProvider><RunProcessDisclosure blocks={blocks} runtime="codex" active={false} /></TooltipProvider>);
    expect(screen.queryByText('核对原请求和补充条件')).toBeNull();
    const header = screen.getByRole('button', { name: /^执行过程/ });
    expect(header).toHaveTextContent(/^2 步 · 1 次工具$/);
    fireEvent.click(header);
    const preview = screen.getByText('核对原请求和补充条件');
    expect(preview).toHaveClass('truncate');
    fireEvent.click(preview);
    expect(preview).toHaveClass('whitespace-pre-wrap');
    expect(screen.getByRole('button', { name: /读取文件/ })).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(preview);
    expect(preview).toHaveClass('truncate');
  });

  it('puts consecutive thinking and its following tool in one expandable step', () => {
    const blocks: ParsedA2uiBlock[] = [
      ...thinking('先核对输入'), ...thinking('再确认接口约定'),
      { type: 'tool_call', payload: { tool_name: 'read_file', status: 'succeeded', arguments: { path: 'docs/api.md' }, result: '契约已读取' } },
      ...thinking('最后整理答复'),
    ];
    render(<TooltipProvider><RunProcessDisclosure blocks={blocks} active={false} /></TooltipProvider>);
    fireEvent.click(screen.getByRole('button', { name: /^执行过程/ }));
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('最后整理答复')).toBeVisible();
    const tool = screen.getByRole('button', { name: /读取文件/ });
    const info = screen.getByRole('button', { name: '查看思考过程' });
    expect(tool).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText(/先核对输入.*再确认接口约定/)).toBeNull();
    expect(screen.queryByText('契约已读取')).toBeNull();
    fireEvent.focus(info);
    expect(screen.getByRole('tooltip')).toHaveTextContent(/先核对输入.*再确认接口约定/);
    expect(tool).toHaveAttribute('aria-expanded', 'false');
    fireEvent.blur(info);
    fireEvent.click(tool);
    expect(screen.queryByText(/先核对输入.*再确认接口约定/)).toBeNull();
    expect(screen.getByText('参数')).toBeVisible();
    expect(screen.getByText('契约已读取')).toBeVisible();
  });

  it('reveals the latest received thinking text only while its process is live and open', () => {
    vi.useFakeTimers();
    const blocks = [...thinking('较早的思考'), ...thinking('逐字展示收到的文字')];
    const { container, rerender } = render(<RunProcessDisclosure blocks={blocks} active />);
    expect(screen.getByText('较早的思考')).toBeVisible();
    expect(container.querySelector('[data-chat-revealing]')).toHaveTextContent('');
    act(() => { vi.advanceTimersByTime(24); });
    expect(container.querySelector('[data-chat-revealing]')).toHaveTextContent('逐');
    const toggle = () => fireEvent.click(screen.getByRole('button', { name: /^(处理中|执行过程)/ }));
    toggle();
    expect(container.querySelector('[data-chat-revealing]')).toBeNull();
    rerender(<RunProcessDisclosure blocks={blocks} active={false} />);
    toggle();
    expect(screen.getByText('逐字展示收到的文字')).toBeVisible();
    expect(container.querySelector('[data-chat-revealing]')).toBeNull();
  });

  it('marks a successful tool done before moving the running indicator to the following step', () => {
    const tool = (status: string): ParsedA2uiBlock => ({ type: 'tool_call', payload: { tool_call_id: 'read', tool_name: 'read_file', status } });
    const { rerender } = render(<RunProcessDisclosure blocks={[tool('running')]} active />);
    expect(screen.getByRole('listitem')).toHaveAttribute('data-step-state', 'running');
    expect(screen.getByRole('img', { name: '进行中' }).firstChild).toHaveClass('text-emerald-600');
    expect(screen.queryByText('进行中')).toBeNull();
    rerender(<RunProcessDisclosure blocks={[tool('succeeded'), ...thinking('核对读取结果')]} active />);
    expect(screen.getAllByRole('listitem').map(step => step.getAttribute('data-step-state'))).toEqual(['completed', 'running']);
    expect(screen.getByRole('img', { name: '已完成' }).firstChild).toHaveClass('text-[#29ca65]');
    expect(screen.queryByText('已完成')).toBeNull();
    rerender(<RunProcessDisclosure blocks={[tool('failed'), ...thinking('核对读取结果')]} active />);
    expect(screen.getAllByRole('listitem').map(step => step.getAttribute('data-step-state'))).toEqual(['failed', 'running']);
  });

  it('collapses a watched assistant process on completion and allows manual review', () => {
    const blocks: ParsedA2uiBlock[] = [{ type: 'tool_call', payload: { tool_name: 'lookup', status: 'running' } }];
    const { rerender } = render(<RunProcessDisclosure blocks={blocks} active directAssistant />);
    expect(screen.getByTestId('run-process').querySelectorAll('.motion-safe\\:animate-spin')).toHaveLength(1);
    rerender(<RunProcessDisclosure blocks={blocks} active={false} completed directAssistant />);
    expect(screen.getByTestId('run-process')).toHaveAttribute('data-state', 'closed');
    expect(screen.queryByTestId('run-process-preview')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^执行过程/ }));
    expect(screen.getByTestId('run-process')).toHaveAttribute('data-state', 'open');
    expect(screen.getByText('结果未确认')).toBeVisible();
  });

  it('bounds live content and collapses when the turn finishes despite a stale tool status', () => {
    const blocks: ParsedA2uiBlock[] = [{ type: 'tool_call', payload: { tool_name: 'execute_shell_command', status: 'running' } }];
    const { rerender } = render(<RunProcessDisclosure blocks={blocks} active />);
    const header = screen.getByRole('button', { name: /^处理中/ });
    expect(header).toHaveTextContent('1 步 · 1 次工具');
    expect(header.querySelectorAll('svg')).toHaveLength(1);
    expect(header.querySelector('svg')).toHaveClass('motion-safe:animate-spin');
    expect(screen.getByTestId('run-process-preview')).toHaveClass('max-h-[calc(var(--step)*var(--preview-steps,5))]', 'sm:max-h-[calc(var(--step)*var(--preview-steps,6))]', 'overflow-y-auto');
    rerender(<RunProcessDisclosure blocks={blocks} active={false} />);
    expect(screen.getByTestId('run-process')).toHaveAttribute('data-state', 'closed');
    expect(screen.getByText('1 步 · 1 次工具')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /^执行过程/ }));
    expect(screen.getByText('结果未确认')).toBeVisible();
    expect(screen.queryByText('进行中')).not.toBeInTheDocument();
  });

  it('preserves manual expansion through updates and completion until explicitly collapsed', () => {
    const { rerender } = render(<RunProcessDisclosure blocks={thinking('执行中')} active />);
    const toggle = () => fireEvent.click(screen.getByRole('button', { name: /^(处理中|执行过程)/ }));
    toggle();
    toggle();
    rerender(<RunProcessDisclosure blocks={thinking('更新')} active />);
    expect(screen.getByTestId('run-process')).toHaveAttribute('data-state', 'open');
    rerender(<RunProcessDisclosure blocks={thinking('已完成')} active={false} />);
    expect(screen.getByText('已完成')).toBeVisible();
    toggle();
    expect(screen.getByTestId('run-process')).toHaveAttribute('data-state', 'closed');
  });

  it('follows new content until the user scrolls up to inspect earlier steps', () => {
    const { rerender } = render(<RunProcessDisclosure blocks={thinking('第一步')} active />);
    const preview = screen.getByTestId('run-process-preview');
    Object.defineProperties(preview, { scrollHeight: { configurable: true, value: 600 }, clientHeight: { value: 240 } });
    rerender(<RunProcessDisclosure blocks={thinking('第二步')} active />);
    expect(preview.scrollTop).toBe(600);
    preview.scrollTop = 100;
    fireEvent.scroll(preview);
    rerender(<RunProcessDisclosure blocks={thinking('第三步')} active />);
    expect(preview.scrollTop).toBe(100);
    fireEvent.click(screen.getByRole('button', { name: '跳到最新步骤' }));
    expect(preview.scrollTop).toBe(600);
    expect(screen.queryByRole('button', { name: '跳到最新步骤' })).toBeNull();
    Object.defineProperty(preview, 'scrollHeight', { value: 800 });
    rerender(<RunProcessDisclosure blocks={thinking('第四步')} active />);
    expect(preview.scrollTop).toBe(800);
  });

  it('opens completed runs at the newest steps and allows going back to them after reading history', () => {
    const scrollHeight = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(224);
    try {
      const blocks = Array.from({ length: 7 }, (_, index) => ({ type: 'thinking' as const, content: `步骤 ${index + 1}` }));
      render(<RunProcessDisclosure blocks={blocks} active={false} />);
      fireEvent.click(screen.getByRole('button', { name: /^执行过程/ }));
      const preview = screen.getByTestId('run-process-preview');
      expect(preview.scrollTop).toBe(224);
      Object.defineProperty(preview, 'clientHeight', { value: 128 });
      preview.scrollTop = 0;
      fireEvent.scroll(preview);
      fireEvent.click(screen.getByRole('button', { name: '跳到最新步骤' }));
      expect(preview.scrollTop).toBe(224);
    } finally {
      scrollHeight.mockRestore();
    }
  });
});

it('tracks native context optimization as a run step, not a tool invocation', () => {
  const step = (status: string) => <RunProcessDisclosure blocks={[
    { type: 'tool_call', payload: { tool_name: 'context_compaction', status } },
  ]} active={status === 'running'} />;
  const { rerender } = render(step('running'));
  expect(screen.getByText('正在优化上下文…')).toBeVisible();
  rerender(step('succeeded'));
  fireEvent.click(screen.getByRole('button', { name: /^执行过程/ }));
  expect(screen.getByText('上下文已优化')).toBeVisible();
  expect(screen.queryByText(/次工具/)).not.toBeInTheDocument();
  rerender(step('failed'));
  expect(screen.getByText('上下文优化失败')).toBeVisible();
});

it('keeps the selected tool expanded when the preceding page supplies earlier steps', () => {
  const call = (id: string): ParsedA2uiBlock => ({
    type: 'tool_call', payload: { tool_call_id: id, tool_name: 'terminal', arguments: { command: id }, status: 'completed' },
  });
  const renderSteps = (ids: string[]) => <TooltipProvider>
    <RunProcessDisclosure blocks={ids.map(call)} active={false} />
  </TooltipProvider>;
  const { rerender } = render(renderSteps(['selected', 'next']));
  fireEvent.click(screen.getByRole('button', { name: /执行过程/ }));
  fireEvent.click(screen.getByRole('button', { name: /执行命令.*selected/ }));
  rerender(renderSteps(['earlier', 'selected', 'next']));
  expect(screen.getByRole('button', { name: /执行命令.*selected/ })).toHaveAttribute('aria-expanded','true');
  expect(screen.getByRole('button', { name: /执行命令.*earlier/ })).toHaveAttribute('aria-expanded','false');
  expect(screen.getByRole('button', { name: /执行命令.*next/ })).toHaveAttribute('aria-expanded','false');
});
