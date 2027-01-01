// React Query hooks for Matrix Client-Server API
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useQuery, useMutation, useQueryClient, useInfiniteQuery } from '@tanstack/react-query';
import { matrixApi, MatrixEvent, type MatrixImage } from '@/lib/matrix-api';
import { useMatrixStore } from '@/lib/matrix-store';
import { isWorkflowPayload, type WorkflowPayload } from '@/lib/a2ui/workflow';
import type { FileRef } from '@/lib/file-refs';
import { parseAgentRunBlocks, type ParsedA2uiBlock } from '@/lib/a2ui/parser';
import type { WorkerRuntime } from '@/lib/agentteams-api';
import type { ChatTurnState } from '@/lib/chat-ir/types';
import { create } from 'zustand';
import { consumeBufferedEvents, matrixMessageKey } from '@/lib/matrix-sync-buffer';
import { useRuntimeMap, useHumanMatrixIds } from '@/components/dashboard/sections/chat/runtime-map-context';
import { READ_AUDIENCE_KEY, groupReadReceiptTarget } from '@/lib/message-read-status';
import { assistantControlRunIds, isAssistantControlEvent, isAssistantProgressEvent } from '@/lib/assistant-control';
import { EXECUTION_KEY } from '@/lib/direct-execution';
import { isGroupSteerEvent } from '@/lib/group-execution';
import { historyPage } from './history-page';

// Helper to get Matrix connection params
function useMatrixParams() {
  const { homeserver, accessToken, isLoggedIn, userId } = useMatrixStore();
  return { homeserver, accessToken, isLoggedIn, userId };
}

// ============ Typing Users Store ============

interface TypingUser {
  userId: string;
  displayName: string;
  startedAt?: number;
}

interface TypingStore {
  typingUsers: Record<string, TypingUser[]>;
  setTypingUsers: (_roomId: string, _users: TypingUser[]) => void;
  clearExpired: () => void;
  expiryMap: Record<string, number>;
}

export const useTypingStore = create<TypingStore>()((set, get) => ({
  typingUsers: {},
  expiryMap: {},
  setTypingUsers: (roomId: string, users: TypingUser[]) => {
    const now = Date.now();
    set((state) => {
      const previous = (state.expiryMap[roomId] ?? 0) > now ? state.typingUsers[roomId] : undefined;
      const next = users.map(user => ({
        ...user,
        startedAt: previous?.find(item => item.userId === user.userId)?.startedAt ?? now,
      }));
      return {
        typingUsers: { ...state.typingUsers, [roomId]: next },
        expiryMap: { ...state.expiryMap, [roomId]: now + 15000 },
      };
    });
  },
  clearExpired: () => {
    const now = Date.now();
    const { expiryMap, typingUsers } = get();
    const newTyping: Record<string, TypingUser[]> = {};
    const newExpiry: Record<string, number> = {};
    for (const [roomId, expiry] of Object.entries(expiryMap)) {
      if (expiry > now) {
        newTyping[roomId] = typingUsers[roomId] || [];
        newExpiry[roomId] = expiry;
      }
    }
    set({ typingUsers: newTyping, expiryMap: newExpiry });
  },
}));

// ============ Room Messages (Infinite Scroll) ============

/** Latest read position of a user in a room (from m.read receipts). */
export interface ReadReceiptEntry {
  eventId: string;
  ts: number;
  eventTimestamp?: number;
  threadId?: string;
}

interface ReceiptStore {
  /** roomId -> userId -> latest m.read receipt. */
  receipts: Record<string, Record<string, ReadReceiptEntry>>;
  setRoomReceipts: (_roomId: string, _receipts: Record<string, ReadReceiptEntry>) => void;
}

export const useReceiptStore = create<ReceiptStore>()((set) => ({
  receipts: {},
  setRoomReceipts: (roomId: string, receipts: Record<string, ReadReceiptEntry>) =>
    set((state) => ({
      receipts: { ...state.receipts, [roomId]: receipts },
    })),
}));

/**
 * Room-level meta derived from /sync:
 *  - latest message timestamp (used to sort room list with newest on top)
 *  - unread counts from unread_notifications
 *
 * Stored in a small zustand store so that any code with the room id can
 * read these without re-running React Query per sidebar item.
 */
export interface RoomMeta {
  lastMessageTs?: number;
  lastSentTs?: number;
  /** Latest timeline body preview for the sidebar (plain text, truncated). */
  lastMessagePreview?: string;
  unreadCount?: number;
  unreadHighlightCount?: number;
  lastMentionTs?: number;
  mentionReadTs?: number;
  updatedAt: number;
  /**
   * Epoch ms at which the user last marked this room as read locally.
   * Used to ignore stale `unread_notifications` from the homeserver for
   * a short grace period (some self-hosted homeservers don't reset the
   * counter on `m.fully_read` and keep returning the old count).
   */
  clearedAt?: number;
  /**
   * Room display name (m.room.name from /sync state or /rooms/{id}/state).
   * Lets the sidebar surface rooms with no AgentTeams resource behind them
   * (project rooms etc.) — previously invisible because buildRooms only
   * derives resource-backed rooms.
   */
  roomName?: string;
  /**
   * Joined member count (sync summary m.joined_member_count, refined by the
   * one-shot state pass). Drives the plugin-style 群组/私聊 sidebar filter.
   */
  memberCount?: number;
}

interface RoomMetaStore {
  meta: Record<string, RoomMeta>;
  /**
   * The room currently open in the chat panel (null when none is selected).
   * The global sync loop only merges timeline events into the message cache
   * for this room, so per-room updates never fight over the React Query
   * cache while the user switches conversations.
   */
  activeRoomId: string | null;
  setActiveRoomId: (_roomId: string | null) => void;
  setRoomMeta: (_roomId: string, _meta: Partial<Omit<RoomMeta, 'updatedAt' | 'clearedAt'>>) => void;
  clearUnread: (_roomId: string) => void;
  forgetRoom: (_roomId: string) => void;
}

/** How long after clearUnread we ignore stale unread counts from /sync. */
const UNREAD_GRACE_MS = 30_000;

