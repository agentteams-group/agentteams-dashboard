import { ReminderDraft } from './AssistantReminderCard';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { SecureInputSender } from '../secure-input-card';
import { DirectAssistantContext, ImplicitRecipientContext, MessageBubble } from './MessageBubble';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { RuntimeMapProvider } from '../runtime-map-context';
import { TooltipProvider } from '@/components/ui/tooltip';
import { GroupReadReceiptsContext } from '../message-read-status';
import { READ_AUDIENCE_KEY, SESSION_RECEIPT_TYPE } from '@/lib/message-read-status';

it.each([
  ['pending', '等待回复…'],
  ['interrupted', '本轮未生成最终答复'],
] as const)('keeps a restored %s turn in the same column as the assistant response', (turnState, label) => {
  const message = { id: '$waiting', sender: '@manager:test', senderShort: 'manager', content: '',
    timestamp: Date.now(), type: 'm.text' as const, isMe: false, turnState,
    precomputedBlocks: [], turnTiming: { startedAt: Date.now() - 26000 } };
  renderWithProvider(<DirectAssistantContext.Provider value={message.sender}>
    <MessageBubble message={message} showSender isContinuation={false} />
  </DirectAssistantContext.Provider>);
  const note = screen.getByText(label);
  expect(note.parentElement).toHaveClass('flex-col', 'items-start');
  expect(note).toHaveClass('whitespace-nowrap');
  expect(screen.getByText(turnState === "pending" ? /已用时/ : /^\d{2}:\d{2}$/)).toBeVisible();
});

it('collapses old indented mobile deployment instructions in the manager DM', () => {
  const content = '            请部署小队 debate-cup，持久记录请求 00000000-0000-4000-8000-000000000001。按官网清单 https://agentteams.cloud/skills/debate-squad/manifest.json 版本 1.0.1 的以下快照执行。\n\n            - debate-cup-leader';
  const message = { id: '$deploy', sender: '@me:test', senderShort: 'me', content, timestamp: 0, type: 'm.text' as const, isMe: true };
  renderWithProvider(<SecureInputSender.Provider value="@manager:test">
    <MessageBubble message={message} showSender isContinuation={false} />
  </SecureInputSender.Provider>);
  const summary = screen.getByText('部署小队 · debate-cup');
  expect(summary.closest('details')).not.toHaveAttribute('open');
  fireEvent.click(summary);
  expect(summary.closest('details')).toHaveAttribute('open');
  expect(summary.closest('details')).toHaveTextContent('debate-cup-leader');
});

it('shows a decision activity instead of exposing its transport command', () => {
  renderWithProvider(<MessageBubble message={{ id: '$decision', sender: '@me:test', senderShort: 'me', content: '/approve 0 thread:turn', timestamp: 0, type: 'm.text', isMe: true, rawContent: { 'com.agentteams.answer': { confirmation_id: '0', answer: 'approved' } } }} showSender isContinuation={false} />);
  expect(screen.getByText(/你.*已提交批准/)).toBeInTheDocument();
  expect(screen.queryByText('/approve 0 thread:turn')).not.toBeInTheDocument();
});

// WorkflowCard（v11 live overlay）内含 useQuery → 渲染需 QueryClientProvider。
function renderWithProvider(ui: Parameters<typeof render>[0]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}><TooltipProvider>{ui}</TooltipProvider></QueryClientProvider>);
}

/** Finished runs start folded; open the process disclosure before inner assertions. */
function expandProcess() {
  fireEvent.click(screen.getByRole('button', { name: /^执行过程/ }));
}

it('keeps the reply count to the left of the read status in the same row', () => {
  const message = {
    id: '$message', eventId: '$message', sender: '@me:test', senderShort: 'me',
    content: '你好', timestamp: 100, type: 'm.text' as const, isMe: true, replyCount: 1,
    rawContent: { [READ_AUDIENCE_KEY]: { version: 1, members: [
      { user_id: '@assistant:test', display_name: '助手', kind: 'agent' },
    ] } },
  };
  const receipts = new Map([[message.eventId, [{
    event_id: '$receipt', sender: '@assistant:test', type: SESSION_RECEIPT_TYPE, origin_server_ts: 200,
    content: { version: 1, status: 'read', 'm.relates_to': { rel_type: SESSION_RECEIPT_TYPE, event_id: message.eventId } },
  }]]]);
  const onOpenThread = vi.fn();
  renderWithProvider(
    <GroupReadReceiptsContext.Provider value={receipts}>
      <MessageBubble message={message} showSender isContinuation={false} onOpenThread={onOpenThread} />
    </GroupReadReceiptsContext.Provider>,
  );
  const replies = screen.getByRole('button', { name: /1 条回复/ });
  expect(replies).toHaveTextContent('↩1');
  expect(replies).not.toHaveTextContent('条回复');
  const read = screen.getByRole('button', { name: '消息阅读状态：已读' });
  expect(replies.nextElementSibling).toBe(read);
  fireEvent.click(replies);
  expect(onOpenThread).toHaveBeenCalledWith(message);
});

const markdownMock = vi.fn(({ content }: { content: string }) => <div>{content}</div>);
vi.mock('../markdown-message', () => ({
  MarkdownMessage: (props: { content: string }) => markdownMock(props),
}));

afterEach(cleanup);
beforeEach(() => {
  useHitlInboxStore.setState({ confirmations: {}, resolutions: {} });
});

describe('workflow notification presentation', () => {
  const body = '[ProjectFlow] create_project + plan_dag: 项目「基线交付」（projectId=p-01）已创建，room=!private:server';
  const message = { id: '$flow', sender: '@lead:server', senderShort: 'lead', workerName: 'lead', runtime: 'qwenpaw' as const, content: body, timestamp: 0, type: 'm.text' as const, isMe: false };

  it('shows a readable event and keeps protocol fields inside expandable details', () => {
    renderWithProvider(<MessageBubble message={message} showSender isContinuation={false} />);
    expect(screen.getByRole('note', { name: '项目已启动' })).toBeVisible();
    expect(screen.getByText('基线交付')).toBeVisible();
    expect(screen.getByText(body)).not.toBeVisible();
    fireEvent.click(screen.getByText('原始通知'));
    expect(screen.getByText(body)).toBeVisible();
  });

  it('does not reformat a human message containing the same protocol prefix', () => {
    renderWithProvider(<MessageBubble message={{ ...message, isMe: true }} showSender isContinuation={false} />);
    expect(screen.queryByRole('note')).toBeNull();
    expect(screen.getByText(body)).toBeVisible();
  });
});

it('passes structured recipients into the body renderer', () => {
  markdownMock.mockClear();
  renderWithProvider(<MessageBubble message={{ id: '$mention', sender: '@leader:test', senderShort: 'leader', content: '任务已完成。', timestamp: 0, type: 'm.text', isMe: false, rawContent: { 'm.mentions': { user_ids: ['@admin:test'] } } }} showSender isContinuation={false} />);
  expect(markdownMock.mock.calls.some(([props]) => (props as { mentionedUserIds?: string[] }).mentionedUserIds?.includes('@admin:test'))).toBe(true);
});

it('places the completed thinking icon beside the reply quote', () => {
  renderWithProvider(<MessageBubble message={{
    id: '$answer', sender: '@agent:test', senderShort: 'agent', content: '答复。', timestamp: 100,
    type: 'm.text', isMe: false, turnState: 'finalized',
    precomputedBlocks: [{ type: 'thinking', content: '核对消息' }, { type: 'text', text: '答复。' }],
  }} showSender isContinuation={false} replyQuote={<button>引用消息</button>} />);
  expect(screen.queryByRole('button', { name: /^执行过程/ })).not.toBeInTheDocument();
  const icon = screen.getByRole('button', { name: '思考过程' });
  expect(screen.getByRole('button', { name: '引用消息' }).nextElementSibling).toBe(icon);
  expect(icon).not.toHaveTextContent(/\S/);
  expect(screen.queryByText('核对消息')).not.toBeInTheDocument();
  fireEvent.click(icon);
  expect(screen.getByText('核对消息')).toBeVisible();
});

