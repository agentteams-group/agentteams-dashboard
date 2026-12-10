import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
    const process = screen.getByTestId('run-process');
    expect(process).toHaveAttribute('data-state', 'closed');
    expect(screen.getByText('审批回归通过')).toBeVisible();
    expandProcess();
    expect(within(process).getByText('核对回归结果')).toBeVisible();
    expect(within(process).queryByText('+5 秒')).toBeNull();
    expect(within(process).queryByText('审批回归通过')).toBeNull();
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
    expect(screen.getByText('正在处理')).toBeInTheDocument();
    expect(screen.queryByText('先拆解需求')).toBeNull();
    expect(within(fold).getByRole('button', { name: '查看思考过程' })).toBeVisible();
  });

  it('keeps one process disclosure across a visible delivery file and conclusion', () => {
    renderBubble(makeMessage({
      runtime: 'codex', turnState: 'finalized',
      precomputedBlocks: [
        { type: 'thinking', content: '检查交付' },
        { type: 'attachment', payload: { url: 'mxc://server/report', filename: 'test-report.md', mimetype: 'text/markdown' } },
        { type: 'thinking', content: '确认测试结论' },
        { type: 'text', text: '独立测试通过，交给开发转为待审核。' },
      ],
    }));
    expect(screen.getAllByTestId('run-process')).toHaveLength(1);
    expect(screen.getByText('test-report.md')).toBeVisible();
    expect(screen.getByText('独立测试通过，交给开发转为待审核。')).toBeVisible();
    expandProcess();
    expect(screen.getByText('检查交付')).toBeVisible();
    expect(screen.getByText('确认测试结论')).toBeVisible();
  });

  it('folds a long-message attachment into the process panel', () => {
    renderBubble(
      makeMessage({
        runtime: 'qwenpaw',
        turnState: 'finalized',
        precomputedBlocks: [
          { type: 'text', text: '长消息叙述', inProcess: true },
          {
            type: 'attachment',
            inProcess: true,
            payload: { url: 'mxc://server/log', filename: 'log.txt', mimetype: 'text/plain' },
          },
          { type: 'text', text: '已完成' },
        ],
      }),
    );
    expect(screen.getByTestId('run-process')).toHaveAttribute('data-state', 'closed');
    expandProcess();
    const process = within(screen.getByTestId('run-process-preview'));
    expect(process.getByText('长消息叙述')).toBeInTheDocument();
    expect(process.getByText('log.txt')).toBeInTheDocument();
    expect(process.getByRole('link', { name: '下载 log.txt' })).toBeInTheDocument();
    expect(process.getByRole('button', { name: '查看 log.txt' })).toBeInTheDocument();
  });

  it('scrolls an over-long narration inside a bounded process panel', () => {
    renderBubble(
      makeMessage({
        runtime: 'qwenpaw',
        turnState: 'finalized',
        precomputedBlocks: [
          { type: 'text', text: '长'.repeat(2_000), inProcess: true },
          { type: 'text', text: '已完成' },
        ],
      }),
    );
    expandProcess();
    expect(screen.getByTestId('run-process-preview')).toHaveClass('max-h-32', 'overflow-y-auto');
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
  it('shows confirmed stopped status while preserving the partial response', () => {
    renderBubble(makeMessage({ content: '已经完成第一步', turnState: 'stopped', isStreaming: false }));
    expect(screen.getByText('已经完成第一步')).toBeInTheDocument();
    expect(screen.getByText('已停止')).toBeInTheDocument();
    expect(screen.queryByText('正在处理')).toBeNull();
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
