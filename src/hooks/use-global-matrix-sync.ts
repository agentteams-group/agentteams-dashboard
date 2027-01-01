'use client';

import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { historyKey, roomHistory } from '@/lib/matrix-history';
import { useMatrixStore } from '@/lib/matrix-store';
import { useTaskStore, markEventSeen } from '@/lib/task-store';
import { expireRoomConfirmations, ingestHitlTimelineEvents, resolveEventContent, setTaskReviewAudience, useHitlInboxStore } from '@/lib/hitl-inbox';
import { parseRuntimeApproval, RUNTIME_APPROVAL_KEY } from '@/lib/runtime-approval';
import { isWorkflowPayload } from '@/lib/a2ui/workflow';
import { agentteamsApi } from '@/lib/agentteams-api';
import { classifyMetaError, getTaskMeta } from '@/lib/meta-api';
import { matrixApi } from '@/lib/matrix-api';
import type { MatrixEvent, MatrixJoinedRoom } from '@/lib/matrix-api';
import { mentionsUser } from '@/lib/room-mention';
import { useInviteStore } from '@/lib/matrix-invite-store';
import { GROUP_CONTROL_ACK, SESSION_RECEIPT_TYPE, sessionReceiptTarget, messageReadStatusKey } from '@/lib/message-read-status';
import {
  mergeTimelineEvents,
  useReceiptStore,
  useRoomMetaStore,
  useTypingStore,
  type RoomMeta,
} from '@/hooks/use-matrix';
import { extractMessagePreview } from '@/components/dashboard/sections/chat/room-builders';
import { ingestAssistantReminders } from '@/lib/assistant-reminders';
import { assistantControlRunIds, isAssistantControlEvent, isAssistantProgressEvent } from '@/lib/assistant-control';
import {
  bufferSyncEvents,
  matrixMessageKey,
  recordSyncFailure,
  recordSyncSuccess,
} from '@/lib/matrix-sync-buffer';

/**
 * Parallel `GET /rooms/{id}/state` probes for room names / member counts.
 * The old implementation fired one request per room in a single Promise.all
 * (80 rooms → 80 concurrent requests). Batching keeps the homeserver load
 * flat regardless of how many rooms the account is in.
 */
const NAME_PROBE_CONCURRENCY = 6;

/**
 * Single global Matrix /sync loop, mounted once at dashboard level so it
 * lives for the whole login session regardless of which section is active.
 *
 * Replaces the two independent loops that previously existed:
 * - ChatRoom's useTypingSync (started only when a room was open, restarted on
 *   every room switch because its effect deps included `roomId`)
 * - useTaskSync (a second loop just for workflow events)
 *
 * One loop now serves every consumer: typing indicators, read receipts, room
 * meta (lastMessageTs + unread counts for the sidebar), workflow tasks and —
 * only for the room currently open — real-time timeline merges into the React
 * Query message cache.
 *
 * The sync token lives for the whole session and is never reset by room
 * switches, so after the initial sync the homeserver only sends incremental
 * deltas. A sync filter keeps the initial payload small (no presence, only
 * typing/receipt ephemeral events, lazy-loaded membership).
 */