export const useRoomMetaStore = create<RoomMetaStore>()((set) => ({
  meta: {},
  activeRoomId: null,
  setActiveRoomId: (roomId) => set(() => ({ activeRoomId: roomId })),
  setRoomMeta: (roomId, partial) =>
    set((state) => {
      const prev = state.meta[roomId] ?? { updatedAt: 0 };
      const next: RoomMeta = { ...prev, ...partial, updatedAt: Date.now() };

      // If the user just marked this room as read locally, ignore any
      // incoming non-zero unread counts from /sync until the grace
      // period elapses. lastMessageTs still flows through so the sidebar
      // recency sort remains accurate.
      const newerMention = (partial.lastMentionTs ?? 0) > (prev.lastMentionTs ?? 0);
      if (prev.clearedAt && (newerMention || (partial.lastMessageTs ?? 0) > (prev.lastMessageTs ?? 0))) {
        delete next.clearedAt;
      } else if (prev.clearedAt && Date.now() - prev.clearedAt < UNREAD_GRACE_MS) {
        if ((partial.unreadCount ?? 0) > 0) next.unreadCount = prev.unreadCount;
        if ((partial.unreadHighlightCount ?? 0) > 0) next.unreadHighlightCount = prev.unreadHighlightCount;
      }
      if (prev.lastSentTs !== undefined) next.lastSentTs = Math.max(prev.lastSentTs, next.lastSentTs ?? 0);
      if (prev.mentionReadTs !== undefined) next.mentionReadTs = Math.max(prev.mentionReadTs, next.mentionReadTs ?? 0);
      if (prev.lastMentionTs !== undefined) next.lastMentionTs = Math.max(prev.lastMentionTs, next.lastMentionTs ?? 0);
      if (next.lastMentionTs !== undefined && next.mentionReadTs !== undefined && next.lastMentionTs <= next.mentionReadTs) {
        next.unreadHighlightCount = 0;
      }

      if (
        prev.lastMentionTs === next.lastMentionTs &&
        prev.mentionReadTs === next.mentionReadTs &&
        prev.clearedAt === next.clearedAt &&
        prev.lastSentTs === next.lastSentTs &&
        prev.lastMessageTs === next.lastMessageTs &&
        prev.lastMessagePreview === next.lastMessagePreview &&
        prev.unreadCount === next.unreadCount &&
        prev.unreadHighlightCount === next.unreadHighlightCount &&
        // FUNC-02: a batch that only carries m.room.name (or a member-count
        // change) produces a patch with all four counters identical — it must
        // still be applied, otherwise room renames never reach the sidebar.
        prev.roomName === next.roomName &&
        prev.memberCount === next.memberCount
      ) {
        return state;
      }
      return { meta: { ...state.meta, [roomId]: next } };
    }),
  clearUnread: (roomId) =>
    set((state) => {
      const prev = state.meta[roomId];
      if (!prev || (prev.unreadCount === 0 && prev.unreadHighlightCount === 0)) {
        // Still stamp clearedAt so a future server-confirmed non-zero value
        // gets suppressed in the grace window.
        if (!prev?.clearedAt) {
          return {
            meta: {
              ...state.meta,
              [roomId]: {
                ...(prev ?? { updatedAt: 0 }),
                clearedAt: Date.now(),
                updatedAt: Date.now(),
              },
            },
          };
        }
        return state;
      }
      return {
        meta: {
          ...state.meta,
          [roomId]: {
            ...prev,
            mentionReadTs: prev.lastMentionTs === undefined ? prev.mentionReadTs : Math.max(prev.mentionReadTs ?? 0, prev.lastMentionTs),
            unreadCount: 0,
            unreadHighlightCount: 0,
            clearedAt: Date.now(),
            updatedAt: Date.now(),
          },
        },
      };
    }),
  forgetRoom: (roomId) =>
    set((state) => {
      if (!(roomId in state.meta)) return state;
      const next = { ...state.meta };
      delete next[roomId];
      return { meta: next };
    }),
}));

/** Read-only accessor for a single room's meta. */
export function useRoomMeta(roomId: string | null): RoomMeta | undefined {
  return useRoomMetaStore((s) => (roomId ? s.meta[roomId] : undefined));
}

const EMPTY_RECEIPTS: Record<string, ReadReceiptEntry> = {};

/** Latest m.read receipts of every other user in a room. */
export function useMatrixReadReceipts(roomId: string | null): Record<string, ReadReceiptEntry> {
  const receipts = useReceiptStore((s) => s.receipts[roomId ?? ''] ?? EMPTY_RECEIPTS);
  return receipts;
}

/**
 * True when at least one other user has sent a read receipt at or past this
 * message (element-web-style "✓✓ read" indicator for my own messages).
 */
export function isMessageReadByOthers(
  message: Pick<DisplayMessage, 'isMe' | 'timestamp'>,
  currentUserId: string | null | undefined,
  receipts: Record<string, ReadReceiptEntry>
): boolean {
  if (!message.isMe || !currentUserId) return false;
  return Object.entries(receipts).some(
    ([userId, receipt]) => userId !== currentUserId && receipt.ts >= message.timestamp
  );
}

/**
 * Merge fresh raw timeline events into a messages `chunk` array in place
 * (shared by the /sync buffer replay below). Dedupe by event_id: edits
 * (m.replace) replace the existing event in place, new events are
 * prepended (page 0 is newest-first).
 */
export function mergeRawEventsInto(
  chunk: MatrixEvent[],
  fresh: MatrixEvent[],
): MatrixEvent[] {
  const idToIndex = new Map<string, number>();
  chunk.forEach((e, i) => {
    if (e.event_id) idToIndex.set(e.event_id, i);
  });
  // Two passes: replace edits in place first, then unshift new events once
  // (unshifting mid-loop would invalidate the index map).
  const newEvents: MatrixEvent[] = [];
  for (const f of fresh) {
    if (!f.event_id) continue;
    const i = idToIndex.get(f.event_id);
    if (i !== undefined) {
      chunk[i] = f;
    } else {
      newEvents.push(f);
    }
  }
  // Page 0 is newest-first; buffered /sync events arrive oldest-first, so
  // reverse the batch before prepending.
  if (newEvents.length > 0) chunk.unshift(...newEvents.reverse());
  return chunk;
}

/**
 * 房间内容全文检索（方案 v3 B-1）。
 *
 * 与消息分页不共用 queryKey：检索词变了不能把已加载的时间线刷掉。
 * `limit` 取 100 是给「命中很多但只想跳过去」的场景一次性多拿一些；再多靠 nextBatch。
 * 最少 2 个字符才发请求：单字在中文房间里几乎必然命中几十条，既慢又没用。
 */
export function useMatrixRoomSearch(
  roomId: string | null,
  term: string,
  options: { enabled?: boolean } = {},
) {
  const { homeserver, accessToken, isLoggedIn } = useMatrixParams();
  const trimmed = term.trim();

  return useQuery({
    queryKey: ['matrix-room-search', roomId, trimmed],
    queryFn: async () => {
      if (!homeserver || !accessToken || !roomId) return { hits: [], unsupported: false };
      return matrixApi.searchRoomMessages(homeserver, accessToken, roomId, trimmed, {
        limit: 100,
      });
    },
    enabled:
      options.enabled !== false &&
      isLoggedIn &&
      !!roomId &&
      !!homeserver &&
      !!accessToken &&
      trimmed.length >= 2,
    // 搜索是边打字边触发的，同一个房间同一个词短期内不再打上游。
    staleTime: 30000,
  });
}