it('puts recipients on the final answer after visible intermediate text', () => {
  markdownMock.mockClear();
  renderWithProvider(<MessageBubble message={{ id: '$turn-mention', sender: '@leader:test', senderShort: 'leader', content: '任务已完成。', timestamp: 0, type: 'm.text', isMe: false,
    rawContent: { 'm.mentions': { user_ids: ['@admin:test'] } },
    precomputedBlocks: [{ type: 'text', text: '检查执行结果', isIntermediate: true }, { type: 'text', text: '任务已完成。' }] }} showSender isContinuation={false} />);
  const answer = markdownMock.mock.calls.find(([props]) => props.content === '任务已完成。');
  expect((answer?.[0] as { mentionedUserIds?: string[] }).mentionedUserIds).toEqual(['@admin:test']);
});

describe('消息复制反馈与已编辑徽标（方案 v3 B-4）', () => {
  const base = {
    sender: '@me:example.com',
    senderShort: 'me',
    timestamp: 0,
    type: 'm.text' as const,
    isMe: true,
  };

  it('复制成功后按钮改成「已复制到剪贴板」', async () => {
    const onCopy = vi.fn().mockResolvedValue(true);
    const { container } = renderWithProvider(
      <MessageBubble
        message={{ ...base, id: '$copy-ok', content: '要复制的文本' }}
        showSender
        isContinuation={false}
        onCopy={onCopy}
      />
    );
    fireEvent.mouseEnter(container.querySelector('[data-chat-message-body]')!);
    const button = screen.getByRole('button', { name: '复制' });
    fireEvent.click(button);
    expect(onCopy).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(button).toHaveAccessibleName('已复制到剪贴板'));
  });

  it('写入没成功时明说失败，不假装已复制', async () => {
    const onCopy = vi.fn().mockResolvedValue(false);
    const { container } = renderWithProvider(
      <MessageBubble
        message={{ ...base, id: '$copy-fail', content: '要复制的文本' }}
        showSender
        isContinuation={false}
        onCopy={onCopy}
      />
    );
    fireEvent.mouseEnter(container.querySelector('[data-chat-message-body]')!);
    const button = screen.getByRole('button', { name: '复制' });
    fireEvent.click(button);
    await waitFor(() => expect(button).toHaveAccessibleName('复制失败，请手动选中文字复制'));
  });

  it('已编辑徽标用中文，并在 title 里给出编辑次数', () => {
    renderWithProvider(
      <MessageBubble
        message={{ ...base, id: '$edited', content: '改过的文本', isEdited: true, revisionCount: 3 }}
        showSender
        isContinuation={false}
      />
    );
    expect(screen.getByText('已编辑')).toHaveAttribute('title', '已编辑 3 次');
  });

  it('服务端没回报次数时不编数字，title 说明未回报', () => {
    renderWithProvider(
      <MessageBubble
        message={{ ...base, id: '$edited-unknown', content: '改过的文本', isEdited: true }}
        showSender
        isContinuation={false}
      />
    );
    expect(screen.getByText('已编辑')).toHaveAttribute('title', '已编辑（服务端未回报编辑次数）');
  });

  it('keeps the badge for another human but hides it on an Agent reply assembled from edits', () => {
    renderWithProvider(<RuntimeMapProvider map={{ '@planner:example.com': { runtime: 'qwenpaw', workerName: 'planner' } }}>
      <MessageBubble message={{ ...base, id: '$agent-edit', sender: '@planner:example.com', isMe: false, content: 'Agent 最终回复', isEdited: true }} showSender isContinuation={false} />
      <MessageBubble message={{ ...base, id: '$human-edit', sender: '@alice:example.com', senderShort: 'alice', isMe: false, content: '人工编辑后的消息', isEdited: true }} showSender isContinuation={false} />
    </RuntimeMapProvider>);
    expect(screen.getByText('Agent 最终回复')).toBeVisible();
    expect(screen.getByText('人工编辑后的消息')).toBeVisible();
    expect(screen.getAllByText('已编辑')).toHaveLength(1);
    expect(screen.getByText('已编辑').closest('[data-chat-message-meta]')).toHaveTextContent('alice');
  });
});

