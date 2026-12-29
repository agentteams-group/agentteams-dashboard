import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { MessageBubble } from './MessageBubble';
import { clearToolCallLedger, countToolCalls24h } from '@/lib/tool-call-counter';
import type { DisplayMessage } from '@/hooks/use-matrix';

const markdownMock = vi.fn(({ content }: { content: string }) => <div>{content}</div>);
vi.mock('../markdown-message', () => ({
  MarkdownMessage: (props: { content: string }) => markdownMock(props),
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  clearToolCallLedger();
});

function makeMessage(overrides: Partial<DisplayMessage>): DisplayMessage {
  return {
    id: '$m1',
    sender: '@w-qwenpaw:server',
    senderShort: 'w-qwenpaw',
    content: '',
    timestamp: 0,
    type: 'm.text',
    isMe: false,
    rawContent: { msgtype: 'm.text' },
    ...overrides,
  };
}

function renderBubble(message: DisplayMessage) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <MessageBubble message={message} showSender={false} isContinuation={false} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

/** Finished runs start folded; open the process disclosure before inner assertions. */
function expandProcess() {
  fireEvent.click(screen.getByRole('button', { name: /^执行过程/ }));
}

describe('MessageBubble runtime chrome (AC-C7)', () => {
  it('renders stage breaks without adding Markdown spaces to the copied reply', async () => {
    const content = '校验完成\n创建团队';
    const stageMarkdown = '校验完成  \n创建团队';
    const onCopy = vi.fn();
    const message = makeMessage({
      runtime: 'codex', turnState: 'finalized', content, stageMarkdown,
      precomputedBlocks: [{ type: 'text', text: content }],
    });
    render(<QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <MessageBubble message={message} showSender={false} isContinuation={false} onCopy={onCopy} />
      </TooltipProvider>
    </QueryClientProvider>);
    expect(markdownMock).toHaveBeenCalledWith(expect.objectContaining({ content: stageMarkdown }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '复制' })); });
    expect(onCopy).toHaveBeenCalledWith(expect.objectContaining({ content }));
  });

  it('keeps a completed Codex summary behind the lightbulb beside the time', () => {
    renderBubble(makeMessage({
      runtime: 'codex', turnState: 'finalized', content: '答复',
      precomputedBlocks: [{ type: 'thinking', content: '核对可见仓库的范围' }, { type: 'text', text: '答复' }],
    }));
    const summary = screen.getByRole('button', { name: '推理摘要' });
    expect(summary.closest('[data-chat-message-footer]')).not.toBeNull();
    expect(summary.querySelector('svg.lucide-lightbulb')).toBeInTheDocument();
    expect(screen.queryByText('核对可见仓库的范围')).toBeNull();
    fireEvent.click(summary);
    expect(screen.getByText('核对可见仓库的范围')).toBeVisible();
    fireEvent.click(summary);
    expect(screen.queryByText('核对可见仓库的范围')).toBeNull();
  });

  it('shows the thinking preview without a visible heading or runtime badge', () => {
    renderBubble(
      makeMessage({
        content: 'Thinking:\n\n先拆解需求',
        runtime: 'qwenpaw',
        rawContent: { msgtype: 'm.notice' },
      }),
    );
    expect(screen.getByTestId('run-process')).toHaveAttribute('data-state', 'closed');
    expandProcess();
    expect(screen.getByRole('button', { name: '思考过程' })).toHaveTextContent('先拆解需求');
    expect(screen.queryByText('思考过程')).toBeNull();
    // Runtime badges were removed from the chat timeline (visual noise).
    expect(screen.queryByText('QwenPaw')).toBeNull();
  });

  it('keeps the thinking preview accessible when runtime is unknown', () => {
    renderBubble(makeMessage({ content: 'Thinking:\n\n先拆解需求', rawContent: { msgtype: 'm.notice' } }));
    expandProcess();
    expect(screen.getByRole('button', { name: '思考过程' })).toHaveTextContent('先拆解需求');
    expect(screen.queryByText('QwenPaw')).toBeNull();
  });

  it('renders tool_call cards without a runtime badge', () => {
    renderBubble(
      makeMessage({
        content: '🔧 **web_search**\n```json\n{"query":"状态"}\n```',
        runtime: 'hermes',
      }),
    );
    expandProcess();
    const card = screen.getByRole('button', { name: /网页搜索/ });
    expect(card).toHaveTextContent('等待中');
    expect(card).not.toHaveTextContent('Hermes');
  });

  it('marks keyword-heuristic tool calls as low confidence', () => {
    renderBubble(
      makeMessage({
        content: 'tool: web_search',
        runtime: 'hermes',
        rawContent: { msgtype: 'm.notice' },
      }),
    );
    // A heuristic `running` guess must not force the finished fold open.
    expect(screen.getByTestId('run-process')).toHaveAttribute('data-state', 'closed');
    expandProcess();
    expect(screen.getByLabelText('识别置信度低')).toBeInTheDocument();
  });

  it('keeps the event id behind the debug affordance with the full id and revision count', () => {
    renderBubble(
      makeMessage({
        content: 'Thinking:\n\n先拆解需求',
        runtime: 'qwenpaw',
        rawContent: { msgtype: 'm.notice' },
        eventId: '$root-event-id-1234567890',
        revisionCount: 2,
      }),
    );
    expandProcess();
    expect(screen.queryByTestId('event-chain-info')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '思考过程' }));
    fireEvent.click(screen.getByRole('button', { name: '查看消息详情' }));
    expect(screen.getByTestId('event-chain-info')).toHaveTextContent('$root-event-id-1234567890');
    expect(screen.getByText('编辑 2 次')).toBeInTheDocument();
  });
});

