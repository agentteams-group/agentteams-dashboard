import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MessageReadRoomContext, MessageReadStatus } from './message-read-status';
import { READ_AUDIENCE_KEY, SESSION_RECEIPT_TYPE, messageReadStatusKey } from '@/lib/message-read-status';
import { useMatrixStore } from '@/lib/matrix-store';
import { useReceiptStore, type DisplayMessage } from '@/hooks/use-matrix';

const message: DisplayMessage = {
  id: '$m', eventId: '$m', sender: '@me:hs', senderShort: '我', content: '请检查结果', timestamp: 100, type: 'm.text', isMe: true,
  rawContent: { [READ_AUDIENCE_KEY]: { version: 1, members: [
    { user_id: '@b:hs', display_name: 'Bob', kind: 'agent' },
    { user_id: '@a:hs', display_name: 'Alice', kind: 'agent' },
    { user_id: '@old:hs', display_name: '旧 Agent', kind: 'agent' },
  ] } },
};

function show(input = message, evidence = [
  { event_id: '$r1', sender: '@a:hs', type: SESSION_RECEIPT_TYPE, origin_server_ts: 200, content: { version: 1, status: 'read', 'm.relates_to': { rel_type: SESSION_RECEIPT_TYPE, event_id: '$m' } } },
  { event_id: '$r2', sender: '@b:hs', type: SESSION_RECEIPT_TYPE, origin_server_ts: 201, content: { version: 1, status: 'received', 'm.relates_to': { rel_type: SESSION_RECEIPT_TYPE, event_id: '$m' } } },
]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(messageReadStatusKey('http://matrix.test', '@me:hs', '!room:hs', '$m'), evidence);
  return render(<QueryClientProvider client={client}><MessageReadRoomContext.Provider value="!room:hs"><MessageReadStatus message={input} /></MessageReadRoomContext.Provider></QueryClientProvider>);
}

beforeEach(() => {
  useMatrixStore.setState({ homeserver: 'http://matrix.test', accessToken: 'token', userId: '@me:hs', isLoggedIn: true });
  useReceiptStore.setState({ receipts: {} });
});
afterEach(cleanup);

describe('message read interaction', () => {
  it('only shows the read count and lists read members first on mouse hover', () => {
    show();
    const trigger = screen.getByRole('button', { name: '消息阅读状态：已读 1' });
    expect(trigger.textContent).toBe('已读 1');
    expect(trigger.querySelector('svg')).toBeNull();
    expect(screen.queryByRole('list', { name: '阅读成员' })).not.toBeInTheDocument();
    fireEvent.pointerOver(trigger, { pointerType: 'mouse' });
    const list = screen.getByRole('list', { name: '阅读成员' });
    const rows = screen.getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual(['Alice已读', 'Bob未读']);
    expect(rows[0].lastElementChild).toHaveClass('text-muted-foreground');
    expect(rows[1].lastElementChild).toHaveClass('text-blue-600', 'dark:text-blue-400');
    expect(trigger.firstElementChild).toHaveClass('text-muted-foreground');
    expect(list.closest('[data-slot="popover-content"]')).toHaveClass('w-max', 'border', 'border-border/50', 'shadow-none');
    expect(rows[0]).not.toHaveClass('justify-between');
    expect(list.closest('[data-slot="popover-content"]')).toHaveAttribute('data-side', 'bottom');
    expect(screen.queryByText('消息阅读状态')).not.toBeInTheDocument();
    expect(screen.queryByText('Agent 加入会话后记为已读')).not.toBeInTheDocument();
    expect(screen.queryByText('旧 Agent')).not.toBeInTheDocument();
    expect(screen.queryByText('状态未知')).not.toBeInTheDocument();
    const panel = list.closest('[data-slot="popover-content"]')!;
    fireEvent.pointerOut(trigger, { pointerType: 'mouse', relatedTarget: panel });
    expect(list).toBeVisible();
    fireEvent.pointerOut(panel, { pointerType: 'mouse', relatedTarget: document.body });
    expect(screen.queryByRole('list', { name: '阅读成员' })).not.toBeInTheDocument();
  });

  it('only shows mentioned members', () => {
    show({ ...message, rawContent: { ...message.rawContent, 'm.mentions': { user_ids: ['@b:hs'] } } });
    const trigger = screen.getByRole('button', { name: '消息阅读状态：已读 0' });
    expect(trigger.textContent).toBe('已读 0');
    fireEvent.click(trigger);
    expect(screen.queryByText('Alice')).not.toBeInTheDocument();
    expect(screen.getByText('Bob')).toBeInTheDocument();
  });

  it.each([['Bob', '@b:hs', '未读'], ['Alice', '@a:hs', '已读']])(
    'shows only a label in a two-person room with %s and keeps the details available on click',
    (name, id, label) => {
      show({ ...message, rawContent: { [READ_AUDIENCE_KEY]: { version: 1, members: [
        { user_id: '@me:hs', display_name: '我', kind: 'human' },
        { user_id: id, display_name: name, kind: 'agent' },
      ] } } });
      const trigger = screen.getByRole('button', { name: `消息阅读状态：${label}` });
      expect(trigger.textContent).toBe(label);
      expect(screen.queryByText(name)).not.toBeInTheDocument();
      fireEvent.click(trigger);
      expect(screen.getByText(name)).toBeInTheDocument();
    },
  );

  it('renders no status entry when no Agent supports confirmation', () => {
    const { container } = show(message, []);
    expect(container).toBeEmptyDOMElement();
  });
});
