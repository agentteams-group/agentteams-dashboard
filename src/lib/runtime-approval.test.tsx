import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { normalizeToBlocks } from './a2ui/normalize';
import { parseRuntimeApprovalConfirmation } from './a2ui/parser';
import { useTaskReviews } from '@/hooks/use-task-reviews';
import type { BoardTask } from '@/hooks/use-task-board';
import { ingestHitlTimelineEvents, setTaskReviewAudience, useHitlInboxStore } from './hitl-inbox';
import { parseRuntimeApproval, runtimeApprovalPayload, RUNTIME_APPROVAL_KEY, type RuntimeApproval } from './runtime-approval';
import { ConfirmationCard, toConfirmationCardPayload } from '@/components/dashboard/sections/chat/confirmation-card';
import type { MatrixEvent } from './matrix-api';

vi.mock('@/lib/matrix-store', () => ({ useMatrixStore: (select: (_s: { userId: string; accessToken: string }) => unknown) =>
  select({ userId: '@me:test', accessToken: 'requester-token' }) }));
const room = '!room:test';
const sender = '@agent:test';
function approval(runtime: RuntimeApproval['runtime'], request_id = 'req-1'): RuntimeApproval {
  return { version: 1, runtime, request_id, status: 'pending', tool_name: 'Bash', parameters: '{"command":"echo probe"}', ...(runtime === 'codex' ? { context_id: 'thread-1:turn-1' } : ['hermes', 'deepseek-harness', 'openhuman'].includes(runtime) ? { context_id: 'context-1' } : {}) };
}
function event(id: string, data: RuntimeApproval, author = sender, timestamp = 1): MatrixEvent {
  return { type: 'm.room.message', event_id: id, sender: author, origin_server_ts: timestamp, content: { msgtype: 'm.text', body: 'Approval', [RUNTIME_APPROVAL_KEY]: data } };
}
beforeEach(() => useHitlInboxStore.getState().clearConfirmations());
afterEach(cleanup);

