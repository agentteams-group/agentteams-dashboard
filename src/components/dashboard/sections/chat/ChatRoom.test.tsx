import { act, cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { forwardRef, useImperativeHandle } from 'react';
import type { ForwardedRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { runtimeOwners } from './runtime-owners';
import { RuntimeMapProvider } from './runtime-map-context';
import { RoomActivityContext, type RoomActivity } from '../workbench/shared/room-activity-context';
import { ChatProvider } from './ChatStore';
import {
  ChatRoom,
  resetRoomSearchDeepLinkForTests,
  takeRoomSearchDeepLink,
} from './ChatRoom';
import { roomHash } from '@/lib/nav-hash';
import { useRoomMetaStore, useTypingStore } from '@/hooks/use-matrix';
import { useMatrixStore } from '@/lib/matrix-store';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useSectionStore } from '@/lib/section-store';
import { RUNTIME_APPROVAL_KEY } from '@/lib/runtime-approval';
import { matrixApi, MatrixRequestError, type MatrixEvent } from '@/lib/matrix-api';
import { useChatMessageQueue } from '@/lib/chat-message-queue';
import { useAgentTeamsStore } from '@/lib/agentteams-store';

const mocks = vi.hoisted(() => {
  const sendReceiptMutate = vi.fn();
  const setReadMarkerMutate = vi.fn();
  const sendMutate = vi.fn();
  const sendMutateAsync = vi.fn().mockResolvedValue({ event_id: '$queued-send' });
  const olderMessages = { hasNextPage: false, fetchNextPage: vi.fn() };
  const uploadMutateAsync = vi.fn().mockResolvedValue({ content_uri: 'mxc://hs.test/file' });
  const roomMessagesChunk: unknown[] = [
    {
      event_id: '$old',
      sender: '@peer:test',
      type: 'm.room.message',
      origin_server_ts: 1000,
      content: { msgtype: 'm.text', body: '第一条' },
    },
    {
      event_id: '$new',
      sender: '@peer:test',
      type: 'm.room.message',
      origin_server_ts: 2000,
      content: { msgtype: 'm.text', body: '第二条' },
    },
  ];
  const virtuoso = {
    scrollToIndex: vi.fn(),
    props: null as Record<string, unknown> | null,
  };
  // Per-test overrides (member list / session dots).
  const roomMembersChunk: unknown[] = [];
  const threadMessagesChunk: MatrixEvent[] = [];
  let agentStatusMap: Record<string, unknown> = {};
  return {
    sendReceiptMutate,
    setReadMarkerMutate,
    sendMutate,
    sendMutateAsync,
    olderMessages,
    uploadMutateAsync,
    roomMessagesChunk,
    virtuoso,
    roomMembersChunk,
    threadMessagesChunk,
    roomState: { data: null as null | { type: string; state_key: string; content: { membership: string } }[] },
    getAgentStatusMap: () => agentStatusMap,
    setAgentStatusMap: (v: Record<string, unknown>) => {
      agentStatusMap = v;
    },
  };
});

vi.mock('react-virtuoso', () => ({
  Virtuoso: forwardRef(function VirtuosoMock(
    props: Record<string, unknown>,
    ref: ForwardedRef<{ scrollToIndex: typeof mocks.virtuoso.scrollToIndex }>
  ) {
    mocks.virtuoso.props = props;
    useImperativeHandle(ref, () => ({ scrollToIndex: mocks.virtuoso.scrollToIndex }));
    const data = props.data as { message: { content: string } }[];
    const itemContent = props.itemContent as (_index: number, _item: unknown) => React.ReactNode;
    return (
      <div data-testid="virtuoso">
        {data.map((item, index) => itemContent(index, item))}
      </div>
    );
  }),
}));

vi.mock('@/hooks/use-matrix', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/use-matrix')>();
  return {
    ...actual,
    useMatrixRoomMessages: () => ({
      isSuccess: true,
      data: {
        pages: [
          {
            chunk: mocks.roomMessagesChunk,
            end: mocks.olderMessages.hasNextPage ? 'before' : '',
          },
        ],
      },
      hasNextPage: mocks.olderMessages.hasNextPage,
      isFetchingNextPage: false,
      isLoading: false,
      fetchNextPage: mocks.olderMessages.fetchNextPage,
    }),
    useMatrixRoomMembers: () => ({ data: { chunk: mocks.roomMembersChunk }, isSuccess: true }),
    useMatrixRoomState: () => mocks.roomState,
    useMatrixReadMarker: () => ({ data: { event_id: '$old' }, isSuccess: true, isError: false }),
    useMatrixReadReceipts: () => ({}),
    useMatrixThreadMessages: () => ({ data: { chunk: mocks.threadMessagesChunk }, isLoading: false, isError: false }),
    useMatrixSetReadMarker: () => ({ mutate: mocks.setReadMarkerMutate, isPending: false }),
    useMatrixSendReadReceipt: () => ({ mutate: mocks.sendReceiptMutate }),
    useMatrixSendMessage: () => ({ mutate: mocks.sendMutate, mutateAsync: mocks.sendMutateAsync, isPending: false, error: null }),
    useMatrixEditMessage: () => ({ mutate: vi.fn(), mutateAsync: vi.fn() }),
    useMatrixRedactMessage: () => ({ mutate: vi.fn() }),
    useMatrixUploadMedia: () => ({ mutate: vi.fn(), mutateAsync: mocks.uploadMutateAsync, isPending: false }),
    useTypingNotification: () => ({ notifyTyping: vi.fn(), stopTyping: vi.fn() }),
  };
});

vi.mock('@/hooks/use-worker-session-state', () => ({
  // These hooks hit react-query (worker list) / matrix stores which the
  // render harness below does not wrap in providers — mock all exports.
  useWorkerAgentStatusMap: () => mocks.getAgentStatusMap(),
  useSessionTick: () => 0,
  useChatRoomSessionState: () => ({ state: 'idle', runningOnly: false }),
}));