export function useGlobalMatrixSync(): void {
  const queryClient = useQueryClient();
  const homeserver = useMatrixStore((s) => s.homeserver);
  const accessToken = useMatrixStore((s) => s.accessToken);
  const isLoggedIn = useMatrixStore((s) => s.isLoggedIn);
  const userId = useMatrixStore((s) => s.userId);

  useEffect(() => {
    if (!isLoggedIn || !homeserver || !accessToken) return;

    const generation = useMatrixStore.getState().syncGeneration;
    const isStale = () => {
      const current = useMatrixStore.getState();
      return current.syncGeneration !== generation || current.accessToken !== accessToken ||
        current.homeserver !== homeserver || current.userId !== userId;
    };

    // FUNC-01: the in-flight flag is per-effect (closure), NOT a hook-level
    // ref. A component ref survives effect re-creation (StrictMode double
    // mount, error-boundary remount), so the new loop's first poll used to
    // hit busyRef=true left by the previous long-poll and bail out without
    // rescheduling — the whole sync chain went dark until a manual refresh.
    let busy = false;
    let syncToken: string | undefined;
    let cancelled = false;
    let timeoutId: ReturnType<typeof setTimeout>;
    let retryDelay = 1000;
    let filterRejected = false;

    // 12.13+：房间名/成员数补采。原实现对「前 80 个已加入房间」做一次
    // Promise.all 扫描，超过 80 个房间之后的名字永久缺失；且 /sync 的 state
    // 段只在房间有变更时才下发，安静房间（如 admin-manager DM）在首次 sync
    // 之后永远等不到 m.room.name。改为：
    //   1. 不限房间数，按 NAME_PROBE_CONCURRENCY 分批（避免并发风暴）；
    //   2. 已带 roomName + memberCount 的房间跳过（初始 sync 已给全量 state）；
    //   3. 探测记录按会话去重，且从 sync 的 rooms.join 反向补采——会话中途
    //      接受的邀请、初始 sync 之后才加入的房间都不会漏。
    const nameProbed = new Set<string>();
    const seenJoinedRooms = new Set<string>();
    let nameProbeChain: Promise<void> = Promise.resolve();

    // Older pending cards may precede the new admin's join. Bind the
    // controller-managed audience to this exact coordinator task first.
    const reviewStates = new Map<string, { meta: Record<string, unknown>; key: string }>();
    async function refreshReviewAudience(rid: string, meta: Record<string, unknown>, force = false) {
      if (!userId || meta.roomKind !== 'task_room' || typeof meta.taskId !== 'string' ||
        !/^[\w-]+$/.test(meta.taskId) || typeof meta.teamName !== 'string') return;
      // Cosmetic room.meta events must neither restart nor cancel an in-flight scan.
      const projected = meta.teamAdmin as { userId?: string; name?: string } | undefined;
      const members = Array.isArray(meta.humanMembers)
        ? meta.humanMembers.map(member => [member?.userId, member?.role]).sort() : [];
      const key = JSON.stringify([meta.taskId, meta.teamName, projected?.userId, projected?.name, members]);
      if (!force && reviewStates.get(rid)?.key === key) return;
      const state = { meta, key };
      reviewStates.set(rid, state);
      const stale = () => cancelled || isStale() || reviewStates.get(rid) !== state;
      try {
        const main = JSON.parse((await getTaskMeta(meta.taskId, meta.teamName)).raw);
        if (stale() || main.task_id !== meta.taskId || main.team_id !== meta.teamName ||
          main.room_id !== rid || main.task_origin?.authorization !== 'team_coordinator') return;
        // Team changes can precede the room.meta update. Prefer the live
        // identity; use the Controller's projection only for unresolved IDs.
        const team = await agentteamsApi.getTeam(meta.teamName).catch(() => undefined);
        if (stale()) return;
        const admin = team ? team.admin?.matrixUserId ||
          (team.admin && projected?.name === team.admin.name ? projected.userId : undefined) : projected?.userId;
        const requester = main.task_origin.requester ?? main.requester;
        const eligible = admin === userId || (requester === userId && Array.isArray(meta.humanMembers)
          && meta.humanMembers.some(member => member?.userId === userId));
        setTaskReviewAudience(rid, userId, eligible);
        if (!eligible || admin !== userId || !['in_progress', 'submitted'].includes(main.status)) return;
      } catch (error) {
        if (!stale() && ['not_found', 'forbidden'].includes(classifyMetaError(error))) {
          setTaskReviewAudience(rid, userId, false);
        }
        if (!stale()) reviewStates.delete(rid);
        return;
      }
      try {
        // A pending card may predate the new admin's first timeline page.
        // Only backfill task approvals, never unrelated runtime prompts.
        const seen = new Set<string>();
        let from: string | undefined;
        while (!stale()) {
          const page = await matrixApi.getRoomMessages(homeserver, accessToken, rid, { dir: 'b', limit: 100, from });
          if (stale() || !page.chunk.length) return;
          ingestHitlTimelineEvents(rid, page.chunk.filter(event =>
            parseRuntimeApproval(resolveEventContent(event)[RUNTIME_APPROVAL_KEY])?.runtime === 'task'), userId);
          if (!page.end || seen.has(page.end)) return;
          seen.add(page.end);
          from = page.end;
        }
      } catch {
        // Let the next update retry a failed scan without losing loaded cards.
        if (!stale()) reviewStates.delete(rid);
      }
    }

    // Team deletion renames both rooms but can leave the operator joined.
    const expireDeletedRoom = (rid: string) => {
      const name = useRoomMetaStore.getState().meta[rid]?.roomName;
      if (name && /^(?:Team|Leader DM): .+ \[deleted\]$/.test(name)) {
        expireRoomConfirmations(new Set([rid]));
      }
    };

    /** Fetch m.room.name + joined member count for one room (best effort). */
    const probeRoomName = async (rid: string) => {
      try {
        const state = await matrixApi.getRoomState(homeserver, accessToken, rid);
        if (cancelled) return;
        const taskRoom = state.find(event => event.type === 'room.meta' && event.state_key === '');
        if (taskRoom && !reviewStates.has(rid)) void refreshReviewAudience(rid, taskRoom.content);
        const nameEv = state.find((e) => e.type === 'm.room.name');
        const content = (nameEv?.content ?? {}) as { name?: unknown };
        const nm = typeof content.name === 'string' ? content.name.trim() : '';
        const joined = state.filter(
          (e) =>
            e.type === 'm.room.member' &&
            (e.content as { membership?: unknown })?.membership === 'join',
        ).length;
        const patch: { roomName?: string; memberCount?: number } = {};
        if (nm) patch.roomName = nm;
        if (joined > 0) patch.memberCount = joined;
        if (Object.keys(patch).length > 0) {
          useRoomMetaStore.getState().setRoomMeta(rid, patch);
          expireDeletedRoom(rid);
        }
      } catch {
        /* state may be restricted — skip; the room keeps its resource name */
      }
    };

    /** Queue a name/member-count probe for rooms that still lack either field. */
    const probeRoomNames = (rids: string[]) => {
      const current = useRoomMetaStore.getState().meta;
      const pending = rids.filter((rid) => {
        if (!rid || nameProbed.has(rid)) return false;
        const m = current[rid];
        // Already fully populated (initial sync carries m.room.name + summary
        // for every joined room) — nothing to fetch.
        return !m?.roomName || !m?.memberCount;
      });
      if (pending.length === 0) return;
      for (const rid of pending) nameProbed.add(rid);
      nameProbeChain = nameProbeChain.then(async () => {
        for (let i = 0; i < pending.length; i += NAME_PROBE_CONCURRENCY) {
          if (cancelled) return;
          const batch = pending.slice(i, i + NAME_PROBE_CONCURRENCY);
          await Promise.all(batch.map(probeRoomName));
        }
      });
    };

    const SYNC_FILTER = JSON.stringify({
      presence: { types: [] },
      account_data: { types: ['m.fully_read'] },
      room: {
        ephemeral: { types: ['m.typing', 'm.receipt'] },
        timeline: { lazy_load_members: true },
        state: { lazy_load_members: true },
      },
    });

    /** Extract and persist workflow tasks from a list of timeline events. */
    const ingestWorkflowEvents = (
      rid: string,
      timelineEvents: Array<{
        event_id: string;
        type: string;
        sender?: string;
        content?: Record<string, unknown>;
        origin_server_ts?: number;
      }>,
    ) => {
      for (const event of timelineEvents) {
        if (event.type !== 'm.room.message') continue;
        const workflow = event.content?.['agentteams.workflow'];
        if (!isWorkflowPayload(workflow)) continue;
        // Deduplicate by event_id so a workflow seen by several sync batches
        // (e.g. the m.replace revisions of the same run) only upserts once.
        if (markEventSeen(event.event_id)) continue;

        useTaskStore.getState().upsertTask(
          {
            runId: workflow.runId || workflow.run_id || event.event_id,
            title: workflow.title || workflow.name || '未命名任务',
            status: workflow.status || 'unknown',
            roomId: rid,
            senderMatrixUserId: event.sender || '',
            subagents: Array.isArray(workflow.subagents) ? workflow.subagents : [],
            steps: Array.isArray(workflow.steps) ? workflow.steps : [],
            createdAt: event.origin_server_ts,
          },
          event.origin_server_ts ?? undefined,
        );
      }
    };

    /** One-shot historical loader: walk joined rooms, page through recent messages. */
    const loadHistorical = async () => {
      if (cancelled) return;
      try {
        const previousRooms = new Set(Object.values(useHitlInboxStore.getState().confirmations).map((item) => item.roomId));
        const roomsResp = await matrixApi.getJoinedRooms(homeserver, accessToken);
        if (cancelled) return;
        for (const id of roomsResp.joined_rooms) previousRooms.delete(id);
        if (previousRooms.size) expireRoomConfirmations(previousRooms);
        // Limit to 10 most recent rooms to keep startup snappy
        const rooms = roomsResp.joined_rooms.slice(0, 10);
        await Promise.all(
          rooms.map(async (rid) => {
            if (cancelled) return;
            try {
              const msgs = await matrixApi.getRoomMessages(homeserver, accessToken, rid, { dir: 'b', limit: 30 });
              if (cancelled) return;
              ingestWorkflowEvents(rid, msgs.chunk as Parameters<typeof ingestWorkflowEvents>[1]);
              ingestHitlTimelineEvents(rid, msgs.chunk as MatrixEvent[], userId ?? '');
              expireDeletedRoom(rid);
            } catch {
              /* room might be read-restricted or have no messages — skip */
            }
          }),
        );
        // 房间名/成员数补采：对全部已加入房间（无数量上限）。房间名是未归类
        // 房间（项目群、admin-manager DM）在侧栏出现的前提；成员数驱动
        // 群组/私聊分类。已带两者的房间会被 probeRoomNames 跳过。
        probeRoomNames(roomsResp.joined_rooms);
        // Track the queued probe chain so the historical pass only resolves
        // once the backfill settled (and a cancelled effect stops early).
        await nameProbeChain;
      } catch {
        /* getJoinedRooms may fail if Matrix is unreachable — sync loop will keep trying */
      }
    };

    /** Process ephemeral typing + read receipt events for one room. */
    const ingestEphemeral = (
      rid: string,
      events: Array<{ type: string; content?: Record<string, unknown> }>,
    ) => {
      for (const event of events) {
        if (event.type === 'm.typing') {
          const typingUserIds = (event.content?.user_ids as string[]) || [];
          const users = typingUserIds.map((uid) => ({
            userId: uid,
            displayName: uid.startsWith('@') ? uid.split(':')[0].slice(1) : uid,
          }));
          useTypingStore.getState().setTypingUsers(rid, users);
        } else if (event.type === 'm.receipt') {
          const content = (event.content ?? {}) as Record<
            string,
            Record<string, Record<string, { ts?: number; thread_id?: string }> | undefined>
          >;
          const existing = useReceiptStore.getState().receipts[rid] ?? {};
          const next = { ...existing };
          for (const [eventId, relations] of Object.entries(content)) {
            const readBy = relations?.['m.read'];
            if (!readBy) continue;
            for (const [uId, info] of Object.entries(readBy)) {
              const receiptKey = info.thread_id ? `${uId}|${info.thread_id}` : uId;
              next[receiptKey] = {
                eventId,
                ts: typeof info?.ts === 'number' ? info.ts : Date.now(),
                threadId: info.thread_id,
              };
              // Receipt ts is when it was sent, not the position it covers.
              void queryClient.fetchQuery({
                queryKey: ['matrix-event', homeserver, userId, rid, eventId],
                queryFn: () => matrixApi.getRoomEvent(homeserver, accessToken, rid, eventId),
                staleTime: Infinity,
              }).then((target) => {
                if (cancelled || isStale()) return;
                const current = useReceiptStore.getState().receipts[rid] ?? {};
                if (current[receiptKey]?.eventId !== eventId) return;
                if (receiptKey === userId && Number.isFinite(target.origin_server_ts)) {
                  useRoomMetaStore.getState().setRoomMeta(rid, { mentionReadTs: target.origin_server_ts });
                }
                useReceiptStore.getState().setRoomReceipts(rid, {
                  ...current,
                  [receiptKey]: { ...current[receiptKey], eventTimestamp: target.origin_server_ts },
                });
              }).catch(() => { /* An unresolved position never proves read. */ });
            }
          }
          useReceiptStore.getState().setRoomReceipts(rid, next);
        }
      }
    };

    /** True when the event is a thread reply (m.thread relation). */
    const isThreadReply = (e: { content?: Record<string, unknown> }): boolean =>
      (e.content?.['m.relates_to'] as { rel_type?: string } | undefined)?.rel_type ===
      'm.thread';

    /** Update sidebar meta (last message ts/preview + unread counts) for one room. */
    const ingestRoomMeta = (
      rid: string,
      roomData: MatrixJoinedRoom,
    ) => {
      const timelineEvents = roomData.timeline?.events || [];
      const unread = roomData.unread_notifications;
      const assistantRuns = assistantControlRunIds(timelineEvents, rid);
      let lastEvent: (typeof timelineEvents)[number] | undefined;
      for (const event of timelineEvents) {
        if (event.type === SESSION_RECEIPT_TYPE || event.type === GROUP_CONTROL_ACK) continue;
        if (isAssistantControlEvent(event) || isAssistantProgressEvent(event, assistantRuns)) continue;
        if (typeof event.origin_server_ts !== 'number') continue;
        if (!lastEvent || event.origin_server_ts >= (lastEvent.origin_server_ts ?? 0)) {
          lastEvent = event;
        }
      }
      const metaPartial: Partial<Omit<RoomMeta, 'updatedAt'>> = {};
      if (typeof lastEvent?.origin_server_ts === 'number') {
        metaPartial.lastMessageTs = lastEvent.origin_server_ts;
        const preview = extractMessagePreview(lastEvent);
        if (preview) metaPartial.lastMessagePreview = preview;
      }
      const marker = roomData.account_data?.events?.find(event => event.type === 'm.fully_read')?.content.event_id;
      if (typeof marker === 'string' && marker) {
        queryClient.setQueryData(['matrix-read-marker', rid], { event_id: marker });
        // Other devices can advance the marker in an incremental sync without
        // repeating the message. Resolve it only for rooms with outstanding alerts.
        if ((unread?.highlight_count ?? useRoomMetaStore.getState().meta[rid]?.unreadHighlightCount ?? 0) > 0 &&
            !timelineEvents.some(event => event.event_id === marker)) {
          void queryClient.fetchQuery({
            queryKey: ['matrix-event', homeserver, userId, rid, marker],
            queryFn: () => matrixApi.getRoomEvent(homeserver, accessToken, rid, marker),
            staleTime: Infinity,
          }).then(target => {
            if (cancelled || isStale() || !Number.isFinite(target.origin_server_ts)) return;
            useRoomMetaStore.getState().setRoomMeta(rid, { mentionReadTs: target.origin_server_ts });
          }).catch(() => { /* Keep the alert until we can confirm the position. */ });
        }
      }
      const ownReceipt = userId ? useReceiptStore.getState().receipts[rid]?.[userId]?.eventId : undefined;
      for (const event of timelineEvents) {
        if (event.type === 'm.room.message' && event.sender === userId) {
          metaPartial.lastSentTs = Math.max(metaPartial.lastSentTs ?? 0, event.origin_server_ts);
        }
        if (mentionsUser(event, userId ?? '')) {
          metaPartial.lastMentionTs = Math.max(metaPartial.lastMentionTs ?? 0, event.origin_server_ts);
        }
        if (event.event_id && (event.event_id === marker || event.event_id === ownReceipt)) {
          metaPartial.mentionReadTs = Math.max(metaPartial.mentionReadTs ?? 0, event.origin_server_ts);
        }
      }
      if (unread) {
        metaPartial.unreadCount = unread.notification_count;
        metaPartial.unreadHighlightCount = unread.highlight_count;
      }
      // 12.15：成员数（sync summary）——群组/私聊分类用；缺省时由
      // loadHistorical 的 state 计数补齐。
      const summaryCount = Number(roomData.summary?.['m.joined_member_count']);
      if (Number.isFinite(summaryCount) && summaryCount > 0) {
        metaPartial.memberCount = summaryCount;
      }
      // /sync state precedes the timeline, which can include a later rename.
      for (const se of [...(roomData.state?.events ?? []), ...timelineEvents]) {
        if (se.type === 'm.room.name' && typeof se.content?.name === 'string') {
          metaPartial.roomName = se.content.name.trim();
        }
      }
      if (Object.keys(metaPartial).length > 0) {
        useRoomMetaStore.getState().setRoomMeta(rid, metaPartial);
      }
    };

    /** F-4 / 需求 4.1-4.3: ingest `rooms.invite` from a /sync response.
     *  The Matrix spec guarantees invite keys are `!room:hs` room IDs (not
     *  aliases) but our join proxy still accepts both, so we pass through
     *  whatever the homeserver sent. Sender + best-effort room name come
     *  from `invite_state.events`; we look for the canonical m.room.member
     *  (membership=invite) and the optional m.room.name state event. */
    const ingestInvites = (invited: Record<string, { invite_state?: { events?: MatrixEvent[] } }> | undefined) => {
      if (!invited) return;
      for (const [roomId, snap] of Object.entries(invited)) {
        let sender = '';
        let roomName: string | undefined;
        let originTs: number | undefined;
        for (const ev of snap.invite_state?.events ?? []) {
          if (ev.sender && !sender) sender = ev.sender;
          if (ev.type === 'm.room.name' && typeof ev.content?.name === 'string') {
            const nm = ev.content.name.trim();
            if (nm) roomName = nm;
          }
          if (typeof ev.origin_server_ts === 'number') {
            originTs = Math.max(originTs ?? 0, ev.origin_server_ts);
          }
        }
        if (!sender) continue; // malformed invite — skip
        useInviteStore.getState().upsertInvite({ roomId, sender, roomName, originTs });
      }
    };

    const poll = async () => {
      // Stale/cancelled: this effect instance is dead — never reschedule.
      if (cancelled || isStale()) return;
      // Busy: a previous long-poll is still in flight (its finally will clear
      // the flag) — reschedule so the loop keeps breathing instead of dying.
      if (busy) {
        timeoutId = setTimeout(poll, retryDelay);
        return;
      }
      busy = true;
      let nextPollDelay = 50;
      try {
        const resp = await matrixApi.sync(
          homeserver,
          accessToken,
          syncToken,
          25000,
          filterRejected ? undefined : SYNC_FILTER,
        );
        if (cancelled || isStale()) return;
        const live = Boolean(syncToken);
        syncToken = resp.next_batch;
        retryDelay = 1000;

        let maxEventTs = 0;
        let resourcesChanged = Object.keys(resp.rooms?.leave ?? {}).length > 0;
        const joinedRooms = resp.rooms?.join;
        if (joinedRooms) {
          for (const [rid, roomData] of Object.entries(joinedRooms)) {
            const receiptEvents = roomData.timeline?.events ?? [];
            for (const event of receiptEvents) {
              const target = sessionReceiptTarget(event);
              if (!target) continue;
              const key = messageReadStatusKey(homeserver, userId, rid, target);
              queryClient.setQueryData<MatrixEvent[]>(key, (previous = []) =>
                previous.some((e) => e.event_id === event.event_id) ? previous : [...previous, event]);
              void queryClient.invalidateQueries({ queryKey: key });
            }
            if (roomData.timeline) {
              roomData.timeline = { ...roomData.timeline, events: receiptEvents.filter((event) => event.type !== SESSION_RECEIPT_TYPE) };
            }
            const stateEvents = [...(roomData.state?.events ?? []), ...(roomData.timeline?.events ?? [])];
            // Lazy-loaded sync may report only the count when workers join a task room.
            const joined = roomData.summary?.['m.joined_member_count'];
            if (stateEvents.some(event => event.type === 'm.room.member') ||
                (joined !== undefined && joined !== useRoomMetaStore.getState().meta[rid]?.memberCount)) {
              void queryClient.invalidateQueries({ queryKey: ['matrix-members', rid] });
            }
            if (stateEvents.some((event) => event.type === 'm.room.member' && event.state_key === userId)) {
              void queryClient.invalidateQueries({ queryKey: ['matrix-state', rid] });
            }
            if (!seenJoinedRooms.has(rid) || stateEvents.some((event) => event.type === 'room.meta')) {
              resourcesChanged = true;
            }
            const taskRoom = stateEvents.filter(event => event.type === 'room.meta' && event.state_key === '').at(-1);
            const accessChanged = stateEvents.some(event =>
              event.type === 'm.room.member' || event.type === 'm.room.power_levels');
            const reviewMeta = taskRoom?.content ?? reviewStates.get(rid)?.meta;
            if (reviewMeta && (taskRoom || accessChanged)) {
              void refreshReviewAudience(rid, reviewMeta, accessChanged);
            }
            seenJoinedRooms.add(rid);
            ingestEphemeral(rid, (roomData.ephemeral?.events || []) as Parameters<typeof ingestEphemeral>[1]);
            ingestWorkflowEvents(rid, (roomData.timeline?.events || []) as Parameters<typeof ingestWorkflowEvents>[1]);
            ingestHitlTimelineEvents(
              rid,
              (roomData.timeline?.events || []) as MatrixEvent[],
              userId ?? '',
            );
            ingestRoomMeta(rid, roomData);
            expireDeletedRoom(rid);
            // Backfill room name / member count for rooms the one-shot sweep
            // never saw (invite accepted this session, joined after the sweep).
            // probeRoomNames de-dupes per session, so this is a no-op for
            // rooms already covered.
            probeRoomNames([rid]);

            // F-4: the invite snapshot is keyed by roomId and a single
            // roomId can't be in both `invite` and `join` simultaneously
            // (Client-Server spec); the homeserver drops an invite once we
            // accept it, but we drop our cached entry eagerly here so the
            // inbox count goes down the moment the operator clicks accept.
            useInviteStore.getState().dropByRoomId(rid);

            // Element-style realtime: merge timeline events into the message
            // cache of EVERY room that has one (open or recently visited),
            // not only the active room. Events for rooms without a cache are
            // buffered and replayed by the message queryFn when the room is
            // opened — dedupe by event_id makes both paths idempotent, so
            // nothing is dropped and nothing double-renders.
            const timelineEvents = (roomData.timeline?.events || []) as MatrixEvent[];
            ingestAssistantReminders(rid, timelineEvents, userId ?? '', live, useRoomMetaStore.getState().meta[rid]?.mentionReadTs);
            if (timelineEvents.length > 0) {
              for (const ev of timelineEvents) {
                if (typeof ev.origin_server_ts === 'number' && ev.origin_server_ts > maxEventTs) {
                  maxEventTs = ev.origin_server_ts;
                }
              }
              if (queryClient.getQueryData(matrixMessageKey(rid))) {
                mergeTimelineEvents(queryClient, rid, timelineEvents, userId ?? '');
              } else {
                bufferSyncEvents(rid, timelineEvents);
              }
              // Thread replies paginate in their own view — invalidate the
              // room's thread queries (only active ones refetch).
              if (timelineEvents.some(isThreadReply)) {
                queryClient.invalidateQueries({ queryKey: ['matrix-thread', rid] });
              }
            }
          }
        }
        if (resourcesChanged) {
          void queryClient.invalidateQueries({ queryKey: ['chat-room-access'] });
          for (const key of ['agentteams-teams', 'agentteams-workers', 'agentteams-humans']) {
            void queryClient.invalidateQueries({ queryKey: [key] });
          }
        }
        recordSyncSuccess(maxEventTs);

        // F-4 / 需求 4.1: ingest new invites after the join loop so the
        // roomId set in `rooms.invite` is always the most recent snapshot.
        ingestInvites(resp.rooms?.invite);

        // F-4 / 需求 4.3: a `rooms.leave` entry for a room we never joined
        // (the operator explicitly rejected or the inviter revoked the
        // invitation) clears our cached invite entry. Joined rooms that the
        // operator leaves are handled by `forgetRoom` elsewhere — we don't
        // re-drop invites for those here.
        const leftKeys = Object.keys(resp.rooms?.leave ?? {});
        if (leftKeys.length > 0) {
          expireRoomConfirmations(new Set(leftKeys));
          const inviteState = useInviteStore.getState();
          for (const rid of leftKeys) {
            void roomHistory(historyKey(useMatrixStore.getState(), rid), null);
            seenJoinedRooms.delete(rid);
            reviewStates.delete(rid);
            void queryClient.invalidateQueries({ queryKey: ['matrix-state', rid] });
            // The cache hit is gated on the room not being a join we just
            // received in this same response — already covered above.
            inviteState.dropByRoomId(rid);
          }
        }
      } catch (err) {
        // A sync failure is expected on network flaps — back off and retry
        // (max 5s). If the homeserver rejected our custom filter, fall back to
        // an unfiltered sync once and log it.
        recordSyncFailure(err instanceof Error ? err.message : String(err));
        if (!filterRejected && (err as { errcode?: string })?.errcode === 'M_UNKNOWN') {
          filterRejected = true;
          console.warn('Matrix sync filter rejected by homeserver; falling back to unfiltered sync');
          retryDelay = 1000;
        } else {
          retryDelay = Math.min(retryDelay * 2, 5000);
        }
        nextPollDelay = retryDelay;
      } finally {
        busy = false;
      }

      if (!cancelled && !isStale()) {
        timeoutId = setTimeout(poll, nextPollDelay);
      }
    };

    // Kick off the historical load in parallel with the live sync.
    void loadHistorical();
    // Small initial delay so the first sync starts after mount settles.
    timeoutId = setTimeout(poll, 500);

    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
      useHitlInboxStore.getState().clearConfirmations();
    };
  }, [homeserver, accessToken, isLoggedIn, userId, queryClient]);
}