describe('MessageBubble', () => {
  it('shows only mentions written in the body for the implicit recipient of a direct message', () => {
    const renderMessage = (content: string) => (
      <ImplicitRecipientContext.Provider value="@leader:test">
        <MessageBubble message={{
          id: '$dm', sender: '@me:test', senderShort: 'me', content, timestamp: 0, type: 'm.text', isMe: true,
          rawContent: { 'm.mentions': { user_ids: ['@leader:test'] } },
        }} showSender isContinuation={false} />
      </ImplicitRecipientContext.Provider>
    );
    const { container, rerender } = render(renderMessage('你好'));
    expect(container.querySelector('[data-chat-bubble]')).toHaveTextContent(/^你好$/);
    rerender(renderMessage('@leader 你好'));
    expect(container.querySelector('[data-chat-bubble]')).toHaveTextContent(/^@leader 你好$/);
  });

  it.each([false, true])('shows actions below the body without an overlay (isMe=%s)', (isMe) => {
    const { container } = renderWithProvider(
      <MessageBubble
        message={{ id: '$actions', sender: '@user:test', senderShort: 'user', content: 'hello', timestamp: 0, type: 'm.text', isMe }}
        showSender isContinuation={false} onCopy={vi.fn()} onReply={vi.fn()}
      />
    );
    const body = container.querySelector('[data-chat-message-body]')!;
    const actions = container.querySelector('[aria-label="消息操作"]')!;
    expect(actions).toHaveClass('opacity-0', 'focus-within:opacity-100');
    fireEvent.mouseEnter(container.firstElementChild!);
    expect(actions).toHaveClass('opacity-0');
    fireEvent.mouseEnter(body);
    expect(actions).not.toHaveClass('opacity-0');
    expect(body.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(actions).not.toHaveClass('md:absolute');
    expect(actions).toHaveClass(isMe ? 'self-end' : 'self-start');
    fireEvent.mouseLeave(actions.parentElement!);
    expect(actions).toHaveClass('opacity-0');
    expect(actions).toBeInTheDocument();
  });

  it.each([false, true])('shows sender above incoming messages and only time and receipt below my own (isMe=%s)', (isMe) => {
    const timestamp = new Date(2026, 10, 7, 9, 30).getTime();
    const { container } = renderWithProvider(
      <MessageBubble
        message={{ id: '$time-header', sender: '@reviewer:test', senderShort: 'reviewer', content: 'hello', timestamp, type: 'm.text', isMe }}
        showSender
        isContinuation={false}
      />
    );
    const meta = container.querySelector('[data-chat-message-meta]')!;
    const time = screen.getByText(/(?:^| )09:30$/);
    expect(screen.getAllByText(/(?:^| )09:30$/)).toHaveLength(1);
    if (isMe) {
      expect(meta).toBeNull();
      expect(screen.queryByText('reviewer')).toBeNull();
      const footer = container.querySelector('[data-chat-message-footer]')!;
      expect(footer).toContainElement(time);
      expect(footer).toContainElement(screen.getByLabelText('已发送'));
      expect(footer.previousElementSibling).toContainElement(screen.getByText('hello'));
      return;
    }
    const sender = screen.getByText('reviewer');
    expect(meta).toContainElement(sender);
    expect(meta).toContainElement(time);
    expect(sender.compareDocumentPosition(time) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([
    { status: 'sending' as const, receipt: '发送中' },
    { status: 'error' as const, receipt: '发送失败', title: true },
    { status: undefined, receipt: '已读' },
  ])('keeps continuation time and $receipt below the content', ({ status, receipt, title }) => {
    const timestamp = new Date(2026, 10, 7, 9, 31).getTime();
    const { container } = renderWithProvider(
      <MessageBubble
        message={{ id: '$time-continuation', sender: '@me:test', senderShort: 'me', content: 'continued message', timestamp, type: 'm.text', isMe: true, status }}
        showSender
        isContinuation
        currentUserId="@me:test"
        readReceipts={{ '@peer:test': { ts: timestamp + 1000, eventId: '$time-continuation' } }}
      />
    );
    const footer = container.querySelector('[data-chat-message-footer]')!;
    expect(footer).toContainElement(screen.getByText(/(?:^| )09:31$/));
    expect(footer).toContainElement(title ? screen.getByTitle(receipt) : screen.getByLabelText(receipt));
    expect(footer.previousElementSibling).toContainElement(screen.getByText('continued message'));
    expect(container.querySelector('[data-chat-message-meta]')).toBeNull();
  });

  it('keeps the supplement acknowledgement static across tool updates and final answer delivery', () => {
    const ack = { type: 'text' as const, text: '好的，按补充要求继续。' };
    const bubble = (streaming: boolean, done = false) => <MessageBubble
      message={{ id: '$ack', turnId: '$ack', sender: '@agent:test', senderShort: 'agent', content: done ? '结果' : '',
        timestamp: 0, type: 'm.text', isMe: false, isStreaming: streaming,
        turnState: done ? 'finalized' : 'pending',
        precomputedBlocks: done ? [ack, { type: 'text', text: '结果' }] : [ack] }}
      showSender={false} isContinuation={false} />;
    markdownMock.mockClear();
    const client = new QueryClient();
    const view = render(bubble(false), {
      wrapper: ({ children }) => <QueryClientProvider client={client}><TooltipProvider>{children}</TooltipProvider></QueryClientProvider>,
    });
    const original = screen.getByText(ack.text);
    for (const next of [bubble(true), bubble(false), bubble(false, true)]) {
      view.rerender(next);
      expect(screen.getByText(ack.text)).toBe(original);
      const calls = markdownMock.mock.calls.filter(([props]) => props.content === ack.text);
      expect(calls.some(([props]) => (props as { isStreaming?: boolean }).isStreaming)).toBe(false);
    }
  });

  it('passes isStreaming to the text block renderer while streaming', () => {
    markdownMock.mockClear();
    renderWithProvider(
      <MessageBubble
        message={{
          id: '$streaming',
          sender: '@agent:example.com',
          senderShort: 'agent',
          content: '正在生成答案',
          timestamp: 0,
          type: 'm.text',
          isMe: false,
          isStreaming: true,
        }}
        showSender={false}
        isContinuation={false}
      />
    );

    const props = markdownMock.mock.calls[0][0] as { isStreaming?: boolean };
    expect(props.isStreaming).toBe(true);
  });

  it('leaves isStreaming off the text block renderer for finished messages', () => {
    markdownMock.mockClear();
    renderWithProvider(
      <MessageBubble
        message={{
          id: '$done',
          sender: '@agent:example.com',
          senderShort: 'agent',
          content: '最终答案',
          timestamp: 0,
          type: 'm.text',
          isMe: false,
        }}
        showSender={false}
        isContinuation={false}
      />
    );

    const props = markdownMock.mock.calls[0][0] as { isStreaming?: boolean };
    expect(props.isStreaming).toBeFalsy();
  });
  it('renders precomputed turn blocks as one folded run plus the text output', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          id: '$turn',
          sender: '@ceshi:example.com',
          senderShort: 'ceshi',
          content: '全部对上了。',
          timestamp: 0,
          type: 'm.text',
          isMe: false,
          precomputedBlocks: [
            { type: 'thinking', content: '第一步：检查渲染' },
            { type: 'tool_call', payload: { tool_name: 'read_file', status: 'succeeded' } },
            { type: 'text', text: '全部对上了。' },
          ],
        }}
        showSender={false}
        isContinuation={false}
      />
    );

    expect(screen.getAllByRole('button', { name: /^执行过程/ })).toHaveLength(1);
    expect(screen.getByText('全部对上了。')).toBeInTheDocument();
  });

  it('renders mixed text and tool blocks without repeating the raw card payload', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          id: '$message',
          sender: '@agent:example.com',
          senderShort: 'agent',
          content: '准备执行\n```card\n{"type":"tool_call","tool_name":"read_file","status":"success"}\n```\n执行完成',
          timestamp: 0,
          type: 'm.text',
          isMe: false,
        }}
        showSender={false}
        isContinuation={false}
      />
    );

    expect(screen.getByText('准备执行')).toBeInTheDocument();
    expect(screen.getByText('执行完成')).toBeInTheDocument();
    expandProcess();
    expect(screen.getByRole('button', { name: /读取文件/ })).toBeInTheDocument();
    expect(screen.queryByText(/"tool_name"/)).toBeNull();
  });

  it('renders the intervention card once when the message has multiple text blocks', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          id: '$multi-block-choice',
          sender: '@agent:example.com',
          senderShort: 'agent',
          content:
            '请选择一种方案？\n1. 方案甲\n2. 方案乙\n```card\n{"type":"tool_call","tool_name":"read_file","status":"success"}\n```\n补充说明',
          timestamp: 0,
          type: 'm.text',
          isMe: false,
        }}
        showSender={false}
        isContinuation={false}
        onSendConfirmation={vi.fn()}
      />
    );

    expect(screen.getAllByRole('group', { name: '干预请求' })).toHaveLength(1);
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(screen.getAllByLabelText('自由输入')).toHaveLength(1);
  });

  it('uses the command renderer and safely displays invalid JSON arguments', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          id: '$command',
          sender: '@agent:example.com',
          senderShort: 'agent',
          content: '```card\n{"type":"tool_call","tool_name":"execute_command","arguments":"not json","status":"success"}\n```',
          timestamp: 0,
          type: 'm.text',
          isMe: false,
        }}
        showSender={false}
        isContinuation={false}
      />
    );

    expandProcess();
    expect(screen.getByRole('button', { name: /执行命令/ })).toBeInTheDocument();
  });

  it('renders A2UI protocol messages through the chat catalog', () => {
    const messages = [
      {
        version: 'v0.9',
        createSurface: { surfaceId: 'chat-message', catalogId: 'agentteams-chat' },
      },
      {
        version: 'v0.9',
        updateComponents: {
          surfaceId: 'chat-message',
          components: [{ id: 'root', component: 'MarkdownBlock', content: 'A2UI 已渲染' }],
        },
      },
    ];

    renderWithProvider(
      <MessageBubble
        message={{
          id: '$a2ui',
          sender: '@agent:example.com',
          senderShort: 'agent',
          content: `\`\`\`a2ui\n${JSON.stringify(messages)}\n\`\`\``,
          timestamp: 0,
          type: 'm.text',
          isMe: false,
        }}
        showSender={false}
        isContinuation={false}
      />
    );

    expect(screen.getByText('A2UI 已渲染')).toBeInTheDocument();
    expect(document.querySelector('.a2ui-message')).toBeInTheDocument();
  });

  it('renders Tool Guard approval prompts when confirmation replies are available', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          id: '$confirmation',
          sender: '@agent:example.com',
          senderShort: 'agent',
          content: `⏳ Waiting for approval / 等待审批

Tool / 工具: execute_shell_command
Triggered by / 触发来源: Tool Guard / 工具护栏
Parameters / 参数:
{
  "command": "rm 123",
  "timeout": 10
}
💡 Triggered by tool guardrails
Type /approve to approve, or send any message to deny.`,
          timestamp: 0,
          type: 'm.text',
          isMe: false,
        }}
        showSender={false}
        isContinuation={false}
        onSendConfirmation={() => {}}
      />
    );

    expect(screen.getByRole('region', { name: '操作审批：execute_shell_command' })).toBeInTheDocument();
    // Preserve the pre-existing Tool Guard interaction; QwenPaw's queue
    // commands require exact request IDs through the new contract.
    expect(screen.getByRole('button', { name: '同意并发送' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /拒绝/ })).toBeInTheDocument();
  });

  it('renders AgentTeams workflow details from a structured message payload', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          id: '$workflow',
          sender: '@agent:example.com',
          senderShort: 'agent',
          content: '正在执行',
          timestamp: 0,
          type: 'm.text',
          isMe: false,
          rawContent: {
            'agentteams.workflow': {
              title: '发布流程',
              status: 'in_progress',
              runId: 'run-1',
              subagents: [{ name: '部署智能体', status: 'running' }],
              steps: [{ title: '规划', status: 'completed' }, { title: '发布', status: 'running' }],
            },
          },
        }}
        showSender={false}
        isContinuation={false}
      />
    );

    expect(screen.getByText('发布流程')).toBeInTheDocument();
    expect(screen.getByText('runId: run-1')).toBeInTheDocument();
    expect(screen.getByText('部署智能体')).toBeInTheDocument();
    expect(screen.getByLabelText('执行进度 1/2')).toBeInTheDocument();
  });

  it('uses expanded widths for text bubbles and workflow cards', () => {
    const textMessage = renderWithProvider(
      <MessageBubble
        message={{
          id: '$wide-content',
          sender: '@agent:example.com',
          senderShort: 'agent',
          content: '宽内容',
          timestamp: 0,
          type: 'm.text',
          isMe: false,
        }}
        showSender={false}
        isContinuation={false}
      />
    );

    // Text messages render as content-hugging bubbles that never exceed the
    // shared reading column; file/media tiles keep the full column width.
    const textBubble = screen.getByText('宽内容').parentElement;
    expect(textBubble).toHaveClass('w-fit');
    expect(textBubble).toHaveClass('max-w-full');
    expect(textBubble).not.toHaveClass('rounded-2xl', 'bg-muted/60', 'border');
    expect(textBubble).not.toHaveClass('shadow-sm');
    textMessage.unmount();

    renderWithProvider(
      <MessageBubble
        message={{
          id: '$wide-workflow',
          sender: '@agent:example.com',
          senderShort: 'agent',
          content: '工作流内容',
          timestamp: 0,
          type: 'm.text',
          isMe: false,
          rawContent: {
            'agentteams.workflow': {
              title: '宽工作流',
              status: 'running',
            },
          },
        }}
        showSender={false}
        isContinuation={false}
      />
    );

    expect(
      Array.from(document.querySelectorAll('div')).find((element) =>
        element.classList.contains('w-[min(100%,56rem)]')
      )
    ).toBeInTheDocument();
  });

  it('renders own text without a shaded message box', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          id: '$own-text',
          sender: '@me:example.com',
          senderShort: 'me',
          content: '我的消息',
          timestamp: 0,
          type: 'm.text',
          isMe: true,
        }}
        showSender={false}
        isContinuation={false}
      />
    );

    const ownBubble = screen.getByText('我的消息').parentElement;
    expect(ownBubble).not.toHaveClass('bg-primary/5', 'border', 'rounded-2xl');
    expect(ownBubble).not.toHaveClass('shadow-sm');
  });

  it.each([
    {
      runtime: 'Hermes',
      content: '```card\n{"type":"tool_call","tool_name":"execute_command","status":"running","isStreaming":true}\n```',
      isStreaming: true,
      assertRendered: () => expect(screen.getByRole('button', { name: /执行命令/ })).toBeInTheDocument(),
    },
    {
      runtime: 'OpenClaw',
      content: '<details class="thinking">正在分析请求</details>',
      isStreaming: true,
      assertRendered: () => expect(screen.getByText('正在分析请求')).toBeInTheDocument(),
    },
    {
      runtime: 'Human',
      content: '普通文本消息',
      assertRendered: () => expect(screen.getByText('普通文本消息')).toBeInTheDocument(),
    },
    {
      runtime: 'Copaw',
      content: `⏳ Waiting for approval / 等待审批

Tool / 工具: execute_shell_command
Triggered by / 触发来源: Tool Guard / 工具护栏
Parameters / 参数:
{ "command": "pwd" }

Type /approve to approve, or send any message to deny.`,
      assertRendered: () => {
        // Legacy rendering remains compatible; no new CoPaw integration.
        expect(screen.getByRole('region', { name: '操作审批：execute_shell_command' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: '同意并发送' })).toBeInTheDocument();
      },
    },
    {
      runtime: 'QwenPaw',
      content: "object='message' status='completed' error=None id='msg_qwen' type='reasoning' role='assistant' content=[TextContent(sequence_number=None, object='content', status=None, error=None, type='text', index=0, delta=None, msg_id='msg_qwen', text='正在推理')] code=None message=None usage=None metadata={}",
      assertRendered: () => {
        expandProcess();
        expect(screen.getByText('正在推理')).toBeInTheDocument();
      },
    },
  ])('$runtime runtime message renders its supported content', ({ runtime, content, isStreaming, assertRendered }) => {
    renderWithProvider(
      <MessageBubble
        message={{
          id: `$${runtime.toLowerCase()}`,
          sender: `@${runtime.toLowerCase()}:example.com`,
          senderShort: runtime,
          content,
          timestamp: 0,
          type: 'm.text',
          isMe: false,
          isStreaming,
        }}
        showSender={false}
        isContinuation={false}
        onSendConfirmation={() => {}}
      />
    );

    assertRendered();
  });

  it('renders manager container lifecycle lines as a compact notice', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          id: '$paused',
          sender: '@manager:matrix-local.agentteams.io:18080',
          senderShort: 'manager',
          content:
            'Worker ceshi container has been automatically paused due to idle timeout. It will be automatically resumed when a task is assigned.',
          timestamp: 0,
          type: 'm.text',
          isMe: false,
        }}
        showSender
        isContinuation={false}
      />
    );

    const notice = screen.getByRole('status');
    expect(notice).toHaveAttribute(
      'title',
      expect.stringContaining('automatically paused'),
    );
    expect(notice).toHaveTextContent('Worker ceshi');
    expect(notice).toHaveTextContent('已自动暂停');
    expect(notice.className).toContain('text-xs');
    // The sender avatar/name is replaced by the notice layout.
    expect(screen.queryByText('manager')).toBeNull();
    expect(screen.queryByText('MA')).toBeNull();
  });

  it('keeps lifecycle text as a normal message when a worker sends it', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          id: '$worker-paused-quote',
          sender: '@ceshi:matrix-local.agentteams.io:18080',
          senderShort: 'ceshi',
          content:
            'Worker ceshi container has been automatically paused due to idle timeout. It will be automatically resumed when a task is assigned.',
          timestamp: 0,
          type: 'm.text',
          isMe: false,
        }}
        showSender
        isContinuation={false}
      />
    );

    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByText(/automatically paused/)).toBeInTheDocument();
  });

  it('renders an attachment block for long-message metadata', () => {
    const { container } = renderWithProvider(
      <MessageBubble
        message={{
          id: '$attachment',
          sender: '@agent:example.com',
          senderShort: 'agent',
          content: '正文被截断…',
          timestamp: 0,
          type: 'm.text',
          isMe: false,
          rawContent: {
            'com.agentteams.long_message': {
              version: 1,
              url: 'mxc://example.com/abc123',
              filename: 'full-reply.txt',
              mimetype: 'text/plain',
            },
          },
        }}
        showSender={false}
        isContinuation={false}
      />
    );

    expect(screen.getByText('full-reply.txt')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /下载/ })).toBeInTheDocument();
    // The row must stretch so the attachment wrapper can resolve against the
    // whole column instead of the card header width.
    const row = container.querySelector('.flex.items-start.gap-2');
    expect(row?.className).toContain('w-full');
  });

  it('renders an attached MP4 as a player below the caption', () => {
    renderWithProvider(
      <MessageBubble message={{
        id: 'report', sender: '@agent:example.com', senderShort: 'agent',
        content: '纸船漂过雨后的水洼。', timestamp: 0, type: 'm.text', isMe: false,
        precomputedBlocks: [
          { type: 'text', text: '纸船漂过雨后的水洼。' },
          { type: 'attachment', payload: { url: 'mxc://example.com/clip', filename: 'paper-boat.mp4', mimetype: 'video/mp4' } },
        ],
      }} showSender={false} isContinuation={false} />
    );

    const caption = screen.getByText('纸船漂过雨后的水洼。');
    const video = screen.getByText('paper-boat.mp4');
    expect(markdownMock).toHaveBeenCalledWith(expect.objectContaining({
      content: 'paper-boat.mp4', mediaUrl: 'mxc://example.com/clip', msgType: 'm.video',
    }));
    expect(caption.compareDocumentPosition(video)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('uses the full message column for inline HTML file attachments', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          id: '$html-file',
          sender: '@agent:example.com',
          senderShort: 'agent',
          content: 'index.html',
          timestamp: 0,
          type: 'm.file',
          isMe: false,
          mediaUrl: 'mxc://example.com/page1',
          mediaInfo: { mimetype: 'text/html' },
        }}
        showSender={false}
        isContinuation={false}
      />
    );

    // w-fit collapsed the bubble to the card width and gave the sandboxed
    // document a narrow viewport; the file message owns the full column.
    const bubble = screen.getByText('index.html').closest('.break-words');
    expect(bubble?.className).toContain('w-full');
  });

  it('renders a loading placeholder for an in-progress a2ui marker while streaming', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          id: '$a2ui-streaming',
          sender: '@agent:example.com',
          senderShort: 'agent',
          content: '```a2ui\n{"version":"v0.9","createSurface":{"surfaceId":"s"}}',
          timestamp: 0,
          type: 'm.text',
          isMe: false,
          isStreaming: true,
        }}
        showSender={false}
        isContinuation={false}
      />
    );

    expect(screen.getByText('正在生成交互内容...')).toBeInTheDocument();
  });

  it('renders structured Agent run blocks as collapsible cards', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          id: '$agent-run',
          sender: '@agent:example.com',
          senderShort: 'agent',
          content: '最终答案',
          timestamp: 0,
          type: 'm.text',
          isMe: false,
          rawContent: {
            'org.agentteams.run': {
              blocks: [
                { type: 'thinking', content: '正在分析请求' },
                { type: 'tool_call', payload: { tool_name: 'read_file', status: 'running' } },
                { type: 'text', text: '最终答案' },
              ],
            },
          },
        }}
        showSender={false}
        isContinuation={false}
      />
    );

    // Tool step is running → the fold auto-opens so progress stays visible.
    expect(screen.getByTestId('run-process')).toHaveAttribute('data-state', 'open');
    expect(screen.queryByText('正在分析请求')).toBeNull();
    expect(screen.getByRole('button', { name: '查看思考过程' })).toBeVisible();
    expect(screen.getByRole('button', { name: /读取文件/ })).toBeInTheDocument();
    expect(screen.getByText('最终答案')).toBeInTheDocument();
  });

  it.each(['self', 'human', 'agent'])('folds completed group text including the latest for %s', sender => {
    const message = { id: '$group', sender: '@alice:test', senderShort: 'alice',
      type: 'm.text' as const, isMe: sender === 'self', timestamp: 0, content: '讨论结果',
      workerName: sender === 'agent' ? 'writer' : undefined };
    const row = (history: boolean) => <MessageBubble message={message} groupChat showSender
      isContinuation={false} historicalAnswer={history} />;
    const { unmount } = renderWithProvider(row(true));
    const text = screen.getByText('讨论结果');
    expect(text.closest('[data-group-sender]')).toHaveAttribute('data-group-sender', sender);
    expect(text.closest('[data-history-answer]')).not.toBeNull();
    unmount();
    renderWithProvider(row(false));
    expect(screen.getByText('讨论结果').closest('[data-history-answer]')).not.toBeNull();
  });

  it.each(['m.video', 'm.image', 'm.file'] as const)('folds only historical assistant captions for %s', type => {
    const message = { id: '$media', sender: '@manager:test', senderShort: 'manager', type,
      isMe: false, timestamp: 0, content: '交付说明', mediaUrl: 'mxc://example.com/media',
      rawContent: { msgtype: type, filename: 'deliverable' } };
    for (const historicalAnswer of [false, true]) {
      const { unmount } = renderWithProvider(<DirectAssistantContext.Provider value={message.sender}>
        <MessageBubble message={message} showSender isContinuation={false} historicalAnswer={historicalAnswer} />
      </DirectAssistantContext.Provider>);
      expect(markdownMock).toHaveBeenLastCalledWith(expect.objectContaining({
        content: '交付说明', collapseCaption: historicalAnswer,
      }));
      unmount();
    }
  });

  it.each([true, false])('keeps thinking and tools outside the history limit (historical=%s)', historicalAnswer => {
    const message = { id: '$history', sender: '@manager:test', senderShort: 'manager',
      type: 'm.text' as const, isMe: false, timestamp: 0, turnState: 'finalized' as const, hasAnswerPreview: true, content: '最终答案',
      rawContent: { 'org.agentteams.run': { blocks: [
        { type: 'thinking', content: '正在分析请求', isStreaming: false },
        { type: 'tool_call', payload: { tool_name: 'read_file', status: 'success' } },
        { type: 'text', text: '最终答案' },
      ] } } };
    renderWithProvider(<DirectAssistantContext.Provider value={message.sender}>
      <MessageBubble message={message} showSender isContinuation={false} historicalAnswer={historicalAnswer} />
    </DirectAssistantContext.Provider>);
    expect(Boolean(screen.getByText('最终答案').closest('[data-history-answer]'))).toBe(historicalAnswer);
    expect(screen.getByTestId('run-process').closest('[data-history-answer]')).toBeNull();
    expect(screen.getByText('最终答案').closest('[data-assistant-answer]')).not.toBeNull();
    expect(screen.getByTestId('run-process').closest('[data-assistant-answer]')).toBeNull();
    expandProcess();
    fireEvent.click(screen.getByRole('button', { name: '思考过程' }));
    expect(screen.getByText('正在分析请求')).toBeVisible();
    expect(screen.getByRole('button', { name: /读取文件/ })).toBeVisible();
  });

  it('folds a finished run into one collapsed disclosure with a step summary', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          id: '$agent-run-done',
          sender: '@agent:example.com',
          senderShort: 'agent',
          content: '',
          timestamp: 0,
          type: 'm.text',
          isMe: false,
          rawContent: {
            'org.agentteams.run': {
              blocks: [
                { type: 'thinking', content: '正在分析请求', isStreaming: false },
                { type: 'tool_call', payload: { tool_name: 'read_file', status: 'success' } },
                { type: 'text', text: '最终答案' },
              ],
            },
          },
        }}
        showSender={false}
        isContinuation={false}
      />
    );

    const process = screen.getByTestId('run-process');
    expect(process).toHaveAttribute('data-state', 'closed');
    expect(process).toHaveTextContent('1 步 · 1 次工具');
    // Nothing inside the fold leaks out; the result text stays visible.
    expect(screen.queryByText('正在分析请求')).toBeNull();
    expect(screen.queryByRole('button', { name: /读取文件/ })).toBeNull();
    expect(screen.getByText('最终答案')).toBeInTheDocument();

    expandProcess();
    expect(process).toHaveAttribute('data-state', 'open');
    expect(screen.queryByText('正在分析请求')).toBeNull();
    expect(screen.getByRole('button', { name: '查看思考过程' })).toBeVisible();
    expect(screen.getByRole('button', { name: /读取文件/ })).toBeInTheDocument();
  });

  it('shows step failures only while the process is expanded', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          id: '$agent-run-failed',
          sender: '@agent:example.com',
          senderShort: 'agent',
          content: '',
          timestamp: 0,
          type: 'm.text',
          isMe: false,
          rawContent: {
            'org.agentteams.run': {
              blocks: [
                {
                  type: 'tool_call',
                  payload: { tool_name: 'execute_command', status: 'failed', result: 'exit code 1' },
                },
                { type: 'text', text: '执行失败，换个方式' },
              ],
            },
          },
        }}
        showSender={false}
        isContinuation={false}
      />
    );

    const process = screen.getByTestId('run-process');
    expect(process).toHaveAttribute('data-state', 'closed');
    expect(process).toHaveTextContent('1 次工具');
    const toggle = screen.getByRole('button', { name: /^执行过程/ });
    const expectQuiet = () => {
      expect(process).not.toHaveTextContent('次失败');
      expect(toggle).not.toHaveAccessibleName(/次失败/);
      expect(toggle.querySelector('.lucide-triangle-alert')).toBeNull();
    };
    expectQuiet();
    fireEvent.click(toggle);
    expect(toggle).toHaveTextContent('1 次失败');
    expect(toggle).toHaveAccessibleName(/1 次失败/);
    expect(toggle.querySelector('.lucide-triangle-alert')).not.toBeNull();
    fireEvent.click(toggle);
    expectQuiet();
    expect(screen.getByText('执行失败，换个方式')).toBeInTheDocument();
  });

  it('shows a single check for my message with no read receipts', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          id: '$mine',
          sender: '@me:example.com',
          senderShort: 'me',
          content: 'hello',
          timestamp: 1000,
          type: 'm.text',
          isMe: true,
        }}
        showSender={false}
        isContinuation={false}
        readReceipts={{}}
        currentUserId="@me:example.com"
      />
    );

    expect(screen.getByLabelText('已发送')).toBeInTheDocument();
    expect(screen.queryByLabelText('已读')).toBeNull();
  });

  it('shows a single green check when another user has read my message', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          id: '$mine-read',
          sender: '@me:example.com',
          senderShort: 'me',
          content: 'hello',
          timestamp: 1000,
          type: 'm.text',
          isMe: true,
        }}
        showSender={false}
        isContinuation={false}
        readReceipts={{
          '@peer:example.com': { ts: 1500, eventId: '$mine-read' },
        }}
        currentUserId="@me:example.com"
      />
    );

    expect(screen.getByLabelText('已读')).toBeInTheDocument();
    expect(screen.getByLabelText('已读')).not.toHaveClass('lucide-check-check');
    expect(screen.queryByLabelText('已发送')).toBeNull();
  });

  it('does not count my own receipt as read by another user', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          id: '$mine-self',
          sender: '@me:example.com',
          senderShort: 'me',
          content: 'hello',
          timestamp: 1000,
          type: 'm.text',
          isMe: true,
        }}
        showSender={false}
        isContinuation={false}
        readReceipts={{
          '@me:example.com': { ts: 1500, eventId: '$mine-self' },
        }}
        currentUserId="@me:example.com"
      />
    );

    expect(screen.getByLabelText('已发送')).toBeInTheDocument();
    expect(screen.queryByLabelText('已读')).toBeNull();
  });
});