/**
 * 跨房间消息检索（方案 v3 B-1 的延伸：命令面板里的 `message` 实体）。
 *
 * 与 useMatrixRoomSearch 的差别只有一处：不带房间约束，服务端在该用户已加入的
 * 全部房间里搜。命中项的房间从 `hit.event.room_id` 上取——`/search` 返回的事件
 * 自带这个字段，所以不需要为每条命中再发一次请求。
 */
export function useMatrixMessageSearch(term: string, options: { enabled?: boolean } = {}) {
  const { homeserver, accessToken, isLoggedIn } = useMatrixParams();
  const trimmed = term.trim();

  return useQuery({
    queryKey: ['matrix-message-search', trimmed],
    queryFn: () =>
      matrixApi.searchRoomMessages(homeserver ?? '', accessToken ?? '', null, trimmed, {
        limit: 20,
      }),
    enabled:
      options.enabled !== false &&
      isLoggedIn &&
      !!homeserver &&
      !!accessToken &&
      trimmed.length >= 2,
    staleTime: 30000,
  });
}

export function useMatrixRoomMessages(roomId: string | null, historyLimit?: () => number) {
  const session = useMatrixStore();
  const client = useQueryClient();
  const { homeserver, accessToken, isLoggedIn } = session;

  return useInfiniteQuery({
    queryKey: matrixMessageKey(roomId, session),
    queryFn: async ({ pageParam }) => {
      if (!homeserver || !accessToken || !roomId) {
        return { chunk: [], start: '', end: '' };
      }
      const data = pageParam
        ? await historyPage(client, session, roomId, String(pageParam), historyLimit?.() ?? 50)
        : await matrixApi.getRoomMessages(homeserver, accessToken, roomId, { dir: 'b', limit: 50 });
      // Element-style realtime: replay the /sync events that arrived while
      // this room had no message cache (buffered by useGlobalMatrixSync).
      // Only the first page (latest events) participates — history pages
      // fetched via "load more" are immutable.
      if (pageParam === undefined && session.accessToken === useMatrixStore.getState().accessToken &&
          session.syncGeneration === useMatrixStore.getState().syncGeneration) {
        const buffered = consumeBufferedEvents(roomId);
        if (buffered.length > 0) {
          data.chunk = mergeRawEventsInto(data.chunk, buffered);
        }
      }
      return data;
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.end || undefined,
    enabled: isLoggedIn && !!roomId && !!homeserver && !!accessToken,
    staleTime: 5000,
    gcTime: 10 * 60 * 1000,
  });
}

// A long run can push its control notice off the loaded timeline. Look up
// only the matching notices, without changing scroll position or read markers.
export function useEarlierExecutionNotices(roomId: string, before: string | undefined, runs: [string, string][]) {
  const client = useQueryClient();
  const session = useMatrixStore();
  const { homeserver, accessToken, isLoggedIn } = session;
  return useQuery({
    queryKey: ['matrix-execution-notices', ...matrixMessageKey(roomId, session), before, runs],
    enabled: !!(before && runs.length && isLoggedIn && homeserver && accessToken),
    staleTime: Infinity,
    retry: false,
    queryFn: async ({ signal }) => {
      const notices: MatrixEvent[] = [];
      const missing = new Map(runs);
      let from = before;
      while (from && missing.size && !signal.aborted) {
        const page = await historyPage(client, session, roomId, from, 200);
        for (const event of page.chunk) {
          const runId = missing.get(event.sender);
          if (!runId || event.type !== 'm.room.message') continue;
          const notice = event.content[EXECUTION_KEY] as { message_run_id?: string } | undefined;
          if (notice?.message_run_id === runId) {
            notices.push(event);
            missing.delete(event.sender);
          }
          // A previous turn from the same Agent bounds the search.
          const previous = readAgentRunId(event.content);
          if (previous && previous !== runId) missing.delete(event.sender);
        }
        if (page.end === from) break;
        from = page.end;
      }
      return notices;
    },
  }).data;
}

// ============ Room Members ============

export function useMatrixRoomMembers(roomId: string | null) {
  const { homeserver, accessToken, isLoggedIn } = useMatrixParams();

  return useQuery({
    queryKey: ['matrix-members', roomId],
    queryFn: async () => {
      if (!homeserver || !accessToken || !roomId) return { chunk: [] };
      return matrixApi.getRoomMembers(homeserver, accessToken, roomId);
    },
    enabled: isLoggedIn && !!roomId && !!homeserver && !!accessToken,
    staleTime: 30000,
  });
}

// ============ Room State ============

export function useMatrixRoomState(roomId: string | null) {
  const { homeserver, accessToken, isLoggedIn } = useMatrixParams();

  return useQuery({
    queryKey: ['matrix-state', roomId],
    queryFn: async () => {
      if (!homeserver || !accessToken || !roomId) return [];
      return matrixApi.getRoomState(homeserver, accessToken, roomId);
    },
    enabled: isLoggedIn && !!roomId && !!homeserver && !!accessToken,
    staleTime: 60000,
  });
}



export function useMatrixSendMessage() {
  const queryClient = useQueryClient();
  const { homeserver, accessToken } = useMatrixParams();
  const runtimeMap = useRuntimeMap();
  const humanUserIds = useHumanMatrixIds();

  return useMutation({
    mutationFn: async ({ roomId, body, formattedBody, extra, mentions, relatesTo }: { roomId: string; body: string; formattedBody?: string; extra?: Record<string, unknown>; mentions?: { user_ids: string[] }; relatesTo?: { rel_type?: string; event_id?: string; 'm.in_reply_to'?: { event_id: string } } }) => {
      if (!homeserver || !accessToken) throw new Error('Not logged in to Matrix');
      return matrixApi.sendMessage(homeserver, accessToken, roomId, body, {
        trackReadStatus: true,
        agentUserIds: Object.keys(runtimeMap),
        humanUserIds,
        format: formattedBody ? 'org.matrix.custom.html' : undefined,
        formattedBody,
        mentions: mentions ?? extra?.['m.mentions'] as { user_ids: string[] } | undefined,
        relatesTo,
        ...extra,
      });
    },
    onSuccess: (_, variables) => {
      // Invalidate messages query to refetch
      queryClient.invalidateQueries({ queryKey: ['matrix-messages', variables.roomId] });
      // Thread replies must refresh the thread view too.
      if (variables.relatesTo?.rel_type === 'm.thread') {
        queryClient.invalidateQueries({ queryKey: ['matrix-thread', variables.roomId, variables.relatesTo.event_id] });
      }
    },
  });
}

// ============ Thread Messages ============

/**
 * Fetches the replies in a thread (relations of type m.thread pointing at the
 * root event). Used by ThreadPanel; thread replies are excluded from the main
 * timeline by formatMatrixEvents.
 */
export function useMatrixThreadMessages(roomId: string | null, threadId: string | null) {
  const { homeserver, accessToken, isLoggedIn } = useMatrixParams();

  return useQuery({
    queryKey: ['matrix-thread', roomId, threadId],
    queryFn: async () => {
      if (!homeserver || !accessToken || !roomId || !threadId) {
        return { chunk: [], next_batch: '' };
      }
      return matrixApi.getRoomRelations(homeserver, accessToken, roomId, threadId, 'm.thread', {
        limit: 50,
      });
    },
    enabled: isLoggedIn && !!roomId && !!threadId && !!homeserver && !!accessToken,
    staleTime: 5000,
  });
}

// ============ Read Marker (m.fully_read) ============

export function useMatrixReadMarker(roomId: string | null) {
  const { homeserver, accessToken, isLoggedIn, userId } = useMatrixParams();

  return useQuery({
    queryKey: ['matrix-read-marker', roomId],
    queryFn: async () => {
      if (!homeserver || !accessToken || !userId || !roomId) return { event_id: '' };
      return matrixApi.getReadMarker(homeserver, accessToken, userId, roomId);
    },
    enabled: isLoggedIn && !!roomId && !!userId && !!homeserver && !!accessToken,
    staleTime: 30000,
  });
}

export function useMatrixSetReadMarker() {
  const queryClient = useQueryClient();
  const { homeserver, accessToken, userId } = useMatrixParams();

  return useMutation({
    mutationFn: async ({ roomId, eventId }: { roomId: string; eventId: string }) => {
      if (!homeserver || !accessToken || !userId) return;
      return matrixApi.setReadMarker(homeserver, accessToken, userId, roomId, eventId);
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['matrix-read-marker', variables.roomId] });
    },
  });
}