vi.mock('framer-motion', () => ({
  useReducedMotion: () => false,
  motion: {
    div: forwardRef(({ initial: _initial, animate: _animate, exit: _exit, ...props }: Record<string, unknown>, ref: ForwardedRef<HTMLDivElement>) => <div ref={ref} {...props} />),
    span: ({ animate: _animate, transition: _transition, ...props }: Record<string, unknown>) => <span {...props} />,
  },
  AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('@/components/dashboard/sections/chat/markdown-message', () => ({
  MarkdownMessage: vi.fn(({ content }: { content: string }) => <div>{content}</div>),
}));

function renderChatRoom(props: Partial<Parameters<typeof ChatRoom>[0]> = {}, runtimeMap?: Parameters<typeof RuntimeMapProvider>[0]['map'], embedded: boolean | RoomActivity = false) {
  const queryClient = new QueryClient();
  return render(
    <ChatProvider>
      <ChatRoom roomId="!room:test" roomName="测试房间" {...props} />
    </ChatProvider>,
    { wrapper: ({ children }) => <QueryClientProvider client={queryClient}><TooltipProvider><RuntimeMapProvider map={runtimeMap ?? {}}><RoomActivityContext.Provider value={embedded === true ? { reviewers: ['peer'], renderActivity: () => null } : embedded || null}>{children}</RoomActivityContext.Provider></RuntimeMapProvider></TooltipProvider></QueryClientProvider> },
  );
}

describe('ChatRoom read-position dual-write', () => {
  it.each(['@manager:test', '@teami:test'])('shows Teami and addresses replies to %s', async id => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    mocks.roomMembersChunk.push({ type: 'm.room.member', state_key: id,
      content: { membership: 'join', displayname: 'Manager' } });
    mocks.roomMessagesChunk.push({ event_id: '$assistant', sender: id, type: 'm.room.message',
      origin_server_ts: 3000, content: { msgtype: 'm.text', body: '请查收测试报告' } });
    const owners = runtimeOwners([], [{ matrixUserID: id, runtime: 'qwenpaw', name: 'default' } as import('@/lib/agentteams-api').ManagerResponse]);
    expect(owners[id].workerName).toBe('default');
    expect(owners['@manager:another.test']).toBeUndefined();
    renderChatRoom({}, owners);
    const original = (await screen.findByText(/请查收测试报告/)).closest<HTMLElement>('[data-chat-message]')!;
    expect(original).toHaveTextContent('Teami');
    fireEvent.mouseEnter(original.querySelector('[data-chat-message-body]')!);
    fireEvent.click(within(original).getByRole('button', { name: '回复' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '收到' } });
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));
    expect(mocks.sendMutate).toHaveBeenCalledWith(expect.objectContaining({
      body: '@Teami 收到',
      extra: { 'm.mentions': { user_ids: [id] } },
      formattedBody: `<a href="https://matrix.to/#/${encodeURIComponent(id)}">Teami</a> 收到`,
    }), expect.anything());
  });

  it('previews external message links in the room and returns to the previous panel', async () => {
    const { MarkdownMessage } = await import('./markdown-message');
    const original = await vi.importActual<typeof import('./markdown-message')>('./markdown-message');
    await vi.mocked(MarkdownMessage).withImplementation(original.MarkdownMessage, async () => {
      mocks.roomMessagesChunk.push({ event_id: '$links', sender: '@peer:test', type: 'm.room.message',
        origin_server_ts: 3000, content: { msgtype: 'm.text', body: '[资料](https://example.org/read) [论文](https://doi.org/10.1234/sample)' } });
      renderChatRoom({ defaultContextPanel: 'tasks' });
      const link = screen.getByRole('link', { name: '资料' });
      fireEvent.click(link, { metaKey: true });
      expect(screen.queryByTitle('网页预览')).toBeNull();
      fireEvent.click(link);
      expect(screen.getByRole('button', { name: '网页' })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByTitle('网页预览')).toHaveAttribute('src', 'https://example.org/read');
      expect(screen.getByTitle('网页预览')).toHaveAttribute('sandbox', 'allow-scripts');
      const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
        message: { title: ['Learning'], abstract: '<jats:p>Study summary</jats:p>' },
      }));
      try {
        fireEvent.click(screen.getByRole('link', { name: '论文' }));
        expect(await screen.findByText('Study summary')).toBeVisible();
        expect(screen.queryByTitle('网页预览')).toBeNull();
        expect(screen.getByRole('link', { name: '打开原文' })).toHaveAttribute('href', 'https://doi.org/10.1234/sample');
        fireEvent.click(screen.getByRole('button', { name: '关闭网页' }));
        expect(screen.getByRole('button', { name: '任务' })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.queryByRole('button', { name: '网页' })).toBeNull();
      } finally {
        request.mockRestore();
      }
    });
  });

  it.each([
    { role: 'operations' as const, direct: true },
    { role: 'leader' as const, direct: true },
    { role: 'leader' as const, third: true, direct: false },
    { role: undefined, task: true, direct: false },
    { role: undefined, direct: false },
  ])('only uses the header identity for a private assistant ($role, third=$third, task=$task)', ({ role, third, task, direct }) => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    const members = ['@me:test', '@peer:test', ...(third ? ['@other:test'] : [])];
    mocks.roomMembersChunk.push(...members.map(id => ({
      type: 'm.room.member', state_key: id, content: { membership: 'join' },
    })));
    mocks.roomMessagesChunk.push({ event_id: '$mine', sender: '@me:test', type: 'm.room.message',
      origin_server_ts: 3000, content: { msgtype: 'm.text', body: '我发的' } });
    const { container } = renderChatRoom({
      agentRole: role, taskRoom: task, roomWorkerName: role ? 'peer' : undefined, workerMatrixUserIds: ['@peer:test'],
    }, { '@peer:test': { runtime: 'codex', workerName: 'peer' } });
    const peer = container.querySelector('[data-chat-message="agent"]')!;
    const mine = container.querySelector('[data-chat-message="user"]')!;
    expect(!!peer.querySelector('[data-chat-avatar]')).toBe(!direct);
    expect(!!peer.querySelector('[data-chat-message-meta]')).toBe(!direct);
    expect(mine.querySelector('[data-chat-avatar]')).toBeInTheDocument();
    expect(mine.querySelector('[data-chat-message-meta]')).toBeNull();
    act(() => useTypingStore.getState().setTypingUsers('!room:test', [{ userId: '@peer:test', displayName: 'peer' }]));
    const thinking = screen.getByText('思考中…').closest('[data-chat-thinking]')!;
    if (direct) {
      expect(container.querySelector('[data-chat-room-header] [title="测试房间"]')).toBeInTheDocument();
      expect(container.querySelector('[data-chat-message="agent"] [data-chat-avatar]')).toBeNull();
      expect(thinking).toHaveTextContent(/^思考中…$/);
    } else {
      expect(thinking).toHaveTextContent('peer');
    }
  });

  it.each(['codex', 'qwenpaw'] as const)('hides only adjacent Agent quotes and retains the topic for %s', (runtime) => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    const reply = (id: string, sender: string, timestamp: number, body: string, target: string) => ({
      event_id: id, sender, type: 'm.room.message', origin_server_ts: timestamp,
      content: { msgtype: 'm.text', body, 'm.relates_to': { 'm.in_reply_to': { event_id: target } } },
    });
    mocks.roomMessagesChunk.push(
      reply('$direct', '@agent:test', 3000, '直接答复', '$new'),
      reply('$mine', '@me:test', 4000, '手动引用', '$direct'),
      reply('$earlier', '@agent:test', 5000, '回到原问题', '$new'),
    );
    renderChatRoom({}, { '@agent:test': { runtime, workerName: 'agent' } });
    const row = (text: string) => within(screen.getByText(text, { selector: 'div' }).closest<HTMLElement>('[data-chat-message]')!);
    expect(row('直接答复').queryByRole('button', { name: /回复给/ })).toBeNull();
    expect(row('手动引用').getByRole('button', { name: /回复给：agent/ })).toBeVisible();
    expect(row('回到原问题').getByRole('button', { name: /回复给：peer.*第二条/ })).toBeVisible();
    fireEvent.click(row('第二条').getByRole('button', { name: /3 条回复/ }));
    const topic = within(screen.getByRole('complementary'));
    expect(topic.getByText('直接答复', { selector: 'div' })).toBeVisible();
    expect(topic.getAllByText('第二条', { selector: 'span' })).toHaveLength(1);
  });

  it('omits a leading mention in a quote preview and keeps the complete source in the tooltip', async () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    const original = '@dev-team-leader 你负责哪个仓库？请同步给 @reviewer';
    mocks.roomMessagesChunk.push(
      { event_id: '$repo-question', sender: '@admin:test', type: 'm.room.message', origin_server_ts: 3000,
        content: { msgtype: 'm.text', body: original } },
      { event_id: '$repo-answer', sender: '@dev-team-leader:test', type: 'm.room.message', origin_server_ts: 4000,
        content: { msgtype: 'm.text', body: '负责团队仓库。', 'm.relates_to': { 'm.in_reply_to': { event_id: '$repo-question' } } } },
    );
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    try {
      renderChatRoom();
      const quote = screen.getByRole('button', { name: /回复给：admin.*你负责哪个仓库/ });
      expect(quote).not.toHaveTextContent('@dev-team-leader');
      expect(quote).not.toHaveTextContent('回复给');
      fireEvent.focus(quote);
      expect(await screen.findByRole('tooltip')).toHaveTextContent(original);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not repeat thinking when typing resumes during a visible streaming turn', async () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    mocks.roomMessagesChunk.push({
      event_id: '$preview', sender: '@agent:test', type: 'm.room.message', origin_server_ts: Date.now() - 5000,
      content: { msgtype: 'm.text', body: '已收到授权', 'org.agentteams.streaming': true,
        'org.agentteams.progress_only': true, 'org.agentteams.answer_preview': true,
        'org.agentteams.run': { version: '1', blocks: [{ type: 'text', text: '已收到授权' }] } },
    });
    renderChatRoom({ workerMatrixUserIds: ['@agent:test'] }, { '@agent:test': { runtime: 'qwenpaw', workerName: 'leader' } });
    act(() => useTypingStore.getState().setTypingUsers('!room:test', [{ userId: '@agent:test', displayName: 'agent' }]));
    expect(await screen.findByText('已收到授权')).toBeVisible();
    expect(screen.queryByText('思考中…')).not.toBeInTheDocument();
  });

  it('shows thinking on the timeline for a typing Agent and clears it when the reply appears', () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    const props = { workerMatrixUserIds: ['@agent:test'] };
    const view = renderChatRoom(props, { '@agent:test': { runtime: 'codex', workerName: 'dev-team-leader' } });
    const typing = [{ userId: '@agent:test', displayName: 'agent' }, { userId: '@human:test', displayName: '同事' }];
    expect(screen.queryByText('思考中…')).not.toBeInTheDocument();
    act(() => useTypingStore.getState().setTypingUsers('!room:test', typing));
    const pending = within(screen.getByTestId('virtuoso')).getByText('思考中…').closest('[data-chat-thinking]');
    expect(pending).toHaveTextContent('dev-team-leader思考中…');
    expect(screen.getByText('正在输入').closest('[data-chat-typing]')).toHaveTextContent('同事');
    expect(screen.getByTestId('virtuoso')).toContainElement(screen.getByText('正在输入'));
    expect(screen.getByText('正在输入').closest('[data-chat-typing]')).not.toHaveTextContent('agent');
    const startedAt = useTypingStore.getState().typingUsers['!room:test'][0].startedAt!;
    mocks.roomMessagesChunk.push({
      event_id: '$agent-reply', sender: '@agent:test', type: 'm.room.message', origin_server_ts: startedAt + 1,
      content: { msgtype: 'm.text', body: '配置已经核对。' },
    });
    view.rerender(<ChatProvider><ChatRoom roomId="!room:test" roomName="测试房间" {...props} /></ChatProvider>);
    expect(screen.getByText('配置已经核对。')).toBeVisible();
    expect(screen.queryByText('思考中…')).not.toBeInTheDocument();
    act(() => useTypingStore.getState().setTypingUsers('!room:test', typing.slice(0, 1)));
    expect(useTypingStore.getState().typingUsers['!room:test'][0].startedAt).toBe(startedAt);
    expect(screen.queryByText('思考中…')).not.toBeInTheDocument();
    expect(screen.queryByText('正在输入')).not.toBeInTheDocument();
  });

  it('includes a custom worker joining after planning but excludes people and absent agents', () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    mocks.roomMembersChunk.push(...['@me:test', '@person:test', '@worker42:test', '@assigned:test'].map(id => ({
      type: 'm.room.member', state_key: id, content: { membership: 'join' },
    })));
    const renderActivity = vi.fn(() => null);
    renderChatRoom({ taskRoom: true }, {
      '@worker42:test': { workerName: 'ops-helper', runtime: 'hermes' },
      '@absent:test': { workerName: 'another', runtime: 'hermes' },
    }, { reviewers: ['assigned'], renderActivity });
    expect(renderActivity).toHaveBeenLastCalledWith(expect.any(Array), ['@worker42:test', '@assigned:test'], expect.any(Number));
  });

  it.each([false, true])('quotes and mentions the sender without changing the draft (embedded=%s)', embedded => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    renderChatRoom({ taskRoom: embedded }, undefined, embedded);
    const original = screen.getByText('第一条').closest<HTMLElement>('[data-chat-message]')!;
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '针对第一条的回复' } });
    fireEvent.mouseEnter(original.querySelector('[data-chat-message-body]')!);
    fireEvent.click(within(original).getByRole('button', { name: '回复' }));
    expect(screen.getByText('@peer')).toBeInTheDocument();
    expect(input).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: '取消引用回复' }));
    expect(screen.queryByText('@peer')).not.toBeInTheDocument();
    expect(input).toHaveValue('针对第一条的回复');
    fireEvent.click(within(original).getByRole('button', { name: '回复' }));
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));
    expect(mocks.sendMutate).toHaveBeenCalledWith(expect.objectContaining({
      body: '@peer 针对第一条的回复',
      extra: { 'm.mentions': { user_ids: ['@peer:test'] } },
      formattedBody: '<a href="https://matrix.to/#/%40peer%3Atest">peer</a> 针对第一条的回复',
      relatesTo: { 'm.in_reply_to': { event_id: '$old' } },
    }), expect.anything());
    expect(screen.getAllByText('peer').some(label => label.closest('[data-chat-message="user"]'))).toBe(true);
  });

  it('keeps the reply relation without automatically mentioning the Leader in a direct conversation', () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    mocks.roomMembersChunk.push(...['@me:test', '@peer:test'].map(id => ({
      type: 'm.room.member', state_key: id, content: { membership: 'join' },
    })));
    renderChatRoom({ agentRole: 'leader', workerMatrixUserIds: ['@peer:test'] });
    const original = screen.getByText('第一条').closest<HTMLElement>('[data-chat-message]')!;
    fireEvent.click(within(original).getByRole('button', { name: '回复' }));
    expect(screen.queryByText('@peer')).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '这条消息' } });
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));
    expect(mocks.sendMutate.mock.calls.at(-1)?.[0]).toMatchObject({
      body: '这条消息',
      extra: {},
      relatesTo: { 'm.in_reply_to': { event_id: '$old' } },
    });
    expect(mocks.sendMutate.mock.calls.at(-1)?.[0].extra['m.mentions']).toEqual({ user_ids: ['@peer:test'] });
  });

  it('keeps the thread root while mentioning the author of a quoted message in that thread', () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    mocks.threadMessagesChunk.push({
      event_id: '$thread-reply', sender: '@reviewer:test', type: 'm.room.message', origin_server_ts: 3000,
      content: { msgtype: 'm.text', body: '需要复核', 'm.relates_to': { rel_type: 'm.thread', event_id: '$old' } },
    });
    renderChatRoom();
    const original = screen.getByText('第一条').closest<HTMLElement>('[data-chat-message]')!;
    fireEvent.mouseEnter(original.querySelector('[data-chat-message-body]')!);
    fireEvent.click(within(original).getByRole('button', { name: '查看话题' }));
    const panel = within(screen.getByRole('complementary'));
    const message = panel.getByText('需要复核').closest<HTMLElement>('[data-chat-message]')!;
    fireEvent.mouseEnter(message.querySelector('[data-chat-message-body]')!);
    fireEvent.click(within(message).getByRole('button', { name: '回复' }));
    expect(panel.getByText('@reviewer')).toBeInTheDocument();
    fireEvent.change(panel.getByRole('textbox'), { target: { value: '已复核' } });
    fireEvent.click(panel.getByRole('button', { name: '发送' }));
    expect(mocks.sendMutate).toHaveBeenCalledWith(expect.objectContaining({
      body: '@reviewer 已复核',
      extra: { 'm.mentions': { user_ids: ['@reviewer:test'] } },
      formattedBody: '<a href="https://matrix.to/#/%40reviewer%3Atest">reviewer</a> 已复核',
      relatesTo: { rel_type: 'm.thread', event_id: '$old', 'm.in_reply_to': { event_id: '$thread-reply' } },
    }), expect.anything());
  });

  it('renders an edited historical reply with a quote that jumps to the original', () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    mocks.roomMessagesChunk.push(
      { event_id: '$reply', sender: '@me:test', type: 'm.room.message', origin_server_ts: 3000,
        content: { msgtype: 'm.text', body: '原来的回复', 'm.relates_to': { 'm.in_reply_to': { event_id: '$old' } } } },
      { event_id: '$edit', sender: '@me:test', type: 'm.room.message', origin_server_ts: 4000,
        content: { msgtype: 'm.text', body: '* 修改后的回复', 'm.relates_to': { rel_type: 'm.replace', event_id: '$reply' },
          'm.new_content': { msgtype: 'm.text', body: '修改后的回复' } } },
    );
    renderChatRoom();
    const reply = screen.getByText('修改后的回复').closest<HTMLElement>('[data-chat-message]')!;
    const quote = within(reply).getByRole('button', { name: /回复给：peer.*第一条/ });
    fireEvent.click(quote);
    expect(mocks.virtuoso.scrollToIndex).toHaveBeenCalledWith(expect.objectContaining({ index: 0, align: 'center' }));
  });

  it('lists nested quoted replies together under the original message as a topic', async () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    const quoted = '这是一段很长的原文，时间线只展示开头的几个字，完整内容可以在浮层里阅读。';
    const originalEvent = mocks.roomMessagesChunk[0] as { content: { body: string } };
    originalEvent.content.body = quoted;
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    mocks.roomMessagesChunk.push(
      { event_id: '$first', sender: '@me:test', type: 'm.room.message', origin_server_ts: 3000,
        content: { msgtype: 'm.text', body: '客服回复', 'm.relates_to': { 'm.in_reply_to': { event_id: '$old' } } } },
      { event_id: '$second', sender: '@peer:test', type: 'm.room.message', origin_server_ts: 4000,
        content: { msgtype: 'm.text', body: '继续跟进', 'm.relates_to': { 'm.in_reply_to': { event_id: '$first' } } } },
    );
    try {
      renderChatRoom();
      const reply = screen.getAllByText('客服回复').find(node => node.localName === 'div')!.closest<HTMLElement>('[data-chat-message]')!;
      const quote = within(reply).getByRole('button', { name: /回复给：peer/ });
      expect(quote).toHaveTextContent('…');
      expect(quote).not.toHaveTextContent('完整内容可以在浮层里阅读');
      fireEvent.focus(quote);
      expect(await screen.findByRole('tooltip')).toHaveTextContent(quoted);
      fireEvent.blur(quote);

      const original = screen.getByText(quoted).closest<HTMLElement>('[data-chat-message]')!;
      fireEvent.click(within(original).getByRole('button', { name: /2 条回复/ }));
      const panel = within(screen.getByRole('complementary'));
      expect(panel.getByText('客服回复', { selector: 'div' })).toBeInTheDocument();
      expect(panel.getByText('继续跟进')).toBeInTheDocument();
      expect(panel.getByText(quoted, { selector: 'div' })).toBeInTheDocument();
      fireEvent.click(panel.getByRole('button', { name: '返回话题列表' }));
      expect(panel.getByRole('button', { name: /2 条回复/ })).toBeInTheDocument();
    } finally {
      originalEvent.content.body = '第一条';
      vi.unstubAllGlobals();
    }
  });

  it('opens topics from message actions and groups Agent steps with their answers', () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    const agent = '@worker:test';
    const entry = (id: string, seconds: number, body: string, runId: string): MatrixEvent => ({
      event_id: id, origin_server_ts: seconds * 1000, sender: agent, type: 'm.room.message',
      content: { msgtype: 'm.text', body, 'org.agentteams.run_id': runId,
        'm.relates_to': { rel_type: 'm.thread', event_id: '$old' } },
    });
    mocks.threadMessagesChunk.push(
      entry('$step1', 3, 'Thinking:\n\n验证第一条', 'run1'),
      entry('$tool1', 4, 'Thinking:\n\n继续验证', 'run1'),
      entry('$answer1', 5, '第一次处理已完成', 'run1'),
      entry('$step2', 6, 'Thinking:\n\n验证第二条', ''),
      entry('$answer2', 7, '第二次处理已完成', ''),
    );
    renderChatRoom({}, { [agent]: { workerName: 'worker', runtime: 'qwenpaw' } });
    const original = screen.getByText('第一条').closest<HTMLElement>('[data-chat-message]')!;
    fireEvent.mouseEnter(original.querySelector('[data-chat-message-body]')!);
    fireEvent.click(within(original).getByRole('button', { name: '查看话题' }));
    const panel = within(screen.getByRole('complementary'));
    const first = panel.getByText('第一次处理已完成').closest<HTMLElement>('[data-chat-message]')!;
    const second = panel.getByText('第二次处理已完成').closest<HTMLElement>('[data-chat-message]')!;
    expect(panel.getAllByRole('button', { name: /^执行过程/ })).toHaveLength(2);
    expect(first).not.toBe(second);
    expect(within(first).getByText('2 步')).toBeInTheDocument();
    expect(within(second).getByText('1 步')).toBeInTheDocument();
    expect(panel.getByText('2 条回复')).toBeInTheDocument();
  });

  function observeMention() {
    let visible: (() => void) | undefined;
    vi.stubGlobal('IntersectionObserver', class {
      private callback: IntersectionObserverCallback;
      constructor(callback: IntersectionObserverCallback) { this.callback = callback; }
      observe(target: Element) {
        if (!target.hasAttribute('data-mention-target')) return;
        visible = () => this.callback([{
          target, isIntersecting: true, intersectionRect: { height: 80 }, boundingClientRect: { height: 80 },
        } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
      }
      disconnect() {}
    });
    return () => {
      expect(visible).toBeDefined();
      visible?.();
    };
  }

  it('opens and highlights the exact mentioned thread reply even when its root is outside loaded history', async () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true, homeserver: 'https://hs.test', accessToken: 'test' });
    const showTarget = observeMention();
    useSectionStore.setState({ mentionRoomId: '!room:test' });
    const getEvent = vi.spyOn(matrixApi, 'getRoomEvent').mockResolvedValue({
      event_id: '$root', sender: '@peer:test', type: 'm.room.message', origin_server_ts: 500,
      content: { msgtype: 'm.text', body: 'Older thread root' },
    });
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    mocks.roomMessagesChunk.push({ event_id: '$thread-mention', sender: '@peer:test', type: 'm.room.message', origin_server_ts: 3000,
      content: { msgtype: 'm.text', body: 'Mentioned thread reply', 'm.mentions': { user_ids: ['@me:test'] },
        'm.relates_to': { rel_type: 'm.thread', event_id: '$root' } } });
    renderChatRoom();
    await waitFor(() => expect(useSectionStore.getState().mentionRoomId).toBeNull());
    expect(getEvent).toHaveBeenCalledWith('https://hs.test', 'test', '!room:test', '$root');
    expect(within(screen.getByRole('complementary')).getByText('Mentioned thread reply').closest('.chat-thread-jump')).toBeInTheDocument();
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center' });
    expect(mocks.sendReceiptMutate).not.toHaveBeenCalled();
    showTarget();
    await waitFor(() => expect(mocks.setReadMarkerMutate).toHaveBeenCalledWith(
      { roomId: '!room:test', eventId: '$thread-mention' }, expect.anything(),
    ));
    expect(mocks.sendReceiptMutate).not.toHaveBeenCalled();
    getEvent.mockRestore();
  });
  it('lands on an actual mention rather than the read marker or latest unrelated message', async () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    const showTarget = observeMention();
    useSectionStore.setState({ mentionRoomId: '!room:test' });
    mocks.roomMessagesChunk.push(
      { event_id: '$mention', sender: '@peer:test', type: 'm.room.message', origin_server_ts: 3000, content: { msgtype: 'm.text', body: 'Please review this', 'm.mentions': { user_ids: ['@me:test'] } } },
      { event_id: '$other', sender: '@peer:test', type: 'm.room.message', origin_server_ts: 4000, content: { msgtype: 'm.text', body: 'Not your mention', 'm.mentions': { user_ids: ['@someone:test'] } } },
    );
    renderChatRoom();
    await waitFor(() => expect(useSectionStore.getState().mentionRoomId).toBeNull());
    expect(mocks.virtuoso.scrollToIndex).toHaveBeenLastCalledWith(expect.objectContaining({ index: 3, align: 'center' }));
    expect(mocks.sendReceiptMutate).not.toHaveBeenCalled();
    expect(screen.queryByText('@ 提到了你')).not.toBeInTheDocument();
    useRoomMetaStore.getState().setRoomMeta('!room:test', {
      unreadCount: 2, unreadHighlightCount: 1, lastMessageTs: 4000, lastMentionTs: 3000,
    });
    showTarget();
    await waitFor(() => expect(mocks.sendReceiptMutate).toHaveBeenCalledWith({ roomId: '!room:test', eventId: '$mention' }));
    expect(useRoomMetaStore.getState().meta['!room:test'].unreadHighlightCount).toBe(1);
    act(() => mocks.setReadMarkerMutate.mock.calls.at(-1)?.[1].onSuccess());
    expect(useRoomMetaStore.getState().meta['!room:test']).toMatchObject({ unreadCount: 2, unreadHighlightCount: 0 });
  });
  it.each([
    ['image/png', 'm.image', ['stop', 'steer', 'steer_media'], true],
    ['application/pdf', 'm.file', ['stop', 'steer', 'steer_media'], true],
    ['image/png', 'm.image', ['stop', 'steer'], false],
  ] as const)('binds %s uploads only to an execution that accepts media', async (mime, msgtype, capabilities, controlled) => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    mocks.roomMembersChunk.push(...['@me:test', '@peer:test'].map(id => ({
      type: 'm.room.member', state_key: id, content: { membership: 'join' },
    })));
    mocks.roomMessagesChunk.push({ event_id: '$status', sender: '@peer:test', type: 'm.room.message', origin_server_ts: 3000,
      content: { msgtype: 'm.notice', body: '正在工作', 'com.agentteams.execution': { run_id: '$run', status: 'running', capabilities: [...capabilities] } } });

    renderChatRoom({ agentRole: 'operations', workerMatrixUserIds: ['@peer:test'], roomRuntime: 'codex' });
    const file = new File(['attachment'], 'attachment', { type: mime });
    fireEvent.paste(screen.getByRole('textbox'), { clipboardData: { files: [file], items: [], getData: () => '' } });
    expect(screen.getByRole('button', { name: '移除 attachment' })).toBeInTheDocument();
    expect(mocks.uploadMutateAsync).not.toHaveBeenCalled();
    expect(mocks.sendMutateAsync).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));

    await waitFor(() => expect(mocks.sendMutateAsync).toHaveBeenCalled());
    const { extra } = mocks.sendMutateAsync.mock.calls.at(-1)?.[0];
    expect(extra).toMatchObject({ msgtype, url: 'mxc://hs.test/file' });
    expect(extra['com.agentteams.control']).toEqual(controlled
      ? { action: 'steer', run_id: '$run', agent_id: '@peer:test' } : undefined);
  });

  it.each([
    ['screenshot.png', 'image/png', 'm.image'],
    ['proof.txt', 'text/plain', 'm.file'],
    ['report.html', 'text/html', 'm.file'],
    ['slides.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'm.file'],
    ['demo.mp4', 'video/mp4', 'm.file'],
  ])('sends %s and its caption in one Matrix event', async (filename, mime, msgtype) => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    renderChatRoom();
    const composer = screen.getByRole('textbox');
    const photo = new File(['attachment'], filename, { type: mime });
    fireEvent.paste(composer, { clipboardData: { files: [photo], items: [], getData: () => '' } });
    fireEvent.change(composer, { target: { value: '请检查图片里标红的按钮' } });
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));
    await waitFor(() => expect(mocks.sendMutate).toHaveBeenCalledTimes(1));
    expect(mocks.uploadMutateAsync).toHaveBeenCalledTimes(1);
    expect(mocks.sendMutate.mock.calls[0][0]).toMatchObject({
      body: '请检查图片里标红的按钮',
      extra: { msgtype, filename, url: 'mxc://hs.test/file', info: { mimetype: mime, size: photo.size } },
    });
    expect(mocks.sendMutateAsync).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: '移除 ' + filename })).toBeNull();
    });
  });

  it.each(['operations', undefined] as const)('sends into the running direct execution (%s)', agentRole => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    mocks.roomMembersChunk.push(...['@me:test', '@peer:test'].map(id => ({
      type: 'm.room.member', state_key: id, content: { membership: 'join' },
    })));
    mocks.roomMessagesChunk.push({ event_id: '$status', sender: '@peer:test', type: 'm.room.message', origin_server_ts: 3000,
      content: { msgtype: 'm.notice', body: '正在工作', 'com.agentteams.execution': { run_id: '$run', status: 'running', capabilities: ['stop', 'steer'] } } });
    const props = { agentRole, workerMatrixUserIds: ['@peer:test'], roomRuntime: 'codex' as const };
    const view = renderChatRoom(props);
    expect(screen.queryByText('正在工作')).toBeNull();
    expect(screen.queryByText('发送会补充到当前执行。')).toBeNull();
    expect(screen.getByText('思考中…')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '停止执行' }));
    expect(mocks.sendMutate.mock.calls.at(-1)?.[0].extra['com.agentteams.control']).toEqual({ action: 'stop', run_id: '$run', agent_id: '@peer:test' });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '只看杭州' } });
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));
    expect(mocks.sendMutate.mock.calls.at(-1)?.[0]).toMatchObject({ body: '只看杭州' });
    expect(mocks.sendMutate.mock.calls.at(-1)?.[0].extra['com.agentteams.control']).toEqual({ action: 'steer', run_id: '$run', agent_id: '@peer:test' });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '另外查南京' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    expect(mocks.sendMutate.mock.calls.at(-1)?.[0]).toMatchObject({ body: '另外查南京' });
    expect(mocks.sendMutate.mock.calls.at(-1)?.[0].extra['com.agentteams.control']).toEqual({ action: 'steer', run_id: '$run', agent_id: '@peer:test' });
    expect(screen.queryByRole('button', { name: '补充当前执行' })).toBeNull();
    mocks.roomMessagesChunk.push({ event_id: '$done', sender: '@peer:test', type: 'm.room.message', origin_server_ts: 4000,
      content: { msgtype: 'm.notice', body: '执行完成', 'com.agentteams.execution': { run_id: '$run', status: 'completed', capabilities: ['stop', 'steer'] } } });
    view.rerender(<ChatProvider><ChatRoom roomId="!room:test" roomName="测试房间" {...props} /></ChatProvider>);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '另开一个任务' } });
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));
    expect(mocks.sendMutate.mock.calls.at(-1)?.[0].extra['com.agentteams.control']).toBeUndefined();
  });
  function groupNotice(sender: string, run: string, status = 'running', user = '@me:test'): MatrixEvent {
    return {
      event_id: '$' + run + status, sender, type: 'm.room.message', origin_server_ts: 3000,
      content: { msgtype: 'm.notice', body: status, 'org.agentteams.progress_only': true,
        'com.agentteams.execution': { run_id: run, message_run_id: 'message-' + run, status,
          capabilities: ['group_stop', 'group_steer'], controllers: [user] } },
    };
  }

  function joinGroup() {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true, homeserver: 'https://hs.test', accessToken: 'tok' });
    mocks.roomMembersChunk.push(...['@me:test', '@peer:test', '@other:test'].map(id => ({
      type: 'm.room.member', state_key: id, content: { membership: 'join' },
    })));
  }

  it.each([true, false])('stops a joined Agent without a platform roster (task=%s)', taskRoom => {
    joinGroup();
    mocks.roomMessagesChunk.push(groupNotice('@peer:test', 'r1'));
    renderChatRoom({ taskRoom });
    expect(screen.queryByText('running')).toBeNull();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '保留草稿' } });
    fireEvent.click(screen.getByRole('button', { name: '停止执行' }));
    const request = mocks.sendMutate.mock.calls.at(-1)?.[0];
    expect(request.roomId).toBe('!room:test');
    expect(request.extra['com.agentteams.group_control']).toMatchObject({
      action: 'stop', targets: [{ agent_id: '@peer:test', run_id: 'r1' }],
    });
    expect(screen.getByRole('textbox')).toHaveValue('保留草稿');
  });

  it('only stops the selected group execution when multiple Agents are running', async () => {
    joinGroup();
    mocks.roomMessagesChunk.push(groupNotice('@peer:test', 'r1'), groupNotice('@other:test', 'r2'));
    renderChatRoom({ taskRoom: true });
    fireEvent.keyDown(screen.getByRole('button', { name: '停止执行' }), { key: 'Enter' });
    expect(mocks.sendMutate).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('menuitem', { name: /other/ }));
    expect(mocks.sendMutate.mock.calls.at(-1)?.[0].extra['com.agentteams.group_control'].targets)
      .toEqual([{ agent_id: '@other:test', run_id: 'r2' }]);
  });

  it('excludes ended, unauthorized and non-member executions', () => {
    joinGroup();
    mocks.roomMessagesChunk.push(groupNotice('@peer:test', 'r1'), groupNotice('@peer:test', 'r1', 'stopped'),
      groupNotice('@other:test', 'r2', 'running', '@admin:test'), groupNotice('@left:test', 'r3'));
    renderChatRoom({ taskRoom: true });
    expect(screen.queryByRole('button', { name: '停止执行' })).toBeNull();
  });

  it.each([true, false])('recovers a long run without loading older chat (known runtime=%s)', async knownRuntime => {
    joinGroup();
    mocks.olderMessages.hasNextPage = true;
    mocks.roomMessagesChunk.push({ event_id: '$progress', sender: '@peer:test', type: 'm.room.message',
      origin_server_ts: Date.now(), content: { msgtype: 'm.notice', body: '正在测试', 'org.agentteams.progress_only': true,
        'org.agentteams.run': { version: '1', run_id: 'message-r1', blocks: [
          { type: 'tool_call', tool_call_id: 'tool', tool_name: 'test', status: 'running' },
        ] } } });
    const older = vi.spyOn(matrixApi, 'getRoomMessages')
      .mockResolvedValueOnce({ start: 'before', end: 'older', chunk: [] })
      .mockResolvedValueOnce({ start: 'older', end: '', chunk: [
        groupNotice('@other:test', 'r1'), groupNotice('@peer:test', 'r1'),
      ] });
    try {
      renderChatRoom({ taskRoom: true }, knownRuntime ? { '@peer:test': { runtime: 'codex', workerName: 'peer' } } : {});
      fireEvent.click(await screen.findByRole('button', { name: '停止执行' }));
      expect(mocks.sendMutate.mock.calls.at(-1)?.[0].extra['com.agentteams.group_control'].targets)
        .toEqual([{ agent_id: '@peer:test', run_id: 'r1' }]);
      expect(older).toHaveBeenCalledTimes(2);
      expect(mocks.olderMessages.fetchNextPage).not.toHaveBeenCalled();
    } finally {
      older.mockRestore();
    }
  });

  it('permits explicit stop but never auto-steers a lone Task room Worker', () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    mocks.roomMembersChunk.push(...['@me:test', '@peer:test', '@other:test'].map(id => ({
      type: 'm.room.member', state_key: id, content: { membership: 'join' },
    })));
    mocks.roomMessagesChunk.push({
      event_id: '$task-status', sender: '@peer:test', type: 'm.room.message', origin_server_ts: 3000,
      content: { msgtype: 'm.notice', body: 'Task is running', 'org.agentteams.progress_only': true,
        'com.agentteams.execution': { run_id: 'task-control', message_run_id: '$old', status: 'running',
          capabilities: ['group_stop', 'group_steer'], controllers: ['@me:test'] } },
    });
    renderChatRoom({ taskRoom: true, taskId: 'task-1', workerMatrixUserIds: ['@peer:test'] });
    const turn = screen.getByText('第一条').closest<HTMLElement>('[data-chat-message]')!;
    fireEvent.mouseEnter(turn.querySelector('[data-chat-message-body]')!);
    fireEvent.click(within(turn).getByRole('button', { name: '终止本轮执行' }));
    expect(mocks.sendMutate.mock.calls.at(-1)?.[0].extra['com.agentteams.group_control']).toMatchObject({
      action: 'stop', targets: [{ agent_id: '@peer:test', run_id: 'task-control' }],
    });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '注意验收条件' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    expect(mocks.sendMutate.mock.calls.at(-1)?.[0]).toMatchObject({ body: '注意验收条件', extra: {} });
    expect(mocks.sendMutate.mock.calls.at(-1)?.[0].extra['com.agentteams.group_control']).toBeUndefined();
    expect(mocks.sendMutate.mock.calls.at(-1)?.[0].extra['m.mentions']).toBeUndefined();
    fireEvent.click(within(turn).getByRole('button', { name: '回复' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '继续核对' } });
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));
    expect(mocks.sendMutate.mock.calls.at(-1)?.[0].extra['com.agentteams.group_control']).toBeUndefined();
  });

  it.each([true, false])('only addresses the Worker implicitly in a verified DM (private=%s)', privateRoom => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    const members = privateRoom ? ['@me:test', '@peer:test'] : ['@me:test', '@peer:test', '@other:test'];
    mocks.roomMembersChunk.push(...members.map(id => ({
      type: 'm.room.member', state_key: id, content: { membership: 'join' },
    })));
    renderChatRoom({ roomWorkerName: 'peer', workerMatrixUserIds: ['@peer:test'] });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '你好' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    const request = mocks.sendMutate.mock.calls.at(-1)?.[0];
    expect(request.body).toBe('你好');
    expect(request.extra['m.mentions']).toEqual(privateRoom ? { user_ids: ['@peer:test'] } : undefined);
  });

  it('sends a Leader DM into the active turn advertised on the group protocol', () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    mocks.roomMembersChunk.push(...['@me:test', '@peer:test'].map(id => ({
      type: 'm.room.member', state_key: id, content: { membership: 'join' },
    })));
    mocks.roomMessagesChunk.push({
      event_id: '$dm-status', sender: '@peer:test', type: 'm.room.message', origin_server_ts: 3000,
      content: { msgtype: 'm.notice', body: 'Working', 'org.agentteams.progress_only': true,
        'com.agentteams.execution': { run_id: 'leader-run', message_run_id: '$old', status: 'running',
          capabilities: ['group_stop', 'group_steer'], controllers: ['@me:test'] } },
    });
    renderChatRoom({ agentRole: 'leader', workerMatrixUserIds: ['@peer:test'] });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '也调研 AgentTeams' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    const request = mocks.sendMutate.mock.calls.at(-1)?.[0];
    expect(request).toMatchObject({ body: '也调研 AgentTeams' });
    expect(request.extra['m.mentions']).toEqual({ user_ids: ['@peer:test'] });
    expect(mocks.sendMutate.mock.calls.at(-1)?.[0].extra['com.agentteams.group_control']).toMatchObject({
      action: 'steer', targets: [{ agent_id: '@peer:test', run_id: 'leader-run' }],
    });
  });

  it.each([false, true])('keeps a message without a clear execution target in the room (taskRoom=%s)', taskRoom => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    const agents = taskRoom ? ['@peer:test', '@other:test'] : ['@peer:test'];
    mocks.roomMembersChunk.push(...['@me:test', '@peer:test', '@other:test'].map(id => ({
      type: 'm.room.member', state_key: id, content: { membership: 'join' },
    })));
    mocks.roomMessagesChunk.push(...agents.map((sender, index) => ({
      event_id: `$status-${index}`, sender, type: 'm.room.message', origin_server_ts: 3000 + index,
      content: { msgtype: 'm.notice', body: 'Working', 'com.agentteams.execution': {
        run_id: `run-${index}`, message_run_id: `message-${index}`, status: 'running',
        capabilities: ['group_steer'], controllers: ['@me:test'],
      } },
    })));
    renderChatRoom({ taskRoom, workerMatrixUserIds: agents });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '下午再讨论这个' } });
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));
    const request = mocks.sendMutate.mock.calls.at(-1)?.[0];
    expect(request).toMatchObject({ body: '下午再讨论这个' });
    expect(request.extra['com.agentteams.group_control']).toBeUndefined();
  });
  it('uses the saved Enter preference to queue input in the actual room composer', () => {
    useAgentTeamsStore.setState({ replyEnterAction: 'queue' });
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    mocks.roomMembersChunk.push(...['@me:test', '@peer:test'].map(id => ({
      type: 'm.room.member', state_key: id, content: { membership: 'join' },
    })));
    mocks.roomMessagesChunk.push({ event_id: '$status', sender: '@peer:test', type: 'm.room.message', origin_server_ts: 3000,
      content: { 'com.agentteams.execution': { run_id: '$run', status: 'running', capabilities: ['stop', 'steer'] } } });
    renderChatRoom({ workerMatrixUserIds: ['@peer:test'], roomRuntime: 'codex' });
    expect(screen.queryByText('发送会打断当前会话')).toBeNull();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '下一轮核对退款' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    expect(screen.getByRole('button', { name: '1 条排队中' })).toBeInTheDocument();
    expect(mocks.sendMutate).not.toHaveBeenCalled();
  });
  it('keeps queued input out of Matrix until selected and sends it as an independent message', async () => {
    useMatrixStore.setState({ userId: '@me:test', homeserver: 'https://queue.test', isLoggedIn: true });
    mocks.roomMembersChunk.push(...['@me:test', '@peer:test'].map(id => ({
      type: 'm.room.member', state_key: id, content: { membership: 'join' },
    })));
    mocks.roomMessagesChunk.push({ event_id: '$status', sender: '@peer:test', type: 'm.room.message', origin_server_ts: 3000,
      content: { 'com.agentteams.execution': { run_id: '$run', status: 'running', capabilities: ['stop', 'steer'] } } });
    const view = renderChatRoom({ workerMatrixUserIds: ['@peer:test'] });
    for (const content of ['原定下一步', '改查杭州', '删除这条']) {
      fireEvent.change(screen.getByRole('textbox'), { target: { value: content } });
      fireEvent.click(screen.getByRole('button', { name: '加入消息队列' }));
    }
    expect(screen.getByRole('textbox')).toHaveValue('');
    expect(mocks.sendMutate).not.toHaveBeenCalled();
    expect(mocks.sendMutateAsync).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '3 条排队中' }));
    fireEvent.click(screen.getByRole('button', { name: '删除第 3 条排队消息' }));
    mocks.roomMessagesChunk.push({ event_id: '$new-status', sender: '@peer:test', type: 'm.room.message', origin_server_ts: 4000,
      content: { 'com.agentteams.execution': { run_id: '$new-run', status: 'running', capabilities: ['stop', 'steer'] } } });
    view.rerender(<ChatProvider><ChatRoom roomId="!room:test" roomName="测试房间" workerMatrixUserIds={['@peer:test']} /></ChatProvider>);
    fireEvent.click(screen.getByRole('button', { name: '发送第 2 条排队消息' }));
    await waitFor(() => expect(mocks.sendMutateAsync).toHaveBeenCalledWith(expect.objectContaining({ body: '改查杭州' })));
    expect(mocks.sendMutateAsync.mock.calls.at(-1)?.[0].extra['com.agentteams.control']).toBeUndefined();
    await waitFor(() => expect(screen.getByRole('button', { name: '1 条排队中' })).toBeInTheDocument());
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    useRoomMetaStore.setState({ meta: {} });
    vi.clearAllMocks();
    mocks.roomMembersChunk.length = 0;
    mocks.threadMessagesChunk.length = 0;
    mocks.roomState.data = null;
    mocks.roomMessagesChunk.length = 2;
    mocks.olderMessages.hasNextPage = false;
    mocks.setAgentStatusMap({});
    useSectionStore.setState({ mentionRoomId: null });
    useTypingStore.setState({ typingUsers: {}, expiryMap: {} });
    useChatMessageQueue.setState({ queues: {} });
    useAgentTeamsStore.setState({ replyEnterAction: 'send', autoReconnect: false });
  });

  it('explains why a visible room cannot be used after the current user left', () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    mocks.roomState.data = [{ type: 'm.room.member', state_key: '@me:test', content: { membership: 'leave' } }];
    renderChatRoom();
    expect(screen.getByText('你尚未加入此房间。请让团队管理员将你添加为团队成员后再聊天。')).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toBeDisabled();
  });

  it.each([false, true])('only skips the automatic Leader mention for a verified two-member room (private=%s)', (privateRoom) => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    mocks.roomMembersChunk.push(...(privateRoom ? ['@me:test', '@leader:test'] : ['@me:test', '@leader:test', '@other:test']).map(id => ({
      type: 'm.room.member', state_key: id, content: { membership: 'join' },
    })));
    const onSendMessage = vi.fn();
    renderChatRoom({ agentRole: 'leader', workerMatrixUserIds: ['@leader:test'], onSendMessage });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '你好' } });
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));
    if (privateRoom) expect(onSendMessage).toHaveBeenCalledWith('你好', undefined, []);
    else expect(onSendMessage).toHaveBeenCalledWith('@leader 你好', undefined, [expect.objectContaining({ userId: '@leader:test' })]);
  });

  it('keeps history readable while a room is read only, then restores its composer', () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    const onSendMessage = vi.fn();
    const view = renderChatRoom({ canSend: false, onSendMessage });
    expect(screen.getByText('第一条')).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));
    expect(onSendMessage).not.toHaveBeenCalled();
    view.unmount();
    renderChatRoom({ canSend: true, onSendMessage });
    expect(screen.getByRole('textbox')).toBeEnabled();
  });

  it('blocks dropped files while archived and allows them after restoring', async () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    const view = renderChatRoom({ canSend: false });
    const dataTransfer = { types: ['Files'], files: [new File(['result'], 'result.txt')] };
    await act(async () => { fireEvent.drop(view.container.firstElementChild!, { dataTransfer }); });
    expect(mocks.uploadMutateAsync).not.toHaveBeenCalled();
    view.rerender(<ChatProvider><ChatRoom roomId="!room:test" roomName="测试房间" canSend /></ChatProvider>);
    await act(async () => { fireEvent.drop(view.container.firstElementChild!, { dataTransfer }); });
    expect(screen.getByRole('button', { name: '移除 result.txt' })).toBeInTheDocument();
    expect(mocks.uploadMutateAsync).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '发送消息' })); });
    expect(mocks.uploadMutateAsync).toHaveBeenCalledOnce();
  });

  it('stops manual and automatic failed-message retries when the room is archived', async () => {
    vi.useFakeTimers();
    try {
      useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
      mocks.sendMutate.mockImplementationOnce((_args: unknown, callbacks: { onError: (_error: Error) => void }) => {
        callbacks.onError(new MatrixRequestError('rate limit', 'M_LIMIT_EXCEEDED', 429, 1000));
      });
      const view = renderChatRoom();
      fireEvent.change(screen.getByRole('textbox'), { target: { value: 'follow up' } });
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: '发送消息' })); });
      expect(screen.getByTitle('重新发送')).toBeEnabled();
      view.rerender(<ChatProvider><ChatRoom roomId="!room:test" roomName="测试房间" canSend={false} /></ChatProvider>);
      act(() => { vi.advanceTimersByTime(2000); });
      expect(mocks.sendMutate).toHaveBeenCalledOnce();
      expect(screen.getByTitle('重新发送')).toBeDisabled();
      fireEvent.click(screen.getByTitle('重新发送'));
      expect(mocks.sendMutate).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('writes both m.read and m.fully_read when the user reaches the bottom', () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true, homeserver: 'https://hs.test', accessToken: 'tok' });
    useRoomMetaStore.setState({
      meta: { '!room:test': { unreadCount: 2, updatedAt: 1 } },
      activeRoomId: '!room:test',
    });

    renderChatRoom();

    const props = mocks.virtuoso.props as { atBottomStateChange: (_atBottom: boolean) => void };
    act(() => props.atBottomStateChange(true));

    // Optimistic clear of the sidebar badge.
    expect(useRoomMetaStore.getState().meta['!room:test'].unreadCount).toBe(0);
    // Both writes target the latest message.
    expect(mocks.sendReceiptMutate).toHaveBeenCalledWith({ roomId: '!room:test', eventId: '$new' });
    expect(mocks.setReadMarkerMutate).toHaveBeenCalledWith(
      expect.objectContaining({ roomId: '!room:test', eventId: '$new' }),
      expect.anything()
    );
  });

  it('keeps a newer mention when an earlier bottom receipt succeeds late', () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    const roomId = '!room:test';
    const store = useRoomMetaStore.getState();
    store.setRoomMeta(roomId, { unreadHighlightCount: 1, lastMentionTs: 2000 });
    renderChatRoom();
    const props = mocks.virtuoso.props as { atBottomStateChange: (_atBottom: boolean) => void };
    act(() => props.atBottomStateChange(true));
    expect(useRoomMetaStore.getState().meta[roomId].unreadHighlightCount).toBe(1);
    act(() => store.setRoomMeta(roomId, { unreadHighlightCount: 1, lastMentionTs: 3000 }));
    act(() => mocks.setReadMarkerMutate.mock.calls.at(-1)?.[1].onSuccess());
    expect(useRoomMetaStore.getState().meta[roomId].unreadHighlightCount).toBe(1);
  });

  it('still writes m.fully_read when the m.read receipt fails', () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true, homeserver: 'https://hs.test', accessToken: 'tok' });
    mocks.sendReceiptMutate.mockImplementation(() => Promise.reject(new Error('network down')));

    renderChatRoom();

    const props = mocks.virtuoso.props as { atBottomStateChange: (_atBottom: boolean) => void };
    act(() => props.atBottomStateChange(true));

    expect(mocks.setReadMarkerMutate).toHaveBeenCalledWith(
      expect.objectContaining({ roomId: '!room:test', eventId: '$new' }),
      expect.anything()
    );
  });

  it('advances the read position to the sent message after a successful send', () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true, homeserver: 'https://hs.test', accessToken: 'tok' });
    useRoomMetaStore.setState({
      meta: { '!room:test': { unreadCount: 2, updatedAt: 1 } },
      activeRoomId: '!room:test',
    });
    mocks.sendMutate.mockImplementation((_vars: unknown, handlers?: { onSuccess?: (_data: { event_id: string }) => void }) => {
      handlers?.onSuccess?.({ event_id: '$sent' });
    });

    renderChatRoom();

    const composer = screen.getByRole('textbox', { name: '消息' });
    fireEvent.change(composer, { target: { value: '你好' } });
    fireEvent.keyDown(composer, { key: 'Enter', shiftKey: false });

    expect(mocks.sendReceiptMutate).toHaveBeenCalledWith({ roomId: '!room:test', eventId: '$sent' });
    expect(mocks.setReadMarkerMutate).toHaveBeenCalledWith(
      expect.objectContaining({ roomId: '!room:test', eventId: '$sent' }),
      expect.anything()
    );
  });

  it('shows phase and runtime badges in the header', () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true, homeserver: 'https://hs.test', accessToken: 'tok' });
    renderChatRoom({ roomPhase: 'Running', roomRuntime: 'qwenpaw' });
    expect(screen.getByText('Running')).toBeInTheDocument();
    expect(screen.getByText('QwenPaw')).toBeInTheDocument();
  });

  it('keeps members and files mutually exclusive and closes the mobile context drawer', () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true, homeserver: 'https://hs.test', accessToken: 'tok' });
    renderChatRoom();

    const composer = screen.getByRole('textbox', { name: '消息' });
    fireEvent.change(composer, { target: { value: '尚未发送的草稿' } });
    const timeline = screen.getByTestId('virtuoso');
    fireEvent.click(screen.getByTitle('显示成员'));
    expect(screen.getByRole('complementary', { name: '会话上下文面板' })).toHaveClass('absolute', 'right-0');
    expect(screen.getByText('成员 (0)')).toBeInTheDocument();
    fireEvent.click(screen.getByTitle('显示文件'));
    expect(screen.queryByText('成员 (0)')).toBeNull();
    expect(screen.getByText('当前会话暂无附件')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '关闭上下文面板' }));
    expect(screen.queryByText('当前会话暂无附件')).toBeNull();
    expect(screen.getByTestId('virtuoso')).toBe(timeline);
    expect(screen.getByRole('textbox', { name: '消息' })).toBe(composer);
    expect(composer).toHaveValue('尚未发送的草稿');
  });

  it('keeps the task room utilities on the right while switching and collapsing the drawer', () => {
    const { container } = renderChatRoom({ taskRoom: true, taskId: 'task-1', headerActions: <button>归档</button> });
    const header = within(container.querySelector('[data-chat-room-header]')!);
    expect(header.getByRole('link', { name: '任务详情' })).toBeVisible();
    expect(header.getByRole('button', { name: '归档' })).toBeVisible();
    expect(header.queryByRole('button', { name: /成员|文件|话题/ })).toBeNull();
    const rail = within(screen.getByRole('navigation', { name: '会话资料' }));
    const members = rail.getByRole('button', { name: '成员' });
    fireEvent.click(members);
    const drawer = screen.getByRole('complementary', { name: '会话上下文面板' });
    expect(drawer).toHaveTextContent('成员 (0)');
    expect(members).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(rail.getByRole('button', { name: '话题' }));
    expect(drawer).toHaveTextContent('本空间暂无回复话题');
    fireEvent.click(within(drawer).getByRole('button', { name: '关闭上下文面板' }));
    expect(drawer).not.toBeInTheDocument();
    expect(rail.getByRole('button', { name: '文件' })).toBeVisible();
  });

  it('toggles the floating panel by click and keeps the draft when the pointer moves away', () => {
    renderChatRoom({ integratedSidebar: true, roomTaskData: { board: { tasks: [] }, roots: [], snapshots: [], count: 0 } });
    const toggle = screen.getByRole('button', { name: '展开上下文面板' });
    const composer = screen.getByRole('textbox', { name: '消息' });
    const timeline = screen.getByTestId('virtuoso');
    fireEvent.change(composer, { target: { value: '保留草稿和滚动位置' } });

    fireEvent.pointerEnter(toggle, { pointerType: 'mouse' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    const panel = screen.getByRole('complementary', { name: '会话上下文面板' });
    fireEvent.pointerLeave(panel, { pointerType: 'mouse' });
    expect(panel).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(panel).not.toBeInTheDocument();
    expect(screen.getByTestId('virtuoso')).toBe(timeline);
    expect(screen.getByRole('textbox', { name: '消息' })).toBe(composer);
    expect(composer).toHaveValue('保留草稿和滚动位置');
  });

  it.each(['operations', 'leader'] as const)('docks tasks and files consistently for the %s assistant', (agentRole) => {
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: true, media: query } as MediaQueryList)));
    try {
      renderChatRoom({ agentRole, integratedSidebar: true, roomTaskData: { board: { tasks: [] }, roots: [], snapshots: [], count: 0 } });
      const panel = screen.getByRole('complementary', { name: '会话上下文面板' });
      expect(within(panel).getByRole('button', { name: '任务' })).toHaveAttribute('aria-pressed', 'true');
      expect(panel).not.toHaveClass('absolute');
      fireEvent.click(within(panel).getByRole('button', { name: '文件' }));
      expect(panel).not.toHaveClass('absolute');
      expect(within(panel).getByRole('button', { name: '文件' })).toHaveAttribute('aria-pressed', 'true');
      fireEvent.click(within(panel).getByRole('button', { name: '关闭上下文面板' }));
      expect(panel).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: '任务 0' }));
      expect(screen.getByRole('button', { name: '任务' })).toHaveAttribute('aria-pressed', 'true');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([true, false])('shows all sent files in the timeline (task=%s)', taskRoom => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    const event = { event_id: '$result', type: 'm.room.message', sender: '@peer:test', origin_server_ts: 3000 };
    const file = { msgtype: 'm.file', body: 'evidence.log', url: 'mxc://hs.test/log',
      'm.relates_to': { rel_type: 'com.agentteams.attachment', event_id: '$result' },
      'org.agentteams.task_artifact': { taskId: 't1', artifactId: 'ref' } };
    mocks.roomMessagesChunk.push(
      { ...event, content: { msgtype: 'm.text', body: '阶段验证完成' } },
      { ...event, event_id: '$auto', content: file },
      { ...event, event_id: '$older', content: { ...file, body: 'test.py', 'm.relates_to': { rel_type: 'com.agentteams.attachment', event_id: '$old' } } },
      { ...event, event_id: '$manual', content: { msgtype: 'm.file', body: 'manual.md', url: 'mxc://hs.test/manual' } },
    );
    renderChatRoom({ taskRoom });
    expect(screen.getByText('阶段验证完成')).toBeVisible();
    for (const name of ['manual.md', 'test.py', 'evidence.log']) expect(screen.getByText(name)).toBeVisible();
  });

  it('lists room attachments, skips redacted files, and returns to the list after preview', () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true, homeserver: 'https://hs.test', accessToken: 'tok' });
    mocks.olderMessages.hasNextPage = true;
    const event = {
      event_id: '$file', type: 'm.room.message', sender: '@peer:test', origin_server_ts: 3000,
      content: { body: 'report.md', msgtype: 'm.file', url: 'mxc://hs.test/report' },
    };
    mocks.roomMessagesChunk.push(
      event, event,
      { ...event, event_id: '$warning', content: { msgtype: 'm.notice', body: '请确认后查看',
        'org.agentteams.task_artifact': { sensitive: true, name: 'log.txt', team: 'demo', taskId: 't1', artifactId: 'a'.repeat(64), version: 'b'.repeat(64) } } },
      { ...event, event_id: '$removed', content: { ...event.content, body: 'deleted.md' } },
      { event_id: '$redaction', type: 'm.room.redaction', sender: '@peer:test', origin_server_ts: 4000, content: { redacts: '$removed' } },
      { ...event, event_id: '$thread-file', content: { ...event.content, body: 'thread.html', 'm.relates_to': { rel_type: 'm.thread', event_id: '$new' } } },
    );
    renderChatRoom();
    fireEvent.click(screen.getByTitle('显示文件'));
    const files = within(screen.getByRole('region', { name: '会话附件' }));
    expect(files.getByRole('link', { name: '下载 report.md' })).toBeInTheDocument();
    expect(files.getByRole('link', { name: '确认下载' })).toHaveAttribute('download', 'log.txt');
    expect(files.getByRole('button', { name: '查看 thread.html' })).toBeInTheDocument();
    expect(files.queryByText('deleted.md')).toBeNull();
    fireEvent.click(files.getByRole('button', { name: '加载更早附件' }));
    expect(mocks.olderMessages.fetchNextPage).toHaveBeenCalledTimes(1);

    fireEvent.click(files.getByRole('button', { name: '查看 report.md' }));
    const preview = screen.getByRole('complementary', { name: '文件预览' });
    fireEvent.click(within(preview).getByRole('heading', { name: 'report.md' }));
    expect(preview).toBeInTheDocument();
    fireEvent.click(screen.getByRole('textbox'));
    expect(preview).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: '会话附件' })).toBeInTheDocument();
  });

  it.each(['running', 'waiting_user'])('ignores %s in another conversation for the assistant avatar', agentStatus => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    mocks.setAgentStatusMap({ '@peer:test': { agentStatus, runningTaskCount: 1, phase: 'Running' } });
    mocks.roomMembersChunk.push(...['@me:test', '@peer:test'].map(id => ({
      type: 'm.room.member', state_key: id, content: { membership: 'join' },
    })));
    const { container } = renderChatRoom({
      agentRole: 'operations', integratedSidebar: true, headerTitle: '助手', assistantOnline: true,
      workerMatrixUserIds: ['@peer:test'],
    });
    expect(container.querySelector('[data-assistant-activity]')).toHaveAttribute('data-assistant-activity', 'idle');
    act(() => useTypingStore.getState().setTypingUsers('!room:test', [{ userId: '@peer:test', displayName: 'peer' }]));
    expect(container.querySelector('[data-assistant-activity]')).toHaveAttribute('data-assistant-activity', 'working');
  });

  it('shows the session dot on worker avatars (and only workers) in the member list', () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true, homeserver: 'https://hs.test', accessToken: 'tok' });
    mocks.setAgentStatusMap({ '@w1:test': { agentStatus: 'running' } });
    mocks.roomMembersChunk.push(
      {
        type: 'm.room.member',
        state_key: '@w1:test',
        content: { membership: 'join', displayname: 'Worker One' },
      },
      {
        type: 'm.room.member',
        state_key: '@h1:test',
        content: { membership: 'join', displayname: 'Human One' },
      }
    );

    renderChatRoom();
    fireEvent.click(screen.getByTitle('显示成员'));

    const rows = screen.getAllByTitle('点击复制用户ID');
    const workerRow = rows.find((r) => r.textContent?.includes('Worker One'));
    const humanRow = rows.find((r) => r.textContent?.includes('Human One'));
    expect(workerRow).toBeTruthy();
    // Worker row: heartbeat says running → blue dot with the 运行中 label.
    expect(within(workerRow as HTMLElement).getByLabelText('运行中')).toBeInTheDocument();
    // Human row: no worker mapping → no dot at all.
    expect(within(humanRow as HTMLElement).queryByLabelText(/运行中|已完成|空闲/)).toBeNull();
  });

  it('Stopped phase forces the worker dot to idle even with a running heartbeat', () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true, homeserver: 'https://hs.test', accessToken: 'tok' });
    mocks.setAgentStatusMap({ '@w1:test': { agentStatus: 'running', runningTaskCount: 1, phase: 'Stopped' } });
    mocks.roomMembersChunk.push({
      type: 'm.room.member',
      state_key: '@w1:test',
      content: { membership: 'join', displayname: 'Worker One' },
    });

    renderChatRoom();
    fireEvent.click(screen.getByTitle('显示成员'));

    const rows = screen.getAllByTitle('点击复制用户ID');
    const workerRow = rows.find((r) => r.textContent?.includes('Worker One'));
    expect(workerRow).toBeTruthy();
    // Stopped container phase overrides the stale running heartbeat → idle dot.
    expect(within(workerRow as HTMLElement).getByLabelText('空闲')).toBeInTheDocument();
    expect(within(workerRow as HTMLElement).queryByLabelText('运行中')).toBeNull();
  });
});