describe('MessageBubble — Agent avatar info', () => {
  const base = {
    id: '$worker-msg',
    sender: '@worker1:example.com',
    senderShort: 'worker1',
    content: 'hi',
    timestamp: 0,
    type: 'm.text' as const,
    isMe: false,
  };

  it('worker 发送者头像可点 → onOpenAgentInfo(workerName, sender)', () => {
    const onOpenAgentInfo = vi.fn();
    renderWithProvider(
      <MessageBubble
        message={{ ...base, workerName: 'worker-1' }}
        showSender
        isContinuation={false}
        onOpenAgentInfo={onOpenAgentInfo}
      />
    );
    const btn = screen.getByLabelText('查看 worker-1 的基本信息');
    expect(btn).not.toHaveAttribute('disabled');
    fireEvent.click(btn);
    expect(onOpenAgentInfo).toHaveBeenCalledTimes(1);
    expect(onOpenAgentInfo).toHaveBeenCalledWith('worker-1', base.sender);
  });

  it('人类发送者（无 workerName）头像不可点、不回调', () => {
    const onOpenAgentInfo = vi.fn();
    renderWithProvider(
      <MessageBubble
        message={base}
        showSender
        isContinuation={false}
        onOpenAgentInfo={onOpenAgentInfo}
      />
    );
    const anyBtn = screen.queryByRole('button', { name: /的会话/ });
    if (anyBtn) expect(anyBtn).toBeDisabled();
    expect(onOpenAgentInfo).not.toHaveBeenCalled();
  });

  it('未接 onOpenAgentInfo（无回调方）时头像也不可点', () => {
    renderWithProvider(
      <MessageBubble message={{ ...base, workerName: 'worker-1' }} showSender isContinuation={false} />
    );
    const btn = screen.queryByLabelText('查看 worker-1 的基本信息');
    expect(btn).toBeNull();
  });
});