describe('MessageBubble live run progress', () => {
  it('shows elapsed time beside the sender and leaves the final answer outside the process', () => {
    const startedAt = Date.UTC(2026, 11, 1, 3);
    const { container } = renderBubble(makeMessage({
      runtime: 'codex', turnState: 'finalized', turnTiming: { startedAt, endedAt: startedAt + 42_000 },
      precomputedBlocks: [{ type: 'thinking', content: '核对回归结果', processTimestamp: startedAt + 5000 }, { type: 'text', text: '审批回归通过' }],
    }));
    expect(container.querySelector('[data-chat-message-meta]')).toHaveTextContent('耗时 42 秒');
    const trigger = screen.getByRole('button', { name: '推理摘要' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('核对回归结果')).toBeNull();
    expect(screen.getByText('审批回归通过')).toBeVisible();
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const popup = screen.getByRole('dialog', { name: '推理摘要' });
    expect(popup).toHaveTextContent('核对回归结果');
    expect(within(popup).queryByText('+5 秒')).toBeNull();
    expect(within(popup).queryByText('审批回归通过')).toBeNull();
  });
  it.each([false, true])('keeps the answer position across tool updates with acknowledgement=%s', (ack) => {
    vi.useFakeTimers();
    const client = new QueryClient();
    const bubble = (content: string, withStep: boolean) => (
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <MessageBubble showSender={false} isContinuation={false} message={makeMessage({
            runtime: 'codex', turnState: 'running', isStreaming: true, hasAnswerPreview: true, content,
            precomputedBlocks: [
              ...(ack ? [{ type: 'text' as const, text: '收到补充' }] : []),
              ...(withStep ? [{ type: 'tool_call' as const, payload: { tool_name: 'bash', status: 'succeeded' } }] : []),
              { type: 'text', text: content, isStreaming: true },
            ],
          })} />
        </TooltipProvider>
      </QueryClientProvider>
    );
    const { container, rerender } = render(bubble('第一段', false));
    act(() => { vi.advanceTimersByTime(64); });
    const answer = () => Array.from(container.querySelectorAll('[data-chat-bubble]')).at(-1);
    const original = answer();
    expect(original).toHaveTextContent('第一');
    rerender(bubble('第一段继续', true));
    expect(answer()).toBe(original);
    expect(answer()).toHaveTextContent('第一');
    act(() => { vi.advanceTimersByTime(160); });
    expect(answer()).toHaveTextContent('第一段继续');
    if (ack) expect(container.querySelector('[data-chat-bubble]')).toHaveTextContent('收到补充');
  });

  it('does not replay an answer when a tool update remounts a live run', () => {
    vi.useFakeTimers();
    const content = '正在核对运行环境。';
    const bubble = (revision: number) => (
      <QueryClientProvider client={new QueryClient()}>
        <TooltipProvider>
          <MessageBubble key={revision} showSender={false} isContinuation={false} message={makeMessage({
            runtime: 'codex', runId: 'tool-refresh', turnId: 'root-' + revision, turnState: 'running',
            isStreaming: true, hasAnswerPreview: true, content, revisionCount: revision,
            precomputedBlocks: [
              { type: 'tool_call', payload: { tool_name: 'bash', status: revision ? 'succeeded' : 'running' } },
              { type: 'text', text: content, isStreaming: true },
            ],
          })} />
        </TooltipProvider>
      </QueryClientProvider>
    );
    const { container, rerender } = render(bubble(0));
    act(() => { vi.advanceTimersByTime(600); });
    expect(container.querySelector('[data-chat-bubble]')).toHaveTextContent(content);
    rerender(bubble(1));
    expect(container.querySelector('[data-chat-bubble]')).toHaveTextContent(content);
  });

  it('preserves long formatted previews through plain tool edits and animates only new text', () => {
    vi.useFakeTimers();
    const client = new QueryClient();
    const prefix = '已完成本轮检查。'.repeat(300);
    const bubble = (revision: number, content: string) => (
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <MessageBubble key={revision} showSender={false} isContinuation={false} message={makeMessage({
            runtime: 'codex', runId: 'formatted-refresh', turnId: 'turn-' + revision, turnState: 'running',
            isStreaming: true, hasAnswerPreview: true, content, revisionCount: revision,
            formattedContent: revision === 0 ? '<p>' + content + '</p>' : undefined,
            precomputedBlocks: [
              { type: 'tool_call', payload: { tool_name: 'bash', status: 'running' } },
              { type: 'text', text: content, isStreaming: true },
            ],
          })} />
        </TooltipProvider>
      </QueryClientProvider>
    );
    const { container, rerender } = render(bubble(0, prefix));
    const answer = () => container.querySelector('[data-chat-bubble]')?.textContent;
    expect(answer()).toBe(prefix);
    for (let i = 1; i <= 35; i++) {
      rerender(bubble(i, prefix));
      expect(answer()).toBe(prefix);
    }
    const more = prefix + '下一步，检查交付结果。'.repeat(10);
    rerender(bubble(36, more));
    expect(answer()).toBe(prefix);
    act(() => { vi.advanceTimersByTime(1600); });
    expect(answer()).toBe(more);
  });

  it('keeps one processing indicator from the early preview through live steps until completion', () => {
    const client = new QueryClient();
    const text = { type: 'text' as const, text: '我先核对权限范围。' };
    const summary = { type: 'thinking' as const, content: '核对权限' };
    const tool = { type: 'tool_call' as const, payload: { tool_name: 'lookup', status: 'running' } };
    const bubble = (blocks: DisplayMessage['precomputedBlocks'], finished = false) => (
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <MessageBubble showSender isContinuation={false} message={makeMessage({
            runtime: 'codex', turnState: finished ? 'finalized' : 'running', isStreaming: !finished,
            content: text.text, hasAnswerPreview: true, precomputedBlocks: blocks,
          })} />
        </TooltipProvider>
      </QueryClientProvider>
    );
    const { rerender } = render(bubble([text]));
    expect(screen.getByRole('status')).toHaveTextContent('处理中');
    expect(screen.getByRole('status').querySelector('svg')).toBeInTheDocument();
    expect(screen.queryByTestId('run-process')).toBeNull();
    expect(screen.queryByRole('button', { name: /^处理中/ })).toBeNull();
    for (const blocks of [[text, summary], [summary, text], [text, tool]]) {
      rerender(bubble(blocks));
      expect(screen.getAllByText('处理中')).toHaveLength(1);
      expect(screen.getByTestId('run-process')).toHaveAttribute('data-state', 'open');
      expect(screen.getByRole('button', { name: /^处理中/ })).toBeVisible();
    }
    rerender(bubble([summary, text], true));
    expect(screen.queryByText('处理中')).toBeNull();
    expect(screen.getByRole('button', { name: '推理摘要' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('核对权限')).toBeNull();
  });

  it('opens the process fold while the turn is still pending', () => {
    renderBubble(
      makeMessage({
        content: '',
        runtime: 'qwenpaw',
        turnState: 'pending',
        precomputedBlocks: [
          { type: 'thinking', content: '先拆解需求' },
          { type: 'tool_call', payload: { tool_name: 'execute_shell_command' } },
        ],
      }),
    );
    const fold = screen.getByTestId('run-process');
    expect(fold).toHaveAttribute('data-state', 'open');
    expect(screen.getByRole('button', { name: /^处理中/ })).toBeInTheDocument();
    expect(screen.queryByText('先拆解需求')).toBeNull();
    expect(within(fold).getByRole('button', { name: '查看思考过程' })).toBeVisible();
  });

  it('combines steps above a visible delivery file', () => {
    renderBubble(makeMessage({
      runtime: 'codex', turnState: 'finalized',
      precomputedBlocks: [
        { type: 'thinking', content: '检查交付' },
        { type: 'attachment', payload: { url: 'mxc://server/report', filename: 'test-report.md', mimetype: 'text/markdown' } },
        { type: 'thinking', content: '确认测试结论' },
        { type: 'text', text: '独立测试通过，交给开发转为待审核。' },
      ],
    }));
    const group = screen.getByTestId('run-process');
    const file = screen.getByText('test-report.md');
    expect(file).toBeVisible();
    expect(group.compareDocumentPosition(file) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('独立测试通过，交给开发转为待审核。')).toBeVisible();
    fireEvent.click(within(group).getByRole('button', { name: /^执行过程/ }));
    expect(within(group).getByText('检查交付')).toBeVisible();
    expect(within(group).getByText('确认测试结论')).toBeVisible();
  });

  it('keeps a long-message attachment and narration visible with the process collapsed', () => {
    renderBubble(
      makeMessage({
        runtime: 'qwenpaw',
        turnState: 'interrupted',
        precomputedBlocks: [
          { type: 'thinking', content: '核对记录' },
          { type: 'text', text: '长消息叙述', isIntermediate: true },
          {
            type: 'attachment',
            isIntermediate: true,
            payload: { url: 'mxc://server/log', filename: 'log.txt', mimetype: 'text/plain' },
          },
          { type: 'text', text: '已完成' },
        ],
      }),
    );
    expect(screen.getByTestId('run-process')).toHaveAttribute('data-state', 'closed');
    expect(screen.getByText('长消息叙述')).toBeVisible();
    expect(screen.getByText('log.txt')).toBeVisible();
    expect(screen.getByRole('link', { name: '下载 log.txt' })).toBeVisible();
    expect(screen.getByRole('button', { name: '查看 log.txt' })).toBeVisible();
    expandProcess();
    const process = within(screen.getByTestId('run-process-preview'));
    expect(process.queryByText('长消息叙述')).not.toBeInTheDocument();
    expect(process.queryByText('log.txt')).not.toBeInTheDocument();
  });

  it('keeps all live steps in one disclosure above the latest narration', () => {
    const { container } = renderBubble(makeMessage({
      runtime: 'qwenpaw', turnState: 'running',
      precomputedBlocks: [
        { type: 'text', text: '收到，先核对四个文件。', isIntermediate: true },
        ...Array.from({ length: 4 }, (_, i) => ({
          type: 'tool_call' as const, payload: { tool_call_id: `read-${i}`, tool_name: 'read_file', status: 'succeeded' },
        })),
        { type: 'text', text: '四个文件都核对过了，接下来验证配置。', isIntermediate: true },
        { type: 'text', text: '正在读取当前设置。', isIntermediate: true },
        { type: 'tool_call', payload: { tool_name: 'read_file', status: 'running' } },
      ],
    }));
    const message = container.querySelector<HTMLElement>('[data-chat-message="agent"]')!;
    const group = within(message).getByTestId('run-process');
    const update = within(message).getByText('四个文件都核对过了，接下来验证配置。');
    expect(group.compareDocumentPosition(update) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(group).toHaveAttribute('data-state', 'open');
    expect(group).toHaveTextContent('5 次工具');
    expect(within(message).getByText('正在读取当前设置。')).toBeVisible();
    const narration = within(group).getByText('收到，先核对四个文件。', { selector: 'summary span' });
    expect(narration.closest('details')).not.toHaveAttribute('open');
    fireEvent.click(within(group).getByRole('button', { name: /处理中/ }));
    expect(group).toHaveAttribute('data-state', 'closed');
    expect(update).toBeVisible();
  });

  it('folds earlier prose and tools together when the final answer arrives', async () => {
    const client = new QueryClient();
    const intermediate = '清单已获取。\n\n这一行只在展开中间正文后显示。';
    const previous = makeMessage({
      runtime: 'qwenpaw', turnState: 'running',
      precomputedBlocks: [
        { type: 'thinking', content: '读取任务上下文' },
        { type: 'text', text: intermediate, isIntermediate: true },
        { type: 'tool_call', payload: { tool_name: 'read_file', status: 'succeeded' } },
      ],
    });
    const bubble = (message: DisplayMessage) => (
      <QueryClientProvider client={client}>
        <TooltipProvider><MessageBubble message={message} showSender={false} isContinuation={false} /></TooltipProvider>
      </QueryClientProvider>
    );
    const { rerender } = render(bubble(previous));
    expect(screen.getByTestId('run-process')).toHaveAttribute('data-state', 'open');
    expect(screen.getByText(intermediate.replaceAll(/\s+/g, ' '))).toBeVisible();

    const answer = '部署结果已确认。';
    rerender(bubble({...previous, content: answer, turnState: 'finalized', precomputedBlocks: [
      ...previous.precomputedBlocks!,
      { type: 'attachment', payload: { url: 'mxc://server/log', filename: 'report.md', mimetype: 'text/markdown' } },
      { type: 'text', text: answer },
    ]}));
    expect(screen.getByTestId('run-process')).toHaveAttribute('data-state', 'closed');
    expect(screen.queryByText('清单已获取。')).not.toBeInTheDocument();
    expect(await screen.findByText(answer)).toBeVisible();
    expect(screen.getByText('report.md')).toBeVisible();
    expandProcess();
    const preview = within(screen.getByTestId('run-process-preview'));
    const step = preview.getByText('清单已获取。').closest('details');
    expect(step).not.toHaveAttribute('open');
    expect(preview.getByText(/这一行只在展开中间正文后显示/)).not.toBeVisible();
    fireEvent.click(preview.getByText('清单已获取。'));
    expect(preview.getByText(/这一行只在展开中间正文后显示/)).toBeVisible();
  });

  it('keeps the sender row free of runtime and status chips', () => {
    render(
      <TooltipProvider>
        <MessageBubble
          message={makeMessage({
            senderShort: 'ceshi',
            runtime: 'qwenpaw',
            workerName: 'ceshi',
            agentStatus: 'success',
            isStreaming: true,
            content: '结果',
          })}
          showSender
          isContinuation={false}
        />
      </TooltipProvider>,
    );
    expect(screen.getByText('ceshi')).toBeInTheDocument();
    expect(screen.queryByText('QwenPaw')).toBeNull();
    expect(screen.queryByText('streaming')).toBeNull();
    expect(screen.queryByText('已完成')).toBeNull();
  });
});

describe('MessageBubble run-ending states (AC-C6)', () => {
  it('marks a completed process once and retains the reply', () => {
    renderBubble(makeMessage({
      content: '已回复', turnState: 'finalized', runCompleted: true,
      precomputedBlocks: [
        { type: 'tool_call', payload: { tool_name: 'read', status: 'succeeded' } },
        { type: 'text', text: '已回复' },
      ],
    }));
    expect(screen.getByLabelText('执行已完成')).toBeInTheDocument();
    expect(screen.getByText('已回复')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each(['failed', 'cancelled'])('renders the end/%s title', kind => {
    renderBubble(makeMessage({
      turnState: 'finalized', precomputedBlocks: [{ type: 'end', payload: { kind, title: '结束原因' } }],
    }));
    expect(screen.getByTestId(`run-ending-${kind}`)).toHaveTextContent('结束原因');
  });

  it('shows confirmed stopped status while preserving the partial response', () => {
    renderBubble(makeMessage({ content: '已经完成第一步', turnState: 'stopped', isStreaming: false }));
    expect(screen.getByText('已经完成第一步')).toBeInTheDocument();
    expect(screen.getByText('已停止')).toBeInTheDocument();
    expect(screen.queryByText('处理中')).toBeNull();
  });

  it('renders 已取消 as a warning strip', () => {
    renderBubble(makeMessage({ content: '已取消' }));
    expect(screen.getByTestId('run-ending-cancelled')).toHaveTextContent('任务已取消');
  });

  it('renders 处理异常 as a danger strip', () => {
    renderBubble(makeMessage({ content: '处理异常' }));
    expect(screen.getByTestId('run-ending-failed')).toHaveTextContent('任务异常');
  });

  it('renders 已处理 as a quiet line', () => {
    renderBubble(makeMessage({ content: '已处理' }));
    expect(screen.getByTestId('run-ending-quiet')).toHaveTextContent('已处理（无回复）');
  });

  it('keeps my own 已取消 as a normal text bubble', () => {
    renderBubble(makeMessage({ content: '已取消', isMe: true, sender: '@me:server' }));
    expect(screen.queryByTestId('run-ending-cancelled')).toBeNull();
    expect(screen.getByText('已取消')).toBeInTheDocument();
  });
});

describe('MessageBubble tool-call counting (§6.3)', () => {
  it('records tool_call blocks against the owning worker', () => {
    renderBubble(
      makeMessage({
        content: '🔧 **web_search**\n```json\n{"query":"状态"}\n```',
        eventId: '$evt-tools',
        workerName: 'worker-a',
      }),
    );
    expect(countToolCalls24h('worker-a')).toBe(1);
  });

  it('does not count while the message is still streaming', () => {
    renderBubble(
      makeMessage({
        content: '🔧 **web_search**\n```json\n{"query":"状态"}\n```',
        eventId: '$evt-streaming',
        workerName: 'worker-a',
        isStreaming: true,
      }),
    );
    expect(countToolCalls24h('worker-a')).toBe(0);
  });

  it('skips counting when the sender has no worker mapping', () => {
    renderBubble(
      makeMessage({
        content: '🔧 **web_search**\n```json\n{"query":"状态"}\n```',
        eventId: '$evt-unmapped',
      }),
    );
    expect(countToolCalls24h('worker-a')).toBe(0);
  });
});