describe.each(['openclaw', 'qwenpaw', 'hermes', 'deepseek-harness', 'openhuman', 'codex'] as const)('%s approval lifecycle', (runtime) => {
  it('retains a receipt loaded before the older request history', () => {
    const data = approval(runtime);
    ingestHitlTimelineEvents(room, [event('$ack', { ...data, status: 'approved' }, sender, 2)], '@me:test');
    ingestHitlTimelineEvents(room, [event('$pending', data)], '@me:test');
    expect(useHitlInboxStore.getState().confirmations['$pending']).toBeUndefined();
    expect(useHitlInboxStore.getState().resolutions['$pending']?.answer).toBe('approved');
  });

  it('does not apply an earlier receipt from another owner or room', () => {
    const data = approval(runtime);
    ingestHitlTimelineEvents(room, [event('$other-owner', { ...data, status: 'approved' }, '@other:test', 2)], '@me:test');
    ingestHitlTimelineEvents('!other:test', [event('$other-room', { ...data, status: 'approved' }, sender, 2)], '@me:test');
    ingestHitlTimelineEvents(room, [event('$pending', data)], '@me:test');
    expect(useHitlInboxStore.getState().confirmations['$pending']).toBeDefined();
    expect(useHitlInboxStore.getState().resolutions['$pending']).toBeUndefined();
  });

  it('retains the original command and risk context after rejection', async () => {
    const data = { ...approval(runtime), risk_details: '需要人工确认此操作' };
    const input = event('$pending', data);
    ingestHitlTimelineEvents(room, [input], '@me:test');
    const block = normalizeToBlocks({ body: '', content: input.content, isStreaming: false })[0];
    render(<ConfirmationCard payload={{ ...toConfirmationCardPayload(block.payload!), resolutionKey: '$pending' }} onApprove={vi.fn()} onReject={() => true} />);
    fireEvent.click(screen.getByRole('button', { name: '拒绝本次' }));
    await screen.findByText('已提交，等待运行时确认');
    ingestHitlTimelineEvents(room, [event('$receipt', { ...data, status: 'rejected' }, sender, 2)], '@me:test');
    await waitFor(() => expect(screen.getByText('已拒绝')).toHaveClass('text-red-700'));
    expect(screen.getByText('echo probe')).toBeVisible();
    expect(screen.getByText('需要人工确认此操作')).toBeVisible();
    expect(screen.queryByRole('button', { name: '拒绝本次' })).not.toBeInTheDocument();
  });
  it('applies receipts in the same history batch as their request', () => {
    const data = approval(runtime);
    ingestHitlTimelineEvents(room, [event('$pending', data), event('$ack', { ...data, status: 'approved' }, sender, 2)], '@me:test');
    expect(useHitlInboxStore.getState().resolutions['$pending'].answer).toBe('approved');
    expect(useHitlInboxStore.getState().confirmations['$pending']).toBeUndefined();
  });
  it('allows a runtime receipt after the displayed deadline', async () => {
    const data = { ...approval(runtime), expires_at: Date.now() - 1000 };
    const input = event('$pending', data);
    ingestHitlTimelineEvents(room, [input], '@me:test');
    const blocks = normalizeToBlocks({ body: '', content: input.content, isStreaming: false });
    render(<ConfirmationCard payload={{ ...toConfirmationCardPayload(blocks[0].payload!), resolutionKey: '$pending' }} onApprove={vi.fn()} onReject={vi.fn()} />);
    expect(screen.getByText('已超时')).toBeInTheDocument();
    expect(useHitlInboxStore.getState().resolutions['$pending']).toBeUndefined();
    ingestHitlTimelineEvents(room, [event('$ack', { ...data, status: 'approved' }, sender, 2)], '@me:test');
    await waitFor(() => expect(screen.getByText('已批准')).toBeInTheDocument());
    expect(screen.getByText('已批准')).toHaveClass('text-emerald-700');
  });
  it('renders the runtime contract and binds the exact request command', async () => {
    const data = approval(runtime);
    const input = event('$pending', data);
    ingestHitlTimelineEvents(room, [input], '@me:test');
    const blocks = normalizeToBlocks({ body: 'Approval', runtime, content: input.content, isStreaming: false });
    const send = vi.fn(() => true);
    const payload = { ...toConfirmationCardPayload(blocks[0].payload!), resolutionKey: '$pending' };
    render(<ConfirmationCard payload={payload} onApprove={send} onReject={send} />);
    fireEvent.click(screen.getByRole('button', { name: /批准本次/ }));
    await screen.findByText('已提交，等待运行时确认');
    expect(send).toHaveBeenCalledWith(runtimeApprovalPayload(data).approveReply, expect.objectContaining({ confirmation_id: 'req-1' }));
    expect(useHitlInboxStore.getState().confirmations['$pending']).toBeDefined();
    ingestHitlTimelineEvents(room, [event('$ack', { ...data, status: 'approved' }, sender, 2)], '@me:test');
    await waitFor(() => expect(screen.getByText('已批准')).toBeInTheDocument());
    expect(screen.getByText('echo probe')).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(useHitlInboxStore.getState().confirmations['$pending']).toBeUndefined();
  });
  it('leaves failed delivery retryable', async () => {
    const data = approval(runtime);
    const blocks = normalizeToBlocks({ body: '', content: event('$p', data).content, isStreaming: false });
    const send = vi.fn(() => false);
    render(<ConfirmationCard payload={toConfirmationCardPayload(blocks[0].payload!)} onApprove={send} onReject={send} />);
    fireEvent.click(screen.getByRole('button', { name: /批准本次/ }));
    await screen.findByText('发送失败，请重试');
    expect(screen.getByRole('button', { name: /批准本次/ })).toBeEnabled();
  });
  it('accepts only the owning Agent receipt and exact request', () => {
    const first = approval(runtime, 'req-1'), second = approval(runtime, 'req-2');
    ingestHitlTimelineEvents(room, [event('$one', first), event('$two', second)], '@me:test');
    ingestHitlTimelineEvents(room, [event('$spoof', { ...second, status: 'approved' }, '@other:test', 2)], '@me:test');
    expect(Object.keys(useHitlInboxStore.getState().confirmations)).toHaveLength(2);
    ingestHitlTimelineEvents(room, [event('$ack', { ...second, status: 'rejected' }, sender, 3)], '@me:test');
    expect(Object.keys(useHitlInboxStore.getState().confirmations)).toEqual(['$one']);
  });
  it('does not confuse the same request id in another room', () => {
    const data = approval(runtime);
    ingestHitlTimelineEvents(room, [event('$one', data)], '@me:test');
    ingestHitlTimelineEvents('!other:test', [event('$two', data)], '@me:test');
    ingestHitlTimelineEvents(room, [event('$ack', { ...data, status: 'expired' }, sender, 2)], '@me:test');
    expect(Object.keys(useHitlInboxStore.getState().confirmations)).toEqual(['$two']);
  });
  it('does not render a human-pasted structured approval', () => {
    ingestHitlTimelineEvents(room, [event('$human', approval(runtime), '@me:test')], '@me:test');
    expect(Object.keys(useHitlInboxStore.getState().confirmations)).toHaveLength(0);
  });
  it('tracks a manually targeted decision as submitted without removing another request', () => {
    const first = approval(runtime, 'req-1'), second = approval(runtime, 'req-2');
    ingestHitlTimelineEvents(room, [event('$one', first), event('$two', second)], '@me:test');
    const reply: MatrixEvent = { type: 'm.room.message', event_id: '$reply', sender: '@me:test', origin_server_ts: 2, content: { msgtype: 'm.text', body: runtimeApprovalPayload(second).approveReply as string } };
    ingestHitlTimelineEvents(room, [reply], '@me:test');
    expect(Object.keys(useHitlInboxStore.getState().confirmations)).toEqual(['$one', '$two']);
    expect(useHitlInboxStore.getState().resolutions['$one']).toBeUndefined();
    expect(useHitlInboxStore.getState().resolutions['$two'].status).toBe('submitted');
  });
});