describe('MessageBubble — 干预启发式升格（F2.1 降级完整形态）', () => {
  const baseMessage = {
    id: '$heuristic',
    sender: '@manager:example.com',
    senderShort: 'manager',
    content: '',
    timestamp: 0,
    type: 'm.text',
    isMe: false,
  };

  it('folds long historical reports with their choices and preserves selection across toggles', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    vi.stubGlobal('ResizeObserver', class {
      constructor(private _measure: () => void) {}
      observe(node: HTMLElement) {
        if (!node.parentElement?.hasAttribute('data-history-answer')) return;
        node.style.lineHeight = '20px';
        Object.defineProperty(node, 'offsetHeight', { value: 300 });
        this._measure();
      }
      disconnect() {}
    });
    try {
      renderWithProvider(<DirectAssistantContext.Provider value={baseMessage.sender}>
        <MessageBubble message={{ ...baseMessage,
          content: '历史报告。'.repeat(80) + '\n\n是否授权新一轮生成？\n1）授权方案一\n2）暂不授权' }}
          historicalAnswer showSender={false} isContinuation={false} onSendConfirmation={vi.fn()} />
      </DirectAssistantContext.Provider>);
      expect(screen.queryByRole('radio')).toBeNull();
      fireEvent.click(screen.getByText('展开全文'));
      const choice = screen.getByRole('radio', { name: '暂不授权' });
      fireEvent.click(choice);
      fireEvent.click(screen.getByText('收起'));
      expect(choice).not.toBeVisible();
      fireEvent.click(screen.getByText('展开全文'));
      expect(choice).toBeChecked();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('Agent 回复「问句 + 编号选项」→ 渲染干预卡（不再渲染原文本）', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          ...baseMessage,
          content: '你希望先实现哪一种交互？\n1）消息内嵌卡片\n2）底部快捷操作\n3）独立详情面板',
        }}
        showSender={false}
        isContinuation={false}
        onSendConfirmation={vi.fn()}
      />,
    );
    // 卡片标题（问题原句）
    expect(screen.getAllByText('你希望先实现哪一种交互？')[0]).toBeInTheDocument();
    // 选项进入卡内（radio 形态）
    expect(screen.getByRole('radio', { name: /消息内嵌卡片/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /底部快捷操作/ })).toBeInTheDocument();
    // 提交按钮（Codex 风格文案）
    expect(screen.getByRole('button', { name: /提交选择/ })).toBeInTheDocument();
    // 原始编号列表文本不再重复渲染
    expect(screen.queryByText(/2）底部快捷操作/)).not.toBeInTheDocument();
  });

  it('提交干预卡时把消息发送者交给回写回调（Worker 房间用于 @）', () => {
    const onSend = vi.fn();
    renderWithProvider(
      <MessageBubble
        message={{
          ...baseMessage,
          eventId: '$card',
          sender: '@ceshi:matrix-local.agentteams.io:18080',
          content: '选哪个？\n1. 甲\n2. 乙',
        }}
        showSender={false}
        isContinuation={false}
        onSendConfirmation={onSend}
      />,
    );
    fireEvent.click(screen.getByRole('radio', { name: /甲/ }));
    fireEvent.click(screen.getByRole('button', { name: /提交选择/ }));
    expect(onSend).toHaveBeenCalledWith(
      expect.stringContaining('甲'),
      '@ceshi:matrix-local.agentteams.io:18080',
      '$card',
      // 这张卡是从正文猜出来的（heuristic: 前缀），运行时没有对应 id，
      // 所以第四参是空的（方案 v3 C-3）；真卡会带上 com.agentteams.answer 字段。
      undefined,
    );
  });

  it('有 formatted_body HTML 时仍按纯文本 body 升格', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          ...baseMessage,
          content: '页面类型：想要哪种？\nA. 落地页\nB. 3D 演示页\nC. 信息展示页',
          formattedContent:
            '<p><strong>页面类型</strong>：想要哪种？</p><p>A. 落地页</p><p>B. 3D 演示页</p><p>C. 信息展示页</p>',
        }}
        showSender={false}
        isContinuation={false}
        onSendConfirmation={vi.fn()}
      />,
    );
    expect(screen.getAllByText('页面类型：想要哪种？')[0]).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /落地页/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /提交选择/ })).toBeInTheDocument();
  });

  it('QwenPaw「1 = 选项」逐题追问也升格为干预卡', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          ...baseMessage,
          content: [
            '收到，我换个方式——一次只问一个问题，尽量短。我们先定第一个：',
            '**问题 1/6：你想要哪种页面？**',
            '1 = 宣传落地页（滚动浏览，像特斯拉官网那种）',
            '2 = 3D 互动页（中间一个飞行汽车模型，能拖动旋转）',
            '3 = 简单图文介绍页',
            '回一个数字（比如「1」）就行，我再问下一个。',
          ].join('\n'),
        }}
        showSender={false}
        isContinuation={false}
        onSendConfirmation={vi.fn()}
      />,
    );
    expect(screen.getAllByText('问题 1/6：你想要哪种页面？')[0]).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /宣传落地页/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /提交选择/ })).toBeInTheDocument();
  });

  it('线上 `- **A**` 加粗字母选项也升格为卡片', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          ...baseMessage,
          content: [
            '**第 1 个问题：飞机页面还想加点什么？**',
            '',
            '- **A** 尾焰特效 + 更强加速感',
            '- **B** 夜间星空模式',
            '- **C** 背景音效',
            '',
            '也可以直接输入你的想法：',
          ].join('\n'),
        }}
        showSender={false}
        isContinuation={false}
        onSendConfirmation={vi.fn()}
      />,
    );
    expect(screen.getAllByText('第 1 个问题：飞机页面还想加点什么？')[0]).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /尾焰特效/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /夜间星空模式/ })).toBeInTheDocument();
    expect(screen.getByText('也可以直接输入你的想法：')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /提交选择/ })).toBeInTheDocument();
  });

  it('流式中的消息不升格（等定稿再渲染卡片）', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          ...baseMessage,
          content: '选哪个？\n1）甲\n2）乙',
          isStreaming: true,
        }}
        showSender={false}
        isContinuation={false}
        onSendConfirmation={vi.fn()}
      />,
    );
    expect(screen.queryByRole('radio', { name: /甲/ })).not.toBeInTheDocument();
    expect(screen.getByText(/选哪个/)).toBeInTheDocument();
  });

  it('自己的消息与普通列表不升格', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          ...baseMessage,
          content: '步骤如下：\n1. 安装\n2. 启动',
          isMe: true,
        }}
        showSender={false}
        isContinuation={false}
        onSendConfirmation={vi.fn()}
      />,
    );
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });
});