/**
 * Sends an m.read receipt for a message. Best-effort: failures are logged and
 * never disturb the UI (the read position still flows through m.fully_read).
 */
export function useMatrixSendReadReceipt() {
  const { homeserver, accessToken } = useMatrixParams();

  return useMutation({
    mutationFn: async ({ roomId, eventId }: { roomId: string; eventId: string }) => {
      if (!homeserver || !accessToken) return;
      return matrixApi.sendReadReceipt(homeserver, accessToken, roomId, eventId);
    },
    onError: (err) => {
      console.warn('Failed to send read receipt:', err);
    },
  });
}

// ============ Edit / Redact Message Mutations ============

export function useMatrixEditMessage() {
  const queryClient = useQueryClient();
  const { homeserver, accessToken } = useMatrixParams();

  return useMutation({
    mutationFn: async ({ roomId, eventId, body, msgtype, image }: { roomId: string; eventId: string; body: string; msgtype?: string; image?: MatrixImage }) => {
      if (!homeserver || !accessToken) throw new Error('Not logged in to Matrix');
      return matrixApi.editMessage(homeserver, accessToken, roomId, eventId, body, { msgtype, image });
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['matrix-messages', variables.roomId] });
      queryClient.invalidateQueries({ queryKey: ['matrix-thread', variables.roomId] });
    },
  });
}

export function useMatrixRedactMessage() {
  const queryClient = useQueryClient();
  const { homeserver, accessToken } = useMatrixParams();

  return useMutation({
    mutationFn: async ({ roomId, eventId, reason }: { roomId: string; eventId: string; reason?: string }) => {
      if (!homeserver || !accessToken) throw new Error('Not logged in to Matrix');
      return matrixApi.redactMessage(homeserver, accessToken, roomId, eventId, reason);
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['matrix-messages', variables.roomId] });
      queryClient.invalidateQueries({ queryKey: ['matrix-thread', variables.roomId] });
    },
  });
}

// ============ Upload Media Mutation ============

export function useMatrixUploadMedia() {
  const { homeserver, accessToken } = useMatrixParams();

  return useMutation({
    mutationFn: async ({ roomId, file }: { roomId: string; file: File }) => {
      if (!homeserver || !accessToken) throw new Error('Not logged in to Matrix');
      return matrixApi.uploadMedia(homeserver, accessToken, roomId, file);
    },
  });
}

/**
 * Higher-level typing notifier that mirrors element-web behaviour:
 * - `notifyTyping()` starts (or refreshes) a typing notification and arms an
 *   idle timer that automatically sends `typing: false` after the user stops
 *   typing. It also throttles refresh notifications so we never send more
 *   than one `typing: true` per throttle window.
 * - `stopTyping()` immediately sends `typing: false` and disarms the timer.
 *
 * The caller MUST invoke `stopTyping()` on unmount / room switch so the
 * homeserver does not keep showing a stale "typing" state for up to 30s.
 */
export function useTypingNotification(roomId: string | null, options: { idleMs?: number; throttleMs?: number } = {}) {
  const { idleMs = 4000, throttleMs = 4000 } = options;
  const { homeserver, accessToken, userId, isLoggedIn } = useMatrixParams();
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSentRef = useRef(0);
  const isTypingRef = useRef(false);

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const send = useCallback((typing: boolean) => {
    if (!homeserver || !accessToken || !userId || !roomId || !isLoggedIn) return;
    matrixApi.sendTyping(homeserver, accessToken, roomId, userId, typing).catch(() => {
      // fire-and-forget
    });
  }, [homeserver, accessToken, userId, roomId, isLoggedIn]);

  const stopTyping = useCallback(() => {
    clearIdleTimer();
    if (isTypingRef.current) {
      isTypingRef.current = false;
      send(false);
    }
  }, [clearIdleTimer, send]);

  const notifyTyping = useCallback(() => {
    const now = Date.now();
    if (!isTypingRef.current || now - lastSentRef.current >= throttleMs) {
      isTypingRef.current = true;
      lastSentRef.current = now;
      send(true);
    }
    clearIdleTimer();
    idleTimerRef.current = setTimeout(() => {
      isTypingRef.current = false;
      send(false);
    }, idleMs);
  }, [clearIdleTimer, send, idleMs, throttleMs]);

  // Stop typing on unmount / room switch
  useEffect(() => stopTyping, [stopTyping]);

  return { notifyTyping, stopTyping };
}

// ============ Typing Users Hook ============

const EMPTY_TYPING_USERS: TypingUser[] = [];

