import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { agentteamsApi, type TeamResponse } from '@/lib/agentteams-api';
import * as metaApi from '@/lib/meta-api';
import { useGlobalMatrixSync } from './use-global-matrix-sync';
import { matrixApi, type MatrixEvent, type MatrixJoinedRoom, type MatrixRoomStateEvent, type MatrixSyncResponse } from '@/lib/matrix-api';
import { useMatrixStore } from '@/lib/matrix-store';
import { useReceiptStore, useRoomMetaStore, useTypingStore } from './use-matrix';
import { useTaskStore } from '@/lib/task-store';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { bufferSyncEvents, consumeBufferedEvents, matrixMessageKey, resetSyncBufferForTests } from '@/lib/matrix-sync-buffer';
import type { ReactNode } from 'react';

vi.mock('@/lib/matrix-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/matrix-api')>('@/lib/matrix-api');
  return {
    ...actual,
    matrixApi: {
      ...actual.matrixApi,
      sync: vi.fn(),
      getJoinedRooms: vi.fn(),
      getRoomMessages: vi.fn(),
      getRoomState: vi.fn(),
    },
  };
});

function wrapWithQueryClient(queryClient: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

/** Fresh QueryClient with retries disabled so poll errors surface immediately. */
function getQueryClientMock(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

/** Seed the React Query cache for a room's message pages. */
function setRoomCache(queryClient: QueryClient, roomId: string, chunk: MatrixEvent[]): void {
  queryClient.setQueryData(matrixMessageKey(roomId), {
    pages: [{ chunk }],
    pageParams: [undefined],
  });
}

/** Reset all relevant stores + timers so each test starts clean. */
function resetStores() {
  useMatrixStore.setState({
    homeserver: 'https://matrix.test',
    accessToken: 'tok',
    userId: '@user:test',
    deviceId: 'dev',
    isLoggedIn: true,
    isLoggingIn: false,
    loginError: null,
    syncToken: null,
    isSyncing: false,
    syncGeneration: 0,
  });
  useRoomMetaStore.setState({ meta: {}, activeRoomId: null });
  useReceiptStore.setState({ receipts: {} });
  useTypingStore.setState({ typingUsers: {}, expiryMap: {} });
  useTaskStore.setState({ tasks: {} });
  useHitlInboxStore.setState({ confirmations: {}, pendingChatRoomId: null, pendingProjectKey: null });
}

const msgEvent = (eventId: string, ts: number, extra: Record<string, unknown> = {}): MatrixEvent => ({
  event_id: eventId,
  sender: '@agent:test',
  type: 'm.room.message',
  origin_server_ts: ts,
  content: { msgtype: 'm.text', body: `msg ${eventId}`, ...extra },
});

const syncWith = (rooms: Record<string, MatrixJoinedRoom>): MatrixSyncResponse => ({
  next_batch: 'batch-1',
  rooms: { join: rooms },
});

/** Base joined-room shape; tests may override timeline/state/ephemeral. */
const joinedRoom = (overrides: Partial<MatrixJoinedRoom> = {}): MatrixJoinedRoom => ({
  timeline: { events: [], limited: false, prev_batch: 'p' },
  state: { events: [] },
  summary: { joined_member_count: 0, invited_member_count: 0 },
  ...overrides,
});

describe('useGlobalMatrixSync', () => {
  it('ignores cosmetic metadata but rechecks members, permissions and live approvals', async () => {
    const rid = '!audience:test';
    const state = (name: string, members: string[] = []) => syncWith({ [rid]: joinedRoom({ state: { events: [{
      ...msgEvent('$meta-' + name, 2), type: 'room.meta', state_key: '', content: {
        roomKind: 'task_room', taskId: 'main-1', teamName: 'alpha', roomName: name,
        teamAdmin: { userId: '@user:test' }, humanMembers: members.map(userId => ({ userId })),
      },
    }] } }) });
    const read = vi.spyOn(metaApi, 'getTaskMeta').mockResolvedValue({
      raw: JSON.stringify({ task_id: 'main-1', team_id: 'alpha', room_id: rid, status: 'in_progress',
        task_origin: { authorization: 'team_coordinator', requester: '@bob:test' } }), etag: '',
    });
    const team = vi.spyOn(agentteamsApi, 'getTeam').mockResolvedValue({
      name: 'alpha', admin: { name: 'user', matrixUserId: '@user:test' },
    } as TeamResponse);
    let finish!: (_page: { chunk: MatrixEvent[]; start: string; end: string }) => void;
    const pages = vi.mocked(matrixApi.getRoomMessages).mockReset()
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockResolvedValue({ chunk: [], start: 's', end: '' });
    const sync = vi.mocked(matrixApi.sync).mockResolvedValueOnce(state('original')).mockResolvedValue(syncWith({}));
    const { unmount } = renderHook(() => useGlobalMatrixSync(), { wrapper: wrapWithQueryClient(getQueryClientMock()) });
    const tick = async (next: MatrixSyncResponse) => {
      sync.mockResolvedValueOnce(next);
      await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
    };
    try {
      await act(async () => { await vi.advanceTimersByTimeAsync(600); });
      expect(pages).toHaveBeenCalledTimes(1);
      await tick(state('renamed'));
      expect(pages).toHaveBeenCalledTimes(1);
      await act(async () => { finish({ chunk: [msgEvent('$ordinary', 1)], start: 's', end: 'older' }); });
      expect(pages).toHaveBeenCalledTimes(2);
      expect(pages.mock.calls[1][3]).toMatchObject({ from: 'older' });
      await tick(state('renamed again'));
      expect(pages).toHaveBeenCalledTimes(2);
      await tick(state('renamed', ['@bob:test']));
      expect(pages).toHaveBeenCalledTimes(3);
      await tick(syncWith({ [rid]: joinedRoom({ state: { events: [{
        ...msgEvent('$power', 3), type: 'm.room.power_levels', state_key: '', content: { invite: 100 },
      }] } }) }));
      expect(read).toHaveBeenCalledTimes(3);
      const pending = msgEvent('$live', 4, {
        'org.agentteams.approval': { version: 1, runtime: 'task', request_id: 'task-review-v1:live',
          task_id: 'exec-1', context_id: 'sub-1', status: 'pending', reply_format: 'task_review', tool_name: 'Review' },
      });
      await tick(syncWith({ [rid]: joinedRoom({ timeline: { events: [pending], limited: false, prev_batch: 'p' } }) }));
      expect(useHitlInboxStore.getState().confirmations['$live']).toBeDefined();
    } finally {
      unmount();
      read.mockRestore();
      team.mockRestore();
      pages.mockReset();
    }
  });

  it('recovers an existing card for a replacement admin and removes it on the next rotation', async () => {
    const rid = '!rotation:test';
    const pending = msgEvent('$shared', 1, {
      'm.mentions': { user_ids: ['@former:test', '@bob:test'] },
      'org.agentteams.approval': { version: 1, runtime: 'task', request_id: 'task-review-v1:abc',
        task_id: 'exec-1', context_id: 'sub-1', status: 'pending', reply_format: 'task_review', tool_name: 'Review' },
    });
    const state = (admin: string) => syncWith({ [rid]: joinedRoom({ state: { events: [{
      ...msgEvent('$meta', 2), type: 'room.meta', state_key: '', content: {
        roomKind: 'task_room', taskId: 'main-1', teamName: 'alpha', teamAdmin: { userId: admin },
      },
    }] } }) });
    const read = vi.spyOn(metaApi, 'getTaskMeta').mockResolvedValue({
      raw: JSON.stringify({ task_id: 'main-1', team_id: 'alpha', room_id: rid, status: 'in_progress',
        task_origin: { authorization: 'team_coordinator', requester: '@bob:test' } }), etag: '',
    });
    const team = vi.spyOn(agentteamsApi, 'getTeam').mockResolvedValue({
      name: 'alpha', admin: { name: 'user', matrixUserId: '@user:test' },
    } as TeamResponse);
    let finish: (_page: { chunk: MatrixEvent[]; start: string; end: string }) => void;
    vi.mocked(matrixApi.getRoomMessages)
      .mockResolvedValueOnce({ chunk: [msgEvent('$later', 3)], start: 's', end: 'older' })
      .mockResolvedValueOnce({ chunk: [pending], start: 'older', end: 'oldest' })
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    vi.mocked(matrixApi.sync).mockResolvedValueOnce(state('@former:test')).mockResolvedValue(syncWith({}));
    const { unmount } = renderHook(() => useGlobalMatrixSync(), { wrapper: wrapWithQueryClient(getQueryClientMock()) });
    try {
      await act(async () => { await vi.advanceTimersByTimeAsync(600); });
      expect(read).toHaveBeenCalledWith('main-1', 'alpha');
      expect(useHitlInboxStore.getState().confirmations['$shared']).toBeDefined();
      team.mockResolvedValue({ name: 'alpha', admin: { name: 'third', matrixUserId: '@third:test' } } as TeamResponse);
      vi.mocked(matrixApi.sync).mockResolvedValueOnce(state('@user:test'));
      await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
      await act(async () => {
        finish({ chunk: [{ ...pending, event_id: '$late' }], start: 'oldest', end: '' });
      });
      expect(useHitlInboxStore.getState().confirmations['$late']).toBeUndefined();
      expect(useHitlInboxStore.getState().confirmations['$shared']).toBeUndefined();
    } finally {
      unmount();
      read.mockRestore();
      team.mockRestore();
    }
  });

  it('refreshes task members on other users joining or leaving and lazy-loaded count changes', async () => {
    const client = getQueryClientMock();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const member = { ...msgEvent('$join', 100), type: 'm.room.member', state_key: '@pro:test', content: { membership: 'join' } };
    useRoomMetaStore.getState().setRoomMeta('!count:test', { memberCount: 2 });
    vi.mocked(matrixApi.sync).mockResolvedValueOnce(syncWith({
      '!task:test': joinedRoom({ timeline: { events: [member], limited: false, prev_batch: 'p' } }),
      '!left:test': joinedRoom({ state: { events: [{ ...member, content: { membership: 'leave' } }] } }),
      '!count:test': joinedRoom({ summary: { 'm.joined_member_count': 4 } }),
      '!idle:test': joinedRoom(),
    }));
    const { unmount } = renderHook(() => useGlobalMatrixSync(), { wrapper: wrapWithQueryClient(client) });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    for (const room of ['!task:test', '!left:test', '!count:test']) {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['matrix-members', room] });
    }
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: ['matrix-members', '!idle:test'] });
    unmount();
  });

  it('applies a marker from another device even without a repeated timeline event', async () => {
    const rid = '!remote:test';
    const client = getQueryClientMock();
    const mention = msgEvent('$ping', 100, { 'm.mentions': { user_ids: ['@user:test'] } });
    useRoomMetaStore.getState().setRoomMeta(rid, { lastMentionTs: 100, unreadHighlightCount: 1 });
    client.setQueryData(['matrix-event', 'https://matrix.test', '@user:test', rid, '$ping'], mention);
    const marker = { ...msgEvent('$marker', 200), type: 'm.fully_read', content: { event_id: '$ping' } };
    vi.mocked(matrixApi.sync).mockResolvedValueOnce(syncWith({ [rid]: joinedRoom({
      account_data: { events: [marker] },
      unread_notifications: { notification_count: 2, highlight_count: 1 },
    }) }));
    const { unmount } = renderHook(() => useGlobalMatrixSync(), { wrapper: wrapWithQueryClient(client) });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(useRoomMetaStore.getState().meta[rid]).toMatchObject({ unreadHighlightCount: 0, unreadCount: 2 });
    unmount();
  });

  it('hydrates exact receipts without rendering them or reordering the room', async () => {
    const rid = '!receipt:test';
    const queryClient = getQueryClientMock();
    setRoomCache(queryClient, rid, [msgEvent('$message', 100)]);
    useRoomMetaStore.getState().setRoomMeta(rid, { lastMessageTs: 100 });
    const receipt: MatrixEvent = {
      event_id: '$ack', sender: '@agent:test', type: 'com.agentteams.session_receipt', origin_server_ts: 9999,
      content: { version: 1, status: 'read', 'm.relates_to': { rel_type: 'com.agentteams.session_receipt', event_id: '$message' } },
    };
    vi.mocked(matrixApi.sync).mockResolvedValueOnce(syncWith({ [rid]: joinedRoom({ timeline: { events: [receipt], limited: false, prev_batch: 'p' } }) }));
    const { unmount } = renderHook(() => useGlobalMatrixSync(), { wrapper: wrapWithQueryClient(queryClient) });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(useRoomMetaStore.getState().meta[rid].lastMessageTs).toBe(100);
    expect(queryClient.getQueryData(['message-read-status', 'https://matrix.test', '@user:test', rid, '$message'])).toEqual([receipt]);
    expect(queryClient.getQueryData<{ pages: Array<{ chunk: MatrixEvent[] }> }>(matrixMessageKey(rid))?.pages[0].chunk.map((event) => event.event_id)).toEqual(['$message']);
    unmount();
  });
  it('keeps live supplement receipts available without moving the room in the sidebar', async () => {
    const rid = '!supplement:test';
    const queryClient = getQueryClientMock();
    const supplement: MatrixEvent = {
      ...msgEvent('$supplement', 100),
      type: 'com.agentteams.group_control', sender: '@user:test',
      content: { version: 1, action: 'steer', targets: [{ agent_id: '@agent:test', run_id: 'current' }] },
    };
    const receipt: MatrixEvent = {
      event_id: '$ack', sender: '@agent:test', type: 'com.agentteams.group_control_ack', origin_server_ts: 9999,
      content: { version: 1, status: 'accepted', request_event_id: '$supplement', run_id: 'current' },
    };
    setRoomCache(queryClient, rid, [supplement]);
    useRoomMetaStore.getState().setRoomMeta(rid, { lastMessageTs: 100 });
    vi.mocked(matrixApi.sync).mockResolvedValueOnce(syncWith({ [rid]: joinedRoom({ timeline: { events: [receipt], limited: false, prev_batch: 'p' } }) }));
    const { unmount } = renderHook(() => useGlobalMatrixSync(), { wrapper: wrapWithQueryClient(queryClient) });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(queryClient.getQueryData(matrixMessageKey(rid))).toMatchObject({ pages: [{ chunk: [receipt, supplement] }] });
    expect(useRoomMetaStore.getState().meta[rid].lastMessageTs).toBe(100);
    unmount();
  });
  it('refreshes resource projections on a new join, without refreshing on every message', async () => {
    vi.useFakeTimers();
    resetStores();
    (matrixApi.sync as ReturnType<typeof vi.fn>).mockResolvedValue(syncWith({ '!new:test': joinedRoom({}) }));
    const queryClient = getQueryClientMock();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const { unmount } = renderHook(() => useGlobalMatrixSync(), { wrapper: wrapWithQueryClient(queryClient) });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['agentteams-teams'] });
    const count = invalidate.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
    expect(invalidate.mock.calls.length).toBe(count);
    unmount();
  });
  beforeEach(() => {
    vi.useFakeTimers();
    resetStores();
    resetSyncBufferForTests();
    (matrixApi.sync as ReturnType<typeof vi.fn>).mockReset();
    (matrixApi.getJoinedRooms as ReturnType<typeof vi.fn>).mockResolvedValue({ joined_rooms: [] });
    (matrixApi.getRoomState as ReturnType<typeof vi.fn>).mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('writes room meta (lastMessageTs + unread counts) for every joined room', async () => {
    (matrixApi.sync as ReturnType<typeof vi.fn>).mockResolvedValue(
      syncWith({
        '!r1:test': joinedRoom({
          timeline: { events: [msgEvent('$e1', 1000)], limited: false, prev_batch: 'p' },
          unread_notifications: { highlight_count: 0, notification_count: 2 },
        }),
        '!r2:test': joinedRoom({
          timeline: { events: [msgEvent('$e2', 2000)], limited: false, prev_batch: 'p' },
        }),
      }),
    );

    const queryClient = getQueryClientMock();
    const { unmount } = renderHook(() => useGlobalMatrixSync(), {
      wrapper: wrapWithQueryClient(queryClient),
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });

    const meta = useRoomMetaStore.getState().meta;
    expect(meta['!r1:test'].lastMessageTs).toBe(1000);
    expect(meta['!r1:test'].lastMessagePreview).toBe('msg $e1');
    expect(meta['!r1:test'].unreadCount).toBe(2);
    expect(meta['!r2:test'].lastMessageTs).toBe(2000);
    expect(meta['!r2:test'].lastMessagePreview).toBe('msg $e2');

    unmount();
  });

  it('does not replace the sidebar preview or ordering with a background assistant wake', async () => {
    const wake = msgEvent('$wake', 2000, { msgtype: 'm.notice',
      'org.agentteams.coordination': { channel_meta: { sender_id: '@agent:test',
        agent_matrix_user_id: '@agent:test', teamharness_coordination: { kind: 'assistant_digest' } } },
    });
    (matrixApi.sync as ReturnType<typeof vi.fn>).mockResolvedValue(syncWith({
      '!r1:test': joinedRoom({ timeline: { events: [msgEvent('$answer', 1000), wake], limited: false, prev_batch: 'p' },
        unread_notifications: { highlight_count: 0, notification_count: 0 } }),
    }));
    const { unmount } = renderHook(() => useGlobalMatrixSync(), {
      wrapper: wrapWithQueryClient(getQueryClientMock()),
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(useRoomMetaStore.getState().meta['!r1:test']).toMatchObject({
      lastMessageTs: 1000, lastMessagePreview: 'msg $answer', unreadCount: 0,
    });
    unmount();
  });

  it('parses m.receipt ephemeral events into the receipt store for any room', async () => {
    (matrixApi.sync as ReturnType<typeof vi.fn>).mockResolvedValue(
      syncWith({
        '!r1:test': joinedRoom({
          ephemeral: {
            events: [
              {
                type: 'm.receipt',
                content: {
                  '$evt:test': { 'm.read': { '@alice:test': { ts: 555 } } },
                },
              } as unknown as MatrixEvent,
            ],
          },
        }),
      }),
    );

    const queryClient = getQueryClientMock();
    const { unmount } = renderHook(() => useGlobalMatrixSync(), {
      wrapper: wrapWithQueryClient(queryClient),
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });

    const receipts = useReceiptStore.getState().receipts['!r1:test'];
    expect(receipts['@alice:test']).toEqual({ eventId: '$evt:test', ts: 555 });

    unmount();
  });

  it('parses m.typing ephemeral events into the typing store for any room', async () => {
    (matrixApi.sync as ReturnType<typeof vi.fn>).mockResolvedValue(
      syncWith({
        '!r1:test': joinedRoom({
          ephemeral: {
            events: [
              { type: 'm.typing', content: { user_ids: ['@bob:test'] } } as unknown as MatrixEvent,
            ],
          },
        }),
      }),
    );

    const queryClient = getQueryClientMock();
    const { unmount } = renderHook(() => useGlobalMatrixSync(), {
      wrapper: wrapWithQueryClient(queryClient),
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });

    const users = useTypingStore.getState().typingUsers['!r1:test'];
    expect(users).toEqual([{ userId: '@bob:test', displayName: 'bob', startedAt: expect.any(Number) }]);

    unmount();
  });

  it('deduplicates workflow events into the task store (same event ingested once)', async () => {
    (matrixApi.sync as ReturnType<typeof vi.fn>).mockResolvedValue(
      syncWith({
        '!r1:test': joinedRoom({
          timeline: {
            events: [
              msgEvent('$wf1', 1000, { 'agentteams.workflow': { runId: 'run-1', title: 'T', status: 'running' } }),
            ],
            limited: false,
            prev_batch: 'p',
          },
        }),
      }),
    );

    const queryClient = getQueryClientMock();
    const { unmount } = renderHook(() => useGlobalMatrixSync(), {
      wrapper: wrapWithQueryClient(queryClient),
    });

    // First poll ingests the workflow event.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(useTaskStore.getState().tasks['run-1']).toBeDefined();
    expect(Object.keys(useTaskStore.getState().tasks)).toHaveLength(1);

    // A second poll returning the same event must not create a duplicate task.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });
    expect(Object.keys(useTaskStore.getState().tasks)).toHaveLength(1);

    unmount();
  });

  it('isolates room history by login and replays at most 2000 distinct recent events', () => {
    const room = '!shared:test';
    const now = Date.now();
    const events = Array.from({ length: 2001 }, (_, i) => msgEvent('$' + i, now - 3000 + i));
    const key = matrixMessageKey(room);
    bufferSyncEvents(room, events);
    bufferSyncEvents(room, [events[2000]]);
    useMatrixStore.setState({ userId: '@other:test' });
    expect(matrixMessageKey(room)).not.toEqual(key);
    expect(consumeBufferedEvents(room)).toEqual([]);
    useMatrixStore.setState({ userId: '@user:test' });
    expect(consumeBufferedEvents('!other:test')).toEqual([]);
    expect(consumeBufferedEvents(room)).toEqual(events.slice(1));
    bufferSyncEvents(room, events.slice(-1));
    useMatrixStore.getState().logout();
    expect(consumeBufferedEvents(room)).toEqual([]);
  });

  it('merges timeline events into every cached room (buffers uncached rooms)', async () => {
    useRoomMetaStore.getState().setActiveRoomId('!r1:test');
    // Buffer replay TTL-filters events older than 10min — use now-relative
    // timestamps so the buffered event survives.
    const now = Date.now();
    (matrixApi.sync as ReturnType<typeof vi.fn>).mockResolvedValue(
      syncWith({
        '!r1:test': joinedRoom({
          timeline: { events: [msgEvent('$new1', now - 3000)], limited: false, prev_batch: 'p' },
        }),
        '!r2:test': joinedRoom({
          timeline: { events: [msgEvent('$new2', now - 2000)], limited: false, prev_batch: 'p' },
        }),
        // No cache seeded for !r3:test — its event must land in the buffer,
        // not be dropped.
        '!r3:test': joinedRoom({
          timeline: { events: [msgEvent('$new3', now - 1000)], limited: false, prev_batch: 'p' },
        }),
      }),
    );

    const queryClient = getQueryClientMock();
    setRoomCache(queryClient, '!r1:test', []);
    setRoomCache(queryClient, '!r2:test', []);

    const { unmount } = renderHook(() => useGlobalMatrixSync(), {
      wrapper: wrapWithQueryClient(queryClient),
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });

    const r1 = queryClient.getQueryData(matrixMessageKey('!r1:test')) as {
      pages: Array<{ chunk: MatrixEvent[] }>;
    };
    const r2 = queryClient.getQueryData(matrixMessageKey('!r2:test')) as {
      pages: Array<{ chunk: MatrixEvent[] }>;
    };
    expect(r1.pages[0].chunk.map((e) => e.event_id)).toContain('$new1');
    // Element-style realtime: a non-active room WITH a cache merges too —
    // no 10s polling needed to see new messages in background rooms.
    expect(r2.pages[0].chunk.map((e) => e.event_id)).toContain('$new2');
    // Uncached room: event buffered for replay on open, drained once.
    expect(consumeBufferedEvents('!r3:test').map((e) => e.event_id)).toContain('$new3');
    expect(consumeBufferedEvents('!r3:test')).toEqual([]);

    unmount();
  });

  it('stops polling after logout (sync generation invalidated)', async () => {
    (matrixApi.sync as ReturnType<typeof vi.fn>).mockResolvedValue(
      syncWith({
        '!r1:test': joinedRoom(),
      }),
    );

    const queryClient = getQueryClientMock();
    const { unmount } = renderHook(() => useGlobalMatrixSync(), {
      wrapper: wrapWithQueryClient(queryClient),
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    const callsAfterFirst = (matrixApi.sync as ReturnType<typeof vi.fn>).mock.calls.length;
    expect(callsAfterFirst).toBeGreaterThanOrEqual(1);

    // Logout bumps the generation; the next tick must not fire another sync.
    useMatrixStore.getState().logout();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect((matrixApi.sync as ReturnType<typeof vi.fn>).mock.calls.length).toBe(callsAfterFirst);

    unmount();
  });

  it('waits 50 ms after success and backs off after a failed sync', async () => {
    const sync = vi.mocked(matrixApi.sync);
    sync.mockResolvedValueOnce(syncWith({}))
      .mockRejectedValueOnce(new Error('disconnected'))
      .mockResolvedValueOnce(syncWith({}));
    const { unmount } = renderHook(() => useGlobalMatrixSync(), {
      wrapper: wrapWithQueryClient(getQueryClientMock()),
    });

    await act(async () => { await vi.advanceTimersByTimeAsync(549); });
    expect(sync).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(sync).toHaveBeenCalledTimes(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(1999); });
    expect(sync).toHaveBeenCalledTimes(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(sync).toHaveBeenCalledTimes(3);

    unmount();
  });

  it('keeps using the same sync token across polls (no reset on room switch)', async () => {
    (matrixApi.sync as ReturnType<typeof vi.fn>).mockResolvedValue(
      syncWith({
        '!r1:test': joinedRoom(),
      }),
    );

    const queryClient = getQueryClientMock();
    const { unmount } = renderHook(() => useGlobalMatrixSync(), {
      wrapper: wrapWithQueryClient(queryClient),
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    // Switch room: the loop must NOT restart; the same sync fn receives `since` = batch-1.
    act(() => {
      useRoomMetaStore.getState().setActiveRoomId('!r2:test');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });

    const calls = (matrixApi.sync as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls.length).toBeGreaterThanOrEqual(2);
    const [, , since] = calls[calls.length - 1] as [string, string, string | undefined];
    expect(since).toBe('batch-1');

    unmount();
  });

  it('ingests Tool Guard confirmation events into the HITL inbox', async () => {
    const body = `⏳ Waiting for approval / 等待审批

Tool / 工具: execute_shell_command
Triggered by / 触发来源: Tool Guard / 工具护栏
Parameters / 参数:
{ "command": "ls" }

💡 Triggered by tool guardrails
Type /approve to approve, or send any message to deny.`;

    (matrixApi.sync as ReturnType<typeof vi.fn>).mockResolvedValue(
      syncWith({
        '!gone:test': joinedRoom({
          timeline: {
            events: [
              msgEvent('$oldApproval', 1000, { body }),
              { ...msgEvent('$deleted', 2000), type: 'm.room.name', state_key: '',
                content: { name: 'Leader DM: worker [deleted]' } },
            ],
            limited: false,
            prev_batch: 'p',
          },
        }),
        '!r1:test': joinedRoom({
          timeline: {
            events: [msgEvent('$hitl1', 1000, { body })],
            limited: false,
            prev_batch: 'p',
          },
        }),
      }),
    );

    const queryClient = getQueryClientMock();
    const { unmount } = renderHook(() => useGlobalMatrixSync(), {
      wrapper: wrapWithQueryClient(queryClient),
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });

    const items: import('@/lib/hitl-inbox').HitlConfirmation[] = Object.values(useHitlInboxStore.getState().confirmations);
    expect(items).toHaveLength(1);
    expect(items[0].toolName).toBe('execute_shell_command');
    expect(items[0].roomId).toBe('!r1:test');

    unmount();
  });

  it('keeps polling in a remounted effect while the previous long-poll is in flight (FUNC-01)', async () => {
    // First poll hangs like a 25s long-poll; the old effect stays "busy".
    let resolveFirst!: (_v: MatrixSyncResponse) => void;
    const firstLongPoll = new Promise<MatrixSyncResponse>((resolve) => {
      resolveFirst = resolve;
    });
    const syncMock = matrixApi.sync as ReturnType<typeof vi.fn>;
    syncMock.mockImplementationOnce(() => firstLongPoll);
    syncMock.mockResolvedValue(
      syncWith({ '!r1:test': joinedRoom() }),
    );

    const queryClient = getQueryClientMock();
    const first = renderHook(() => useGlobalMatrixSync(), {
      wrapper: wrapWithQueryClient(queryClient),
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(syncMock.mock.calls.length).toBe(1); // first poll stuck in flight

    // Remount: StrictMode/error-boundary style re-creation. The previous
    // request is still pending, but the new effect must start its own loop
    // instead of waiting forever on a component-level busy flag.
    first.unmount();
    const queryClient2 = getQueryClientMock();
    const second = renderHook(() => useGlobalMatrixSync(), {
      wrapper: wrapWithQueryClient(queryClient2),
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(syncMock.mock.calls.length).toBeGreaterThanOrEqual(2);

    // Drain the orphaned first-generation request, then confirm the new
    // loop keeps polling (the chain did not die with the old effect).
    await act(async () => {
      resolveFirst(syncWith({ '!r1:test': joinedRoom() }));
      await vi.advanceTimersByTimeAsync(2000);
    });
    const callsAfterDrain = syncMock.mock.calls.length;
    expect(callsAfterDrain).toBeGreaterThanOrEqual(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(syncMock.mock.calls.length).toBeGreaterThan(callsAfterDrain);

    second.unmount();
  });

  it('ingests HITL confirmations from historical message load (loadHistorical)', async () => {
    const body = `⏳ Waiting for approval / 等待审批
Tool / 工具: execute_shell_command
Triggered by / 触发来源: Tool Guard / 工具护栏
Parameters / 参数:
{ "command": "ls" }

💡 Triggered by tool guardrails
Type /approve to approve, or send any message to deny.`;

    // loadHistorical calls getJoinedRooms then getRoomMessages per room.
    (matrixApi.getJoinedRooms as ReturnType<typeof vi.fn>).mockResolvedValue({
      joined_rooms: ['!hist:test'],
    });
    (matrixApi.getRoomMessages as ReturnType<typeof vi.fn>).mockResolvedValue({
      chunk: [msgEvent('$hist-hitl', 5000, { body })],
      start: 's',
      end: 'e',
    });
    // sync mock must still resolve so the component mounts without error.
    (matrixApi.sync as ReturnType<typeof vi.fn>).mockResolvedValue(
      syncWith({
        '!hist:test': joinedRoom(),
      }),
    );

    const queryClient = getQueryClientMock();
    const { unmount } = renderHook(() => useGlobalMatrixSync(), {
      wrapper: wrapWithQueryClient(queryClient),
    });

    // loadHistorical runs immediately on mount and returns a promise.
    await act(async () => {
      // allow the fire-and-forget loadHistorical to settle
      await vi.waitUntil(() => Object.values(useHitlInboxStore.getState().confirmations).length > 0, { timeout: 1000 });
    });
    const items: import('@/lib/hitl-inbox').HitlConfirmation[] = Object.values(useHitlInboxStore.getState().confirmations);
    expect(items).toHaveLength(1);
    expect(items[0].toolName).toBe('execute_shell_command');
    expect(items[0].roomId).toBe('!hist:test');

    unmount();
  });
});

describe('useGlobalMatrixSync — room name / member count backfill', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetStores();
    resetSyncBufferForTests();
    (matrixApi.sync as ReturnType<typeof vi.fn>).mockReset();
    (matrixApi.getJoinedRooms as ReturnType<typeof vi.fn>).mockReset();
    (matrixApi.getRoomMessages as ReturnType<typeof vi.fn>).mockResolvedValue({ chunk: [], start: 's', end: 'e' });
    (matrixApi.getRoomState as ReturnType<typeof vi.fn>).mockReset().mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Render + let the mount-time sweep and the first poll settle. */
  async function mountAndSettle() {
    const queryClient = getQueryClientMock();
    const hook = renderHook(() => useGlobalMatrixSync(), {
      wrapper: wrapWithQueryClient(queryClient),
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    return hook;
  }

  it('probes every joined room, with no 80-room cap', async () => {
    const ids = Array.from({ length: 85 }, (_, i) => `!r${i}:test`);
    (matrixApi.getJoinedRooms as ReturnType<typeof vi.fn>).mockResolvedValue({ joined_rooms: ids });
    (matrixApi.sync as ReturnType<typeof vi.fn>).mockResolvedValue(syncWith({}));

    const { unmount } = await mountAndSettle();

    const probed = (matrixApi.getRoomState as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[2]);
    expect(probed).toHaveLength(85);
    for (const id of ids) expect(probed).toContain(id);

    unmount();
  });

  it('skips rooms that already carry roomName + memberCount', async () => {
    useRoomMetaStore.getState().setRoomMeta('!known:test', { roomName: 'Known room', memberCount: 4 });
    (matrixApi.getJoinedRooms as ReturnType<typeof vi.fn>).mockResolvedValue({
      joined_rooms: ['!known:test', '!missing:test'],
    });
    (matrixApi.sync as ReturnType<typeof vi.fn>).mockResolvedValue(syncWith({}));

    const { unmount } = await mountAndSettle();

    const probed = (matrixApi.getRoomState as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[2]);
    expect(probed).toEqual(['!missing:test']);

    unmount();
  });

  it('stores m.room.name and the joined member count from the probe', async () => {
    const state: MatrixRoomStateEvent[] = [
      { type: 'm.room.name', state_key: '', content: { name: '  Manager: default  ' } },
      { type: 'm.room.member', state_key: '@a:test', content: { membership: 'join' } },
      { type: 'm.room.member', state_key: '@b:test', content: { membership: 'join' } },
      { type: 'm.room.member', state_key: '@c:test', content: { membership: 'leave' } },
      { type: 'm.topic', state_key: '', content: { topic: 'x' } },
    ];
    (matrixApi.getRoomState as ReturnType<typeof vi.fn>).mockResolvedValue(state);
    (matrixApi.getJoinedRooms as ReturnType<typeof vi.fn>).mockResolvedValue({ joined_rooms: ['!sv0d:test'] });
    (matrixApi.sync as ReturnType<typeof vi.fn>).mockResolvedValue(syncWith({}));

    const { unmount } = await mountAndSettle();

    const meta = useRoomMetaStore.getState().meta['!sv0d:test'];
    expect(meta.roomName).toBe('Manager: default');
    expect(meta.memberCount).toBe(2);

    unmount();
  });

  it('backfills a room that only appears in /sync (joined mid-session) and never re-probes it', async () => {
    // Sweep sees nothing — the room was created/joined afterwards.
    (matrixApi.getJoinedRooms as ReturnType<typeof vi.fn>).mockResolvedValue({ joined_rooms: [] });
    (matrixApi.sync as ReturnType<typeof vi.fn>).mockResolvedValue(
      syncWith({ '!late:test': joinedRoom() }),
    );

    const { unmount } = await mountAndSettle();

    const probed = (matrixApi.getRoomState as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[2]);
    expect(probed.filter((r) => r === '!late:test')).toHaveLength(1);

    unmount();
  });

  it('probes rooms that /sync leaves without a state name (quiet rooms)', async () => {
    // The initial sync carries only the message timeline; no m.room.name and
    // no member summary — the probe must fill both.
    (matrixApi.getJoinedRooms as ReturnType<typeof vi.fn>).mockResolvedValue({ joined_rooms: ['!quiet:test'] });
    (matrixApi.sync as ReturnType<typeof vi.fn>).mockResolvedValue(
      syncWith({ '!quiet:test': joinedRoom({ timeline: { events: [msgEvent('$q1', 1000)], limited: false, prev_batch: 'p' } }) }),
    );

    const { unmount } = await mountAndSettle();

    const probed = (matrixApi.getRoomState as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[2]);
    expect(probed).toContain('!quiet:test');
    // lastMessageTs from the timeline still lands even though the probe fills the rest.
    expect(useRoomMetaStore.getState().meta['!quiet:test'].lastMessageTs).toBe(1000);

    unmount();
  });
});