describe('MessageBubble — 左右分布（自己消息靠右、他人靠左）', () => {
  it('自己的消息整行镜像：flex-row-reverse + items-end', () => {
    const { container } = renderWithProvider(
      <MessageBubble
        message={{
          id: '$align-mine',
          sender: '@me:example.com',
          senderShort: 'me',
          content: '我发的',
          timestamp: 0,
          type: 'm.text',
          isMe: true,
        }}
        showSender
        isContinuation={false}
      />
    );

    const row = container.firstElementChild;
    expect(row?.className).toContain('flex-row-reverse');
    const column = screen.getByText('我发的').closest('.flex.flex-col');
    expect(column?.className).toContain('items-end');
    const bubble = screen.getByText('我发的').parentElement;
    expect(bubble?.className).not.toContain('rounded-tr-md');
  });

  it('他人（Agent）的消息保持左侧：不镜像、items-start', () => {
    const { container } = renderWithProvider(
      <MessageBubble
        message={{
          id: '$align-agent',
          sender: '@manager:example.com',
          senderShort: 'manager',
          content: 'Agent 回复',
          timestamp: 0,
          type: 'm.text',
          isMe: false,
        }}
        showSender
        isContinuation={false}
      />
    );

    const row = container.firstElementChild;
    expect(row?.className).not.toContain('flex-row-reverse');
    const column = screen.getByText('Agent 回复').closest('.flex.flex-col');
    expect(column?.className).toContain('items-start');
    const bubble = screen.getByText('Agent 回复').parentElement;
    expect(bubble?.className).not.toContain('rounded-tl-md');
  });
});