export function useMatrixTypingUsers(roomId: string): TypingUser[] {
  const { userId } = useMatrixParams();
  const typingUsers = useTypingStore((s) => s.typingUsers[roomId] ?? EMPTY_TYPING_USERS);

  // Clear expired typing indicators periodically
  useEffect(() => {
    const interval = setInterval(() => {
      useTypingStore.getState().clearExpired();
    }, 5000);
    return () => clearInterval(interval);
  }, []);

  // Filter out current user - memoize to avoid re-renders
  return useMemo(() => typingUsers.filter((u) => u.userId !== userId), [typingUsers, userId]);
}

// ============ Timeline Event Merge (real-time message updates) ============

/**
 * Merge m.room.message events from /sync timeline into the query cache for a
 * given room. Handles both new messages and m.replace edits (streaming updates).
 * Called from useGlobalMatrixSync to keep the message list fresh without full
 * refetch.
 */
export function mergeTimelineEvents(
  queryClient: ReturnType<typeof useQueryClient>,
  roomId: string,
  events: MatrixEvent[],
  currentUserId: string
): void {
  for (const event of events) {
    const formatted = formatMatrixEvent(event, currentUserId);
    if (event.type !== 'm.room.redaction' && !groupReadReceiptTarget(event) && !formatted) continue;

    const relation = event.content['m.relates_to'] as {
      rel_type?: string;
      event_id?: string;
    } | undefined;
    const rootId = relation?.rel_type === 'm.replace' ? relation.event_id : undefined;
    // Tool completion edits may need the original start event for timing.
    const keepRoot = formatted?.agentBlocks?.some((block) => block.type === 'tool_call');

    // Update the cache with the latest version of this message
    const cacheKey = matrixMessageKey(roomId);
    const existing = queryClient.getQueryData(cacheKey) as {
      pages: Array<{ chunk: MatrixEvent[] }>;
    } | undefined;

    if (!existing) continue;

    // Find which page contains this event and update it
    const updatedPages = existing.pages.map((page) => {
      const existingEventIds = new Set(page.chunk.map((e) => e.event_id));
      if (existingEventIds.has(event.event_id) || (rootId && existingEventIds.has(rootId))) {
        return { ...page, chunk: [...page.chunk.filter((e) => e.event_id !== event.event_id && (keepRoot || e.event_id !== rootId)), event] };
      }
      return page;
    });

    // Also add the event if it's new (not in any existing page)
    const allEventIds = new Set(existing.pages.flatMap((p) => p.chunk.map((e) => e.event_id)));
    const isNew = !allEventIds.has(event.event_id);
    const isRootNew = rootId ? !allEventIds.has(rootId) : false;
    if ((isNew && !rootId) || (rootId && isRootNew)) {
      updatedPages[0] = { ...updatedPages[0], chunk: [event, ...updatedPages[0].chunk] };
    }

    queryClient.setQueryData(cacheKey, { ...existing, pages: updatedPages });
  }
}

// ============ Login Mutation ============

export function useMatrixLogin() {
  const login = useMatrixStore((s) => s.login);
  return useMutation({
    mutationFn: async ({ homeserver, username, password }: { homeserver: string; username: string; password: string }) => {
      const success = await login(homeserver, username, password);
      if (!success) throw new Error('Login failed');
      return true;
    },
  });
}

// ============ Helper: Format Matrix event for display ============

export interface RoomMember {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  membership: string;
}

export interface DisplayMessage {
  /** Keep the quoted event without implicitly addressing its author. */
  quoteOnly?: boolean;
  id: string;
  sender: string;
  senderShort: string;
  content: string;
  formattedContent?: string;
  timestamp: number;
  type: string;
  isMe: boolean;
  status?: 'sending' | 'sent' | 'error';
  mediaUrl?: string;
  mediaInfo?: { mimetype?: string; size?: number; w?: number; h?: number; thumbnail_url?: string };
  /** Workspace file references attached to this message (optimistic local sends). */
  fileRefs?: FileRef[];
  /** Whether this message is still being streamed (AI response in progress) */
  isStreaming?: boolean;
  /** An earlier segment still owns a live tool after a supplement. */
  continuedToolActive?: boolean;
  /** Agent run status from org.agentteams.status / content.status (streaming, in_progress, success, failed...). */
  agentStatus?: string;
  /** Structured AgentTeams workflow data attached to this Matrix event. */
  workflow?: WorkflowPayload;
  /** Structured blocks for an Agent run, retained across streaming revisions. */
  agentBlocks?: ParsedA2uiBlock[];
  /**
   * Display-only blocks aggregated by the worker turn grouper. When present
   * MessageBubble renders them directly instead of re-normalizing `content`
   * (the turn spans several Matrix events).
   */
  precomputedBlocks?: ParsedA2uiBlock[];
  /** Matrix event ids folded into this display message (read-marker lookup). */
  sourceEventIds?: string[];
  /** Agent receipt folded into this card in the currently loaded room history. */
  approvalReceipt?: import('@/lib/hitl-inbox').HitlResolution;
  /** Original event.content (after m.replace merge), for normalizeToBlocks. */
  rawContent?: Record<string, unknown>;
  /** A grouped turn can start with a progress event and end with a different answer. */
  answerRawContent?: Record<string, unknown>;
  /** Root event ID if this message is a reply in a thread. */
  threadId?: string;
  /** Whether this message is itself a thread reply (not the root). */
  isThreadReply?: boolean;
  /** Number of replies in thread */
  replyCount?: number;
  /** Matrix event targeted by a quoted reply in the current room. */
  replyToEventId?: string;
  /** Whether this message has been edited */
  isEdited?: boolean;
  /** Number of m.replace revisions merged into this message (edit-chain count). */
  revisionCount?: number;
  /** Runtime owning the sender (stamped by ChatRoom from the MXID → Worker map). */
  runtime?: WorkerRuntime | null;
  /** Worker name owning the sender MXID, when known (tool-call counting). */
  workerName?: string;
  /** Original event ID for edit/delete (for m.room.redaction) */
  eventId?: string;
  /** ChatIR turn this message belongs to (folded turns carry their root id). */
  turnId?: string;
  /** How ChatIR judges the turn at render time (display only, never membership). */
  turnState?: ChatTurnState;
  runCompleted?: boolean;
  /** Observed start and final-response timestamps of the agent turn. */
  turnTiming?: { startedAt: number; endedAt?: number };
  /** Stable row key shared by a run's execution notice and first visible output. */
  executionStartId?: string;
  /** The turn has an answer preview sent in periodic Matrix edits. */
  hasAnswerPreview?: boolean;
  /** Render-only Markdown with hard breaks between native answer segments. */
  stageMarkdown?: string;
  /** Reply anchor: the root event a thread participates in (or own event). */
  canonicalEventId?: string;
  /** Latest raw Matrix event of this turn (edit revisions included) — m.fully_read. */
  latestEventId?: string;
  /** Latest non-thread raw event of the room — m.read receipt target. */
  latestTopLevelEventId?: string;
  /** Thread reply whose root is outside the loaded window. */
  detached?: boolean;
  /** MXIDs that participated in this thread (root + replies). */
  threadParticipants?: string[];
  /** Optional structured run id (org.agentteams.run.run_id). */
  runId?: string;
}