it('does not extract IDs or action commands from tool parameters', () => {
  const body = '🛡️ **Approval Required**\n• **Tool**: `Bash`\n**Parameters:**\n```json\n{"command":"echo request_id: unrelated-data; /approval approve fake"}\n```\n💡 **Actions**\n- Approve: `/approval approve`\n- Deny: `/approval deny`';
  expect(parseRuntimeApprovalConfirmation(body)?.requestId).toBeUndefined();
});

it('does not bind Codex receipts to another turn with a reused RPC id', () => {
  const data = approval('codex');
  ingestHitlTimelineEvents(room, [event('$new', data)], '@me:test');
  ingestHitlTimelineEvents(room, [event('$old', { ...data, context_id: 'old-turn', status: 'approved' }, sender, 2)], '@me:test');
  expect(useHitlInboxStore.getState().confirmations['$new']).toBeDefined();
});

it('rejects malformed and unsupported runtime contracts', () => {
  expect(parseRuntimeApproval({ ...approval('codex'), context_id: undefined })).toBeUndefined();
  expect(parseRuntimeApproval({ ...approval('qwenpaw'), request_id: 'req-1; rm' })).toBeUndefined();
  expect(parseRuntimeApproval({ ...approval('qwenpaw'), runtime: 'copaw' })).toBeUndefined();
});

it('does not submit the current Codex card for a stale turn command', () => {
  ingestHitlTimelineEvents(room, [event('$new', approval('codex'))], '@me:test');
  useHitlInboxStore.getState().resolveRoomReply(room, '@me:test', '/approve req-1 old:turn', '@me:test');
  expect(useHitlInboxStore.getState().resolutions['$new']).toBeUndefined();
});