describe('ChatRoom HITL reply correlation', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    mocks.roomMembersChunk.length = 0;
    mocks.roomMessagesChunk.length = 2;
    mocks.setAgentStatusMap({});
  });

  it('reconciles an approval receipt loaded in room history outside the global sweep', () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    useHitlInboxStore.setState({ confirmations: {}, resolutions: {} });
    const request = { version: 1, runtime: 'qwenpaw', request_id: 'req-history', tool_name: 'Bash', expires_at: 4000 };
    mocks.roomMessagesChunk.push(
      { event_id: '$pending-history', sender: '@agent:test', type: 'm.room.message', origin_server_ts: 3000,
        content: { msgtype: 'm.text', body: 'Approval', [RUNTIME_APPROVAL_KEY]: { ...request, status: 'pending' } } },
      { event_id: '$receipt-history', sender: '@agent:test', type: 'm.room.message', origin_server_ts: 3500,
        content: { msgtype: 'm.text', body: 'Approved', [RUNTIME_APPROVAL_KEY]: { ...request, status: 'approved' } } },
    );
    renderChatRoom();
    expect(screen.getByText('已批准', { exact: true })).toBeInTheDocument();
    expect(screen.queryByText('已超时', { exact: true })).not.toBeInTheDocument();
  });

  it('keeps old Antigravity decisions after the shared inbox evicts their receipts', () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    useHitlInboxStore.setState({ confirmations: {}, resolutions: {} });
    const request = { version: 1, runtime: 'antigravity', request_id: 'old', context_id: 'ctx',
      reply_format: 'com.agentteams.answer', tool_name: 'write_text', expires_at: 4000 };
    for (const [i, status] of ['pending', 'approved'].entries()) {
      mocks.roomMessagesChunk.push({ event_id: '$old-' + status, sender: '@agent:test', type: 'm.room.message',
        origin_server_ts: 3000 + i, content: { msgtype: 'm.text', body: 'Approval',
          [RUNTIME_APPROVAL_KEY]: { ...request, status } } });
    }
    renderChatRoom();
    act(() => {
      for (let i = 0; i < 60; i++) useHitlInboxStore.getState().resolveConfirmation('another-' + i, '@other:test', 'approved');
    });
    expect(useHitlInboxStore.getState().resolutions['$old-pending']).toBeUndefined();
    expect(screen.getByText('已批准', { exact: true })).toBeInTheDocument();
    expect(screen.queryByText('已超时', { exact: true })).not.toBeInTheDocument();
  });

  it('sends the intervention answer with an m.reference to its card event', () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true, homeserver: 'https://hs.test', accessToken: 'tok' });
    mocks.roomMessagesChunk.push({
      event_id: '$card',
      sender: '@agent:test',
      type: 'm.room.message',
      origin_server_ts: Date.now(),
      content: {
        msgtype: 'm.text',
        body: '请选择页面类型',
        'org.agentteams.run': {
          version: '1',
          blocks: [
            {
              type: 'confirmation',
              tool_name: 'ask_human',
              confirmation_id: 'conf-card',
              question: '请选择页面类型',
              options: [{ id: 'landing', label: '落地页', recommended: true }],
            },
          ],
        },
      },
    });

    renderChatRoom();
    fireEvent.click(screen.getByRole('button', { name: /提交选择/ }));

    expect(mocks.sendMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        roomId: '!room:test',
        body: expect.stringContaining('【干预答复】'),
        relatesTo: { rel_type: 'm.reference', event_id: '$card' },
      }),
      expect.anything(),
    );
  });

  it.each(['standalone', 'after placeholder', 'after edit'])('sends a reminder choice as a reply to the reminder (%s)', (scenario) => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true, homeserver: 'https://hs.test', accessToken: 'tok' });
    const reminder = { title: '研发团队助手', recipient: '@me:test' };
    const analysis = 'Issue #42 的导出验收标准缺少空数据场景，可能导致回归。';
    if (scenario !== 'standalone') {
      mocks.roomMessagesChunk.push({
        event_id: '$placeholder', sender: '@agent:test', type: 'm.room.message', origin_server_ts: Date.now() - 2000,
        content: { msgtype: 'm.text', body: '', format: 'org.matrix.custom.html', formatted_body: '' },
      });
      if (scenario === 'after edit') mocks.roomMessagesChunk.push({
        event_id: '$edit', sender: '@agent:test', type: 'm.room.message', origin_server_ts: Date.now() - 100,
        content: { msgtype: 'm.text', body: '* done', 'm.new_content': { msgtype: 'm.text', body: 'done' },
          'm.relates_to': { rel_type: 'm.replace', event_id: '$placeholder' } },
      });
    }
    mocks.roomMessagesChunk.push(
      { event_id: '$reminder-' + scenario, sender: '@agent:test', type: 'm.room.message', origin_server_ts: Date.now(),
        content: { msgtype: 'm.text', body: `${analysis}\n\n下一步怎么处理？\n1. 为 Issue #42 创建跟进任务\n2. 先补齐验收标准\n3. 暂不跟进`,
          'org.agentteams.assistant_reminder': reminder } },
      { event_id: '$info', sender: '@agent:test', type: 'm.room.message', origin_server_ts: Date.now() + 1,
        content: { msgtype: 'm.text', body: 'PR #43 已通过回归并合并。', 'org.agentteams.assistant_reminder': reminder } },
    );

    renderChatRoom({}, { '@agent:test': { runtime: 'codex', workerName: 'dev-team-leader' } });
    const summary = screen.getByText(analysis);
    const card = screen.getByRole('group', { name: '干预请求' });
    expect(summary.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('PR #43 已通过回归并合并。')).toBeInTheDocument();
    fireEvent.click(within(card).getByRole('radio', { name: '为 Issue #42 创建跟进任务' }));
    fireEvent.click(within(card).getByRole('button', { name: /提交选择/ }));
    expect(mocks.sendMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.stringContaining('为 Issue #42 创建跟进任务'),
        relatesTo: { 'm.in_reply_to': { event_id: '$reminder-' + scenario } },
      }),
      expect.anything(),
    );
  });
});