function normalizeMatrixMessageBody(body: unknown): string {
  if (typeof body === 'string') return body;

  if (Array.isArray(body)) {
    return body
      .map(normalizeMatrixMessageBody)
      .filter(Boolean)
      .join('\n');
  }

  if (body && typeof body === 'object') {
    const text = (body as Record<string, unknown>).text;
    if (typeof text === 'string') return text;
    return JSON.stringify(body) ?? '';
  }

  if (typeof body === 'number' || typeof body === 'boolean') return String(body);

  return '';
}

export function formatMatrixEvent(event: MatrixEvent, currentUserId: string): DisplayMessage | null {
  // Only display message events
  if (event.type !== 'm.room.message' && !isGroupSteerEvent(event)) return null;

  const senderShort = event.sender.startsWith('@')
    ? event.sender.split(':')[0].slice(1)
    : event.sender;

  // Redacted (deleted) messages have their content wiped by the homeserver;
  // treat them as gone so the timeline drops them instead of showing blanks.
  const rawContent = (event.content ?? {}) as MatrixEvent['content'];
  if (
    !rawContent.msgtype &&
    !rawContent.body &&
    !rawContent['m.relates_to']
  ) {
    return null;
  }

  // Edited messages (m.replace): render the replacement content instead of
  // the stale fallback body ("* ..."). The manager delivers final answers by
  // editing its "处理中..." placeholder, so without this the room shows the
  // edit fallback as a separate, ugly message.
  let content = rawContent;
  const relatesTo = content['m.relates_to'] as { rel_type?: string } | undefined;
  const isEdited = relatesTo?.rel_type === 'm.replace';
  if (isEdited) {
    const newContent = content['m.new_content'] as typeof content | undefined;
    if (newContent && typeof newContent === 'object') {
      content = { ...content, ...newContent };
    }
  }

  // Scheduled/Task wakeups are input for the runtime, not unanswered turns.
  const coordination = content['org.agentteams.coordination'] as {
    channel_meta?: { sender_id?: string; agent_matrix_user_id?: string;
      teamharness_coordination?: { kind?: string } };
  } | undefined;
  const control = coordination?.channel_meta;
  if (content.msgtype === 'm.notice'
    && ['assistant_digest', 'handoff'].includes(control?.teamharness_coordination?.kind ?? '')
    && control?.sender_id === event.sender
    && control?.agent_matrix_user_id === event.sender) return null;

  // A thread reply carries an m.thread relation pointing at the thread root.
  const threadRelation = content['m.relates_to'] as {
    rel_type?: string; event_id?: string; is_falling_back?: boolean; 'm.in_reply_to'?: { event_id?: string };
  } | undefined;
  const isThreadReply = threadRelation?.rel_type === 'm.thread';
  const threadRootId = isThreadReply ? threadRelation?.event_id : undefined;
  const target = threadRelation?.['m.in_reply_to']?.event_id;
  const replyToEventId = typeof target === 'string' && target.startsWith('$') &&
    (!isThreadReply || !threadRelation?.is_falling_back) ? target : undefined;
  const body = normalizeMatrixMessageBody(content.body);
  const replyBody = replyToEventId && body.startsWith('> <@') ? body.replace(/^(?:> [^\r\n]*\r?\n)+\r?\n/, '') : body;
  const formattedBody = replyToEventId ? content.formatted_body?.replace(/^<mx-reply>[\s\S]*?<\/mx-reply>\s*/i, '') : content.formatted_body;

  const isStreaming = isMatrixStreaming(content);
  return {
    id: event.event_id,
    sender: event.sender,
    senderShort,
    content: replyBody,
    formattedContent: formattedBody,
    timestamp: event.origin_server_ts,
    type: content.msgtype || 'm.text',
    isMe: event.sender === currentUserId,
    mediaUrl: content.url as string | undefined,
    mediaInfo: content.info as DisplayMessage['mediaInfo'],
    isStreaming,
    agentStatus: isMatrixAgentStatus(content),
    workflow: isWorkflowPayload(content['agentteams.workflow'])
      ? content['agentteams.workflow']
      : undefined,
    agentBlocks: parseAgentRunBlocks(content['org.agentteams.run'], isStreaming),
    rawContent: replyToEventId ? { ...content, body: replyBody, formatted_body: formattedBody } : content as Record<string, unknown>,
    isEdited,
    eventId: event.event_id,
    canonicalEventId: threadRootId ?? event.event_id,
    latestEventId: event.event_id,
    runId: readAgentRunId(content),
    threadId: isThreadReply ? threadRootId : undefined,
    isThreadReply,
    replyToEventId,
  };
}

/** org.agentteams.run.run_id (structured adapter) or a flat run id field. */
function readAgentRunId(content: MatrixEvent['content']): string | undefined {
  const run = content['org.agentteams.run'];
  const nested = run && typeof run === 'object'
    ? (run as Record<string, unknown>).run_id
    : undefined;
  const flat = content['org.agentteams.run_id'];
  const value = typeof nested === 'string' ? nested : typeof flat === 'string' ? flat : undefined;
  return value && value.length > 0 ? value : undefined;
}

function isMatrixStreaming(content: MatrixEvent['content']): boolean {
  const status = content['org.agentteams.status'] ?? content.status;
  // MSC4357 live marker: openclaw rewrites one event once per second and drops
  // the marker on the final revision. The absence of the marker is the only
  // deterministic "stream finished" signal it sends, so it must participate in
  // streaming state instead of relying on a non-existent status field.
  const live = content['org.matrix.msc4357.live'];
  return (live !== undefined && live !== null)
    || content['org.agentteams.streaming'] === true
    || content['m.streaming'] === true
    || content.streaming === true
    || status === 'streaming'
    || status === 'in_progress';
}