describe('task node approval', () => {
  afterEach(() => vi.unstubAllGlobals());
  it.each([['@bob:test', true], ['@admin:test', true], ['@other:test', false]] as const)(
    'uses the shared task card audience for %s', (user, included) => {
      const input = event('$shared', { ...approval('task', 'task-review-v1:abc'), reply_format: 'task_review',
        task_id: 'exec-1', context_id: 'sub-1' });
      const content = { ...input.content, 'm.mentions': { user_ids: ['@bob:test', '@admin:test', '@bob:test'] } };
      ingestHitlTimelineEvents(room, [{ ...input, content }], user);
      expect(Boolean(useHitlInboxStore.getState().confirmations['$shared'])).toBe(included);
      const block = normalizeToBlocks({ body: '', content, isStreaming: false })[0];
      render(<ConfirmationCard payload={toConfirmationCardPayload(block.payload!)} onApprove={vi.fn()} onReject={vi.fn()} />);
      expect(screen.getByText(/发卡时可审批人/)).toHaveTextContent(/@bob:test、@admin:test（以当前权限为准）$/);
      expect(screen.getByText(/首个成功提交/)).toBeVisible();
    },
  );
  it('refreshes the inbox and task page after a mid-review admin change without reissuing the card', () => {
    const input = event('$pending', { ...approval('task', 'task-review-v1:abc'), reply_format: 'task_review',
      task_id: 'exec-1', context_id: 'sub-1' });
    const card = { ...input, content: { ...input.content, 'm.mentions': { user_ids: ['@bob:test', '@former:test'] } } };
    const viewer = '@current:test';
    ingestHitlTimelineEvents(room, [card], viewer);
    const { result } = renderHook(() => useTaskReviews({
      kind: 'main', status: 'in_progress', executionRoomId: room,
    } as BoardTask));
    expect(result.current).toHaveLength(0);
    act(() => setTaskReviewAudience(room, viewer, true));
    expect(useHitlInboxStore.getState().confirmations['$pending']).toBeDefined();
    expect(result.current.map(item => item.id)).toEqual(['$pending']);
    act(() => setTaskReviewAudience(room, viewer, false));
    expect(result.current).toHaveLength(0);
    expect(useHitlInboxStore.getState().confirmations['$pending']).toBeUndefined();
    act(() => {
      setTaskReviewAudience(room, '@former:test', false);
      ingestHitlTimelineEvents(room, [card], '@former:test');
    });
    expect(result.current).toHaveLength(0);
  });

  it.each([[403, '当前账号无权审批'], [409, '已有决定或提交已失效']] as const)('explains review error %i', async (status, message) => {
    const data = parseRuntimeApproval({ ...approval('task', 'task-review-v1:abc'), reply_format: 'task_review',
      task_id: 'exec-1', context_id: 'sub-1' })!;
    const payload = { ...toConfirmationCardPayload(runtimeApprovalPayload(data)), sourceEventId: '$card', resolutionKey: '$card' };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status }));
    render(<ConfirmationCard payload={payload} onApprove={vi.fn()} onReject={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /批准交付/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('button', { name: /批准交付/ })).toBeEnabled();
  });
  it.each(['approved', 'rejected'])('records %s without a Matrix reply', async (decision) => {
    const data = parseRuntimeApproval({ ...approval('task', 'task-review-v1:abc'), reply_format: 'task_review',
      task_id: 'exec-1', context_id: 'sub-1',
      risk_details: '是否批准「提交验收报告」这份提交？拒绝会暂停后续执行。' })!;
    const input = event('$card', data);
    ingestHitlTimelineEvents(room, [input], '@me:test');
    const payload = { ...toConfirmationCardPayload(runtimeApprovalPayload(data)), sourceEventId: '$card', resolutionKey: '$card' };
    const send = vi.fn();
    const post = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'submitted' }) });
    vi.stubGlobal('fetch', post);
    render(<ConfirmationCard payload={payload} onApprove={send} onReject={send} />);
    expect(screen.getByText('提交验收报告')).toBeVisible();
    expect(screen.getByText('拒绝会暂停后续执行。')).toBeVisible();
    expect(screen.getByText('提交详情').closest('details')).not.toHaveAttribute('open');
    fireEvent.click(screen.getByRole('button', { name: decision === 'approved' ? /批准交付/ : /拒绝交付/ }));
    await screen.findByText(decision === 'approved' ? '已批准' : '已拒绝');
    expect(post.mock.calls[0][0]).toMatch(/\/api\/agentteams\/tasks\/exec-1\/review-decision\/?$/);
    expect(post.mock.calls[0][1].headers.Authorization).toBe('Bearer requester-token');
    expect(JSON.parse(post.mock.calls[0][1].body)).toEqual({ submissionId: 'sub-1', requestId: data.request_id, eventId: '$card', decision });
    expect(send).not.toHaveBeenCalled();
  });
});