describe('MessageBubble missing body (#1436)', () => {
  it('does not crash when content is undefined', () => {
    expect(() => {
      renderWithProvider(
        <MessageBubble
          message={{
            id: '$nobody',
            sender: '@agent:example.com',
            senderShort: 'agent',
            content: undefined as unknown as string,
            timestamp: 0,
            type: 'm.text',
            isMe: false,
            rawContent: {
              'm.relates_to': { 'm.in_reply_to': { event_id: '$card' } },
            },
          }}
          showSender={false}
          isContinuation={false}
        />,
      );
    }).not.toThrow();
  });

  it('still renders a v1 confirmation card when body is missing', () => {
    renderWithProvider(
      <MessageBubble
        message={{
          id: '$cfm',
          sender: '@agent:example.com',
          senderShort: 'agent',
          content: undefined as unknown as string,
          timestamp: 0,
          type: 'm.text',
          isMe: false,
          rawContent: {
            'org.agentteams.run': {
              version: '1',
              blocks: [{ type: 'confirmation', tool_name: 'bash', confirmation_id: 'cfm-1' }],
            },
          },
        }}
        showSender={false}
        isContinuation={false}
        onSendConfirmation={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: /批准/ })).toBeInTheDocument();
  });
});


it('renders an optimistic reference once as a file card while keeping the user caption', async () => {
  const { withFileReferences } = await import('@/lib/file-refs');
  const refs = [{ name: '演示.pptx', key: 'default/docs/演示.pptx', workspace: { kind: 'worker' as const, ownerName: 'default' } }];
  renderWithProvider(<MessageBubble message={{ id: 'local-ref', sender: '@me:test', senderShort: 'me', timestamp: 0, type: 'm.text', isMe: true, content: withFileReferences('看下这个', refs), fileRefs: refs }} showSender isContinuation={false} />);
  expect(screen.getByText('看下这个')).toBeInTheDocument();
  expect(screen.getAllByText('演示.pptx')).toHaveLength(1);
  expect(screen.queryByText(/不要重新选择文件/)).toBeNull();
  expect(screen.getByText('查看路径').closest('details')).not.toHaveAttribute('open');
});