function recoverToolTiming(previous: DisplayMessage, revision: DisplayMessage): DisplayMessage {
  const content = revision.rawContent;
  const run = content?.['org.agentteams.run'] as { blocks?: Record<string, unknown>[] } | undefined;
  if (!Array.isArray(run?.blocks) || !previous.agentBlocks || previous.sender !== revision.sender
    || previous.runId !== revision.runId || revision.timestamp <= previous.timestamp) return revision;

  let recovered = false;
  const blocks = run.blocks.map((block) => {
    if (block?.type !== 'tool_call' || !block.tool_call_id
      || (block.status !== 'succeeded' && block.status !== 'failed')) return block;
    const start = block.started_at;
    const end = block.finished_at;
    if (typeof start === 'number' && typeof end === 'number' && end > start) return block;

    const prior = previous.agentBlocks?.find((entry) =>
      entry.type === 'tool_call' && entry.payload?.tool_call_id === block.tool_call_id)?.payload;
    if (!prior) return block;
    const priorStart = prior.started_at;
    const priorEnd = prior.finished_at;
    if (typeof priorStart === 'number' && typeof priorEnd === 'number' && priorEnd > priorStart) {
      recovered = true;
      return { ...block, started_at: priorStart, finished_at: priorEnd, timing_estimated: prior.timing_estimated };
    }
    if (prior.status !== 'running' && prior.status !== 'pending') return block;
    recovered = true;
    return { ...block, started_at: previous.timestamp, finished_at: revision.timestamp, timing_estimated: true };
  });
  if (!recovered) return revision;

  const timedRun = { ...run, blocks };
  return {
    ...revision,
    rawContent: { ...content, 'org.agentteams.run': timedRun },
    agentBlocks: parseAgentRunBlocks(timedRun, revision.isStreaming),
  };
}

/** Agent run status badge value, e.g. `streaming`, `in_progress`, `success`, `failed`. */
export function isMatrixAgentStatus(content: MatrixEvent['content']): string | undefined {
  const status = content['org.agentteams.status'] ?? content.status;
  if (typeof status === 'string' && status.length > 0) return status;
  return undefined;
}

/**
 * Long answers can arrive as several messages: the first block is streamed
 * into the placeholder via m.replace, then the remaining blocks are sent as
 * fresh top-level messages. Without folding them back the answer visually
 * breaks into disconnected bubbles the moment streaming ends. Each trailing
 * fragment arrives right after the edited answer, so a short gap plus the
 * edited-predecessor check separates it from a genuinely new agent turn.
 */
const ANSWER_FRAGMENT_MAX_GAP_MS = 10_000;

function isPlainAgentText(message: DisplayMessage): boolean {
  if (message.isMe || message.type !== 'm.text') return false;
  if (message.mediaUrl || (message.fileRefs?.length ?? 0) > 0) return false;
  if (message.workflow || (message.agentBlocks?.length ?? 0) > 0) return false;
  const content = message.rawContent ?? {};
  return !content['agentteams.workflow']
    && !content['org.agentteams.assistant_reminder']
    && !content['org.agentteams.run']
    && !content['com.agentteams.long_message'];
}

function joinText(head: string, tail: string): string {
  const a = head.trimEnd();
  const b = tail.trimStart();
  if (!a) return b;
  if (!b) return a;
  return `${a}\n\n${b}`;
}

function joinOptionalText(head: string | undefined, tail: string | undefined): string | undefined {
  if (!head) return tail;
  if (!tail) return head;
  return joinText(head, tail);
}

function canAppendAnswerFragment(head: DisplayMessage, fragment: DisplayMessage): boolean {
  // Only an already-edited answer (the streamed first block) absorbs tail
  // blocks; a fresh message after a non-streamed answer is a new turn.
  if ((head.revisionCount ?? 0) === 0) return false;
  // A fragment that was itself revised is another streamed answer, not a tail.
  if ((fragment.revisionCount ?? 0) > 0) return false;
  if (head.sender !== fragment.sender) return false;
  if (head.threadId !== fragment.threadId) return false;
  if (fragment.replyToEventId) return false;
  if (fragment.timestamp - head.timestamp > ANSWER_FRAGMENT_MAX_GAP_MS) return false;
  return isPlainAgentText(head) && isPlainAgentText(fragment);
}

function appendAnswerFragment(head: DisplayMessage, fragment: DisplayMessage): DisplayMessage {
  const headText = head.content.trimEnd();
  const tailText = fragment.content.trim();
  const timestamp = Math.max(head.timestamp, fragment.timestamp);
  // Some managers repeat the last block verbatim before finalising; keep the
  // first copy instead of showing it twice.
  if (tailText && headText.endsWith(tailText)) {
    return { ...head, timestamp };
  }
  return {
    ...head,
    content: joinText(head.content, fragment.content),
    formattedContent: joinOptionalText(head.formattedContent, fragment.formattedContent),
    timestamp,
  };
}

export function mergeAnswerFragments(messages: DisplayMessage[]): DisplayMessage[] {
  const merged: DisplayMessage[] = [];
  for (const message of messages) {
    const head = merged[merged.length - 1];
    if (head && canAppendAnswerFragment(head, message)) {
      merged[merged.length - 1] = appendAnswerFragment(head, message);
    } else {
      merged.push(message);
    }
  }
  return merged;
}

/**
 * Collapses Matrix message revisions into their root event. Agent revisions
 * are sorted by the edit time so the final answer lands after the run's
 * process messages; human edits keep the original position.
 *
 * Thread replies (m.thread relations) are counted on the root and fetched
 * on demand by the thread panel. Keeping them out of the main timeline
 * prevents runtime replies from appearing as duplicate top-level messages.
 */