describe('takeRoomSearchDeepLink（B-1：面板命中带回的检索词）', () => {
  // replaceState 不触发 hashchange，正好用来单独验解析这一段。
  const setHash = (hash: string) => window.history.replaceState(null, '', `#${hash}`);

  beforeEach(() => resetRoomSearchDeepLinkForTests());
  afterEach(() => setHash('workbench/space'));

  it('认得面板写的 #workbench/space/<roomId>?q=…，并且同一个 hash 只交一次', () => {
    setHash(`${roomHash('!room:test').slice(1)}?q=${encodeURIComponent('缓存')}`);
    expect(takeRoomSearchDeepLink()).toBe('缓存');
    // ChatRoom 按房间 key 重挂载；交第二次的话，地址里残留的 ?q= 会把搜索条反复弹开。
    expect(takeRoomSearchDeepLink()).toBeNull();
  });

  it('路径不是会话页就不认：这个词在别的界面上没有意义', () => {
    setHash(`workbench/tasks?q=${encodeURIComponent('缓存')}`);
    expect(takeRoomSearchDeepLink()).toBeNull();
  });

  it('会话页上没有 q 时返回 null（普通进房不该弹搜索条）', () => {
    setHash('workbench/space');
    expect(takeRoomSearchDeepLink()).toBeNull();
  });
});