it('only turns a standalone private Manager request into a credential card', () => {
  const message = {
    id: '$card', sender: '@manager:test', senderShort: 'manager', isMe: false,
    type: 'm.text' as const, content: '[secure_input:' + '1'.repeat(32) + ']', timestamp: 100,
  };
  const card = <MessageBubble message={message} showSender isContinuation={false} onSendConfirmation={vi.fn()} />;
  const other = renderWithProvider(<SecureInputSender.Provider value="@other:test">{card}</SecureInputSender.Provider>);
  expect(screen.queryByText('请先登录会话。')).toBeNull();
  other.unmount();
  renderWithProvider(<SecureInputSender.Provider value={message.sender}>{card}</SecureInputSender.Provider>);
  expect(screen.getByText('请先登录会话。')).toBeInTheDocument();
});

it.each([
  ['[secure_input:' + 'a'.repeat(32) + ']\n\n欢迎使用助手', '欢迎使用助手'],
  ['小队就绪。\n\n[secure_input:' + 'b'.repeat(32) + ']', '小队就绪。'],
  ['小队就绪。\r\n\r\n[secure_input:' + 'b'.repeat(32) + ']\r\n\r\n请确认。', '请确认。'],
])('preserves Manager text alongside a private card: %s', (content, copy) => {
  const message = { id: '$hermes', sender: '@manager:test', senderShort: 'manager', isMe: false,
    type: 'm.text' as const, content, timestamp: 101 };
  renderWithProvider(<SecureInputSender.Provider value={message.sender}>
    <MessageBubble message={message} showSender isContinuation={false} onSendConfirmation={vi.fn()} />
  </SecureInputSender.Provider>);
  expect(screen.getByText('请先登录会话。')).toBeInTheDocument();
  expect(screen.getByText(copy)).toBeInTheDocument();
  expect(screen.queryByText(/secure_input/)).toBeNull();
});

it('checks the final Matrix answer rather than the leading progress event', () => {
  const content = '部署完成。\n\n[secure_input:' + 'c'.repeat(32) + ']';
  const message = { id: '$run', sender: '@manager:test', senderShort: 'manager', isMe: false,
    type: 'm.text', content, timestamp: 103, turnState: 'finalized' as const, hasAnswerPreview: true,
    rawContent: { 'org.agentteams.progress_only': true }, answerRawContent: { msgtype: 'm.text', body: content },
    precomputedBlocks: [{ type: 'text' as const, text: content }] };
  renderWithProvider(<SecureInputSender.Provider value={message.sender}>
    <MessageBubble message={message} showSender isContinuation={false} onSendConfirmation={vi.fn()} />
  </SecureInputSender.Provider>);
  expect(screen.getByText('请先登录会话。')).toBeInTheDocument();
  expect(screen.queryByText(/secure_input/)).toBeNull();
});

it('keeps an inline secure input example as text', () => {
  const content = 'Example: [secure_input:' + 'b'.repeat(32) + ']';
  const message = { id: '$example', sender: '@manager:test', senderShort: 'manager', isMe: false,
    type: 'm.text' as const, content, timestamp: 102 };
  renderWithProvider(<SecureInputSender.Provider value={message.sender}>
    <MessageBubble message={message} showSender isContinuation={false} onSendConfirmation={vi.fn()} />
  </SecureInputSender.Provider>);
  expect(screen.getByText(content)).toBeInTheDocument();
  expect(screen.queryByText('请先登录会话。')).toBeNull();
});

it.each([true, false])('renders a recipient reminder and keeps its draft action local (structured %s)', structured => {
  const fill = vi.fn();
  const send = vi.fn();
  const marker = { recipient: '@me:test', requestId: 'a', title: '助手', card: structured ? {
    version: 1, headline: '更新了', preview: '一行摘要', contextSummary: '多段对话',
    sources: [{ label: '无效来源', url: 'javascript:alert(1)' }, { label: '目录', url: 'https://example.org/' }],
    actions: [{ label: '试用', draft: '查一下' }],
  } : undefined };
  const message = { id: '$reminder', sender: '@manager:test', senderShort: 'manager', isMe: false,
    type: 'm.text' as const, content: '完整内容', timestamp: 100, rawContent: { 'org.agentteams.assistant_reminder': marker } };
  const bubble = (user: string) => <ReminderDraft.Provider value={fill}>
    <MessageBubble currentUserId={user} message={message} showSender isContinuation={false} onSendConfirmation={send} />
  </ReminderDraft.Provider>;
  const other = renderWithProvider(bubble('@other:test'));
  expect(screen.queryByText('主动提醒')).toBeNull();
  other.unmount();
  renderWithProvider(bubble('@me:test'));
  expect(screen.getByText('主动提醒')).toBeVisible();
  expect(screen.queryByText('多段对话')).toBeNull();
  fireEvent.click(screen.getByText('查看详情'));
  expect(screen.getByText('完整内容')).toBeVisible();
  if (structured) {
    expect(screen.getByText('多段对话')).toBeVisible();
    expect(screen.queryByText('无效来源')).toBeNull();
    expect(screen.getByText('目录')).toHaveAttribute('href', 'https://example.org/');
    fireEvent.click(screen.getByText('试用'));
    expect(fill).toHaveBeenCalledWith('查一下');
  }
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('收起详情'));
});

it('renders one explicit album with a single caption and selectable photos', () => {
  const images = ['one','two'].map(id => ({url:'mxc://example.com/'+id, filename:id+'.png',caption:'Photo '+id}));
  renderWithProvider(<MessageBubble groupChat showSender={false} isContinuation={false} message={{
    id:'$album',sender:'@agent:example.com',senderShort:'agent',content:'Overview',timestamp:0,
    type:'m.image',isMe:false,mediaUrl:images[0].url,rawContent:{msgtype:'m.image', ...images[0],
      'com.agentteams.image_album':{version:1, images}},
  }} />);
  expect(screen.getAllByText('Overview')).toHaveLength(1);
  expect(screen.getByText('Overview').closest('[data-chat-text]')).not.toBeNull();
  expect(screen.getByText('Overview').closest('[data-history-answer]')).not.toBeNull();
  expect(screen.getByRole('button', { name: '下一张' }).closest('[data-history-answer]')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'下一张'}));
  expect(screen.getByText('Photo two')).toBeVisible();
});