export function formatMatrixEvents(
  events: MatrixEvent[],
  currentUserId: string,
  { includeThreadReplies = false } = {},
): DisplayMessage[] {
  const assistantRuns = assistantControlRunIds(events);
  const messages = new Map<string, DisplayMessage>();
  const pendingRevisions = new Map<string, { message: DisplayMessage; count: number }>();
  const replyCounts = new Map<string, number>();
  const orphanReplies = new Map<string, DisplayMessage[]>();

  // Collect target ids of redaction events so deleted messages are dropped.
  const redactedIds = new Set<string>();
  for (const event of events) {
    if (event.unsigned?.redacted_because) redactedIds.add(event.event_id);
    if (event.type === 'm.room.redaction') {
      const redacts = (event as { redacts?: string }).redacts ?? event.content.redacts;
      if (typeof redacts === 'string') redactedIds.add(redacts);
    }
  }

  for (const event of [...events].sort((a, b) => a.origin_server_ts - b.origin_server_ts)) {
    const relation = event.content['m.relates_to'] as { rel_type?: string; event_id?: string } | undefined;
    if (redactedIds.has(event.event_id) || (relation?.rel_type === 'm.replace' && relation.event_id && redactedIds.has(relation.event_id))) continue;
    if (event.type === 'm.room.redaction') continue;
    if (isAssistantControlEvent(event) || isAssistantProgressEvent(event, assistantRuns)) continue;

    const formatted = formatMatrixEvent(event, currentUserId);
    if (!formatted) continue;

    const rootId = relation?.rel_type === 'm.replace' ? relation.event_id : undefined;

    if (rootId) {
      const root = messages.get(rootId);
      if (root) {
        // Re-render the root in place, but keep the original event id so read
        // markers and edits still resolve to the root event.
        //
        // Timestamp policy: agent answers are delivered by editing an early
        // placeholder ("处理中..."), while the run's process messages
        // (thinking / tool calls) arrive in between. Sorting the revised root
        // by the edit time places the final answer after those messages.
        // Human edits (typo fixes) keep the original position.
        //
        // Receipt policy: the root stays the reply anchor (`canonicalEventId`)
        // while the edit event is the latest raw event (`latestEventId`).
        // m.fully_read must point at the edit, otherwise the server still
        // considers the replacement unread.
        const editIds = [...(root.sourceEventIds ?? [root.eventId ?? rootId]), event.event_id];
        const revision = recoverToolTiming(root, formatted);
        messages.set(rootId, {
          ...revision,
          id: rootId,
          rawContent: { ...revision.rawContent, [READ_AUDIENCE_KEY]: root.rawContent?.[READ_AUDIENCE_KEY] },
          eventId: rootId,
          replyToEventId: root.replyToEventId,
          canonicalEventId: rootId,
          latestEventId: event.event_id,
          sourceEventIds: [...new Set(editIds.filter((id): id is string => Boolean(id)))],
          timestamp: root.isMe ? root.timestamp : Math.max(root.timestamp, formatted.timestamp),
          isEdited: true,
          revisionCount: (root.revisionCount ?? 0) + 1,
        });
      } else {
        const pending = pendingRevisions.get(rootId);
        pendingRevisions.set(rootId, {
          message: {
            ...formatted,
            canonicalEventId: rootId,
            latestEventId: event.event_id,
            sourceEventIds: [...new Set([
              ...(pending?.message.sourceEventIds ?? []),
              event.event_id,
            ])],
          },
          count: (pending?.count ?? 0) + 1,
        });
      }
      continue;
    }

    // Thread replies belong to the thread panel. Keep their count on the root
    // so the main timeline can expose an entry point for opening that panel.
    //
    // Exceptions:
    // 1. When the reply sender matches the root's sender (agent continuing
    //    its own response — e.g. Hermes delivering the main answer as a thread
    //    reply to its own placeholder), keep it inline.
    // 2. When the root is the current user's message and the reply is from an
    //    agent — the agent's final answer should stay in the main timeline,
    //    not be hidden in a sub-thread.
    if (!includeThreadReplies && formatted.isThreadReply && formatted.threadId) {
      const rootMessage = messages.get(formatted.threadId);
      if (!rootMessage) {
        // The root is outside the loaded window (pagination / sync gap). The
        // reply still carries content the user may need (often the only
        // answer a runtime produced), so keep it as a detached thread turn
        // instead of counting it into a thread that can never be opened.
        const orphan = orphanReplies.get(formatted.threadId) ?? [];
        orphan.push(formatted);
        orphanReplies.set(formatted.threadId, orphan);
        replyCounts.set(formatted.threadId, (replyCounts.get(formatted.threadId) ?? 0) + 1);
        continue;
      }
      const isUserRoot = rootMessage.sender === currentUserId;
      if (rootMessage.sender !== formatted.sender && !isUserRoot) {
        replyCounts.set(formatted.threadId, (replyCounts.get(formatted.threadId) ?? 0) + 1);
        continue;
      }
    }

    const revision = pendingRevisions.get(event.event_id);
    messages.set(
      event.event_id,
      revision
        ? {
            ...revision.message,
            id: event.event_id,
            rawContent: { ...revision.message.rawContent, [READ_AUDIENCE_KEY]: formatted.rawContent?.[READ_AUDIENCE_KEY] },
            eventId: event.event_id,
            replyToEventId: formatted.replyToEventId,
            revisionCount: revision.count,
            // Same policy as the in-place merge above: agent answers sort at
            // the edit time, human edits stay at the original position.
            timestamp: formatted.isMe ? formatted.timestamp : Math.max(formatted.timestamp, revision.message.timestamp),
          }
        : formatted
    );
    pendingRevisions.delete(event.event_id);
  }

  for (const [rootId, revision] of pendingRevisions) {
    messages.set(rootId, {
      ...revision.message,
      id: rootId,
      eventId: rootId,
      canonicalEventId: rootId,
      isEdited: true,
      revisionCount: revision.count,
    });
  }

  // Missing thread roots: project the replies as one detached turn anchored on
  // the thread root id so the thread panel can still request its relations.
  for (const [rootId, replies] of orphanReplies) {
    // A revision can recover the root without its placeholder being loaded.
    // Keep that final answer, applying the normal thread rules to the replies.
    const recoveredRoot = messages.get(rootId);
    if (recoveredRoot) {
      let inlineCount = 0;
      for (const reply of replies) {
        if (reply.sender === recoveredRoot.sender || recoveredRoot.sender === currentUserId) {
          messages.set(reply.id, reply);
          inlineCount++;
        }
      }
      const count = (replyCounts.get(rootId) ?? 0) - inlineCount;
      if (count > 0) replyCounts.set(rootId, count);
      else replyCounts.delete(rootId);
      continue;
    }
    const first = replies[0];
    const last = replies[replies.length - 1];
    const sourceEventIds = [...new Set(
      [
        rootId,
        ...replies.flatMap((reply) => [reply.id, reply.eventId, ...(reply.sourceEventIds ?? [])]),
      ].filter((id): id is string => Boolean(id)),
    )];
    messages.set(rootId, {
      ...first,
      id: rootId,
      eventId: first.eventId ?? first.id,
      canonicalEventId: rootId,
      latestEventId: last.eventId ?? last.id,
      sourceEventIds,
      content: replies.map((reply) => reply.content).filter(Boolean).join('\n\n'),
      formattedContent: replies.length === 1 ? first.formattedContent : undefined,
      timestamp: last.timestamp,
      isStreaming: replies.some((reply) => reply.isStreaming),
      detached: true,
      // ChatIR owns the turn; the legacy grouper must not re-fold it.
      turnId: rootId,
      threadId: rootId,
      isThreadReply: false,
      replyCount: replies.length,
      revisionCount: undefined,
    });
  }

  const result = [...messages.values()];
  for (const message of result) {
    const count = replyCounts.get(message.id);
    if (count) message.replyCount = count;
  }

  return mergeAnswerFragments(result.sort((a, b) => a.timestamp - b.timestamp));
}
