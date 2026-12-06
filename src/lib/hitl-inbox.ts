import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { normalizeToBlocks } from '@/lib/a2ui/normalize';
import { recordHitlAudit } from '@/lib/hitl-audit';
import type { MatrixEvent } from '@/lib/matrix-api';
import { parseRuntimeApproval, RUNTIME_APPROVAL_KEY } from './runtime-approval';
import { APPROVAL_FEEDBACK_MARKER } from './approval-feedback';
import { questionReceipts } from './runtime-hitl';
import { $t } from '@/lib/i18n';

export interface HitlConfirmation {
  id: string;
  roomId: string;
  eventId: string;
  sender: string;
  toolName: string;
  triggeredBy?: string;
  parameters?: string;
  approveReply: string;
  rejectReply: string;
  /** v2 intervention question (F2.1): present = intervention entry (not a binary tool approval). */
  question?: string;
  /** #235: runtime risk level (CRITICAL/HIGH/MEDIUM/LOW/INFO). */
  severity?: string;
  /** #235: risk details (findings summary). */
  riskDetails?: string;
  /** #235: runtime request ID (binding target of `/approval approve <id>`). */
  requestId?: string;
  runtimeApproval?: boolean;
  awaitsReceipt?: boolean;
  contextId?: string;
  expiresAt?: number;
  timestamp: number;
}

export interface HitlResolution {
  id: string;
  status: 'submitted' | 'answered' | 'expired';
  actor?: string;
  timestamp: number;
  answer?: string;
}

export interface PendingProjectKey {
  id: string;
  team?: string;
}

interface HitlInboxState {
  confirmations: Record<string, HitlConfirmation>;
  resolutions: Record<string, HitlResolution>;
  pendingChatRoomId: string | null;
  pendingProjectKey: PendingProjectKey | null;
  /** Atomically reads and clears the pending chat room deep-link. */
  takePendingChatRoomId: () => string | null;
  /** Atomically reads and clears the pending project deep-link. */
  takePendingProjectKey: () => PendingProjectKey | null;
  upsertConfirmation: (_item: HitlConfirmation) => void;
  dropConfirmation: (_id: string) => void;
  resolveConfirmation: (_id: string, _actor?: string, _answer?: string) => void;
  submitConfirmation: (_id: string, _actor?: string, _answer?: string) => void;
  expireConfirmation: (_id: string, _actor?: string) => void;
  dropByEventId: (_roomId: string, _eventId: string) => void;
  resolveRoomReply: (
    _roomId: string,
    _sender: string,
    _body: string,
    _currentUserId: string,
    _relatedEventId?: string,
  ) => void;
  setPendingChatRoomId: (_roomId: string | null) => void;
  setPendingProjectKey: (_key: PendingProjectKey | null) => void;
  clearConfirmations: () => void;
}

/**
 * Cap on resolved records. `resolutions` is only used to dedupe "I have already handled this id",
 * so old entries dropping out loses the user nothing, and it keeps a cap.
 *
 * Pending items (`confirmations`) are **no longer truncated** (proposal v3 C-4): previously, beyond 50 the oldest were
 * silently deleted by timestamp, and after a refresh nobody knew how many were missing; deleting one intervention means the task
 * stays blocked forever. Large volume is handled by UI collapsing ("N more older pending items").
 */
const MAX_RESOLUTIONS = 50;

function runtimeReceiptKey(room: string, sender: string, request: string, context?: string): string {
  return `runtime:${JSON.stringify([room, sender, request, context ?? null])}`;
}

function applyResolution(
  state: Pick<HitlInboxState, 'confirmations' | 'resolutions'>,
  resolution: HitlResolution,
): Pick<HitlInboxState, 'confirmations' | 'resolutions'> {
  const confirmations = { ...state.confirmations };
  if (resolution.status !== 'submitted') delete confirmations[resolution.id];
  if (state.resolutions[resolution.id] && state.resolutions[resolution.id].status !== 'submitted') {
    return { confirmations, resolutions: state.resolutions };
  }

  const resolutions = { ...state.resolutions, [resolution.id]: resolution };
  const ids = Object.keys(resolutions);
  if (ids.length > MAX_RESOLUTIONS) {
    const sorted = ids.sort((a, b) => resolutions[a].timestamp - resolutions[b].timestamp);
    for (const id of sorted.slice(0, ids.length - MAX_RESOLUTIONS)) {
      delete resolutions[id];
    }
  }
  return { confirmations, resolutions };
}

export const useHitlInboxStore = create<HitlInboxState>()(
  persist(
    (set, get) => ({
  confirmations: {},
  resolutions: {},
  pendingChatRoomId: null,
  pendingProjectKey: null,

  upsertConfirmation: (item) =>
    set((state) => {
      if (state.resolutions[item.id]?.status !== undefined && state.resolutions[item.id]?.status !== 'submitted') return state;
      if (item.runtimeApproval && item.requestId) {
        const receipt = state.resolutions[runtimeReceiptKey(item.roomId, item.sender, item.requestId, item.contextId)];
        if (receipt) return applyResolution(state, { ...receipt, id: item.id });
      }
      if (item.awaitsReceipt && item.requestId) {
        const receipt = state.resolutions[`question:${runtimeReceiptKey(item.roomId, item.sender, item.requestId)}`];
        if (receipt) return applyResolution(state, { ...receipt, id: item.id });
      }
      const isNew = !(item.id in state.confirmations);
      // hitl.request audit (F2.4): report once only for new entries (m.replace revisions
      // upsert silently and are not counted again in the audit).
      if (isNew) {
        recordHitlAudit({
          action: 'request',
          confirmationId: item.id,
          roomId: item.roomId,
          toolName: item.toolName,
          question: item.question,
          actor: item.sender,
        });
      }
      const next = { ...state.confirmations, [item.id]: item };
      // Deliberately not truncated: pending items leave only by being answered or expiring, never silently dropped because the list is long (C-4).
      return { confirmations: next };
    }),

  dropConfirmation: (id) =>
    set((state) => {
      if (!(id in state.confirmations)) return state;
      const next = { ...state.confirmations };
      delete next[id];
      return { confirmations: next };
    }),

  submitConfirmation: (id, actor, answer) =>
    set((state) => applyResolution(state, {
      id, status: 'submitted', timestamp: Date.now(), actor, answer,
    })),

  resolveConfirmation: (id, actor, answer) =>
    set((state) =>
      applyResolution(state, {
        id,
        status: 'answered',
        timestamp: Date.now(),
        ...(actor !== undefined ? { actor } : {}),
        ...(answer !== undefined ? { answer } : {}),
      }),
    ),

  expireConfirmation: (id, actor) =>
    set((state) =>
      applyResolution(state, {
        id,
        status: 'expired',
        timestamp: Date.now(),
        ...(actor !== undefined ? { actor } : {}),
      }),
    ),

  dropByEventId: (roomId, eventId) =>
    set((state) => {
      const match = Object.values(state.confirmations).find(
        (item) => item.roomId === roomId && item.eventId === eventId,
      );
      if (!match) return state;
      const next = { ...state.confirmations };
      delete next[match.id];
      return { confirmations: next };
    }),

  resolveRoomReply: (roomId, sender, body, currentUserId, relatedEventId) => {
    if (sender !== currentUserId) return;
    if (stripLeadingMentions(body).startsWith(APPROVAL_FEEDBACK_MARKER)) {
      if (!relatedEventId) return;
      const linked = Object.values(get().confirmations).find(item => item.roomId === roomId && item.eventId === relatedEventId);
      if (!linked || linked.requestId) return;
      get().resolveConfirmation(linked.id, sender, body);
      if (linked.id !== relatedEventId) get().resolveConfirmation(relatedEventId, sender, body);
      return;
    }
    const kind = hitlResolutionKind(body);
    if (!kind) return;

    const pending = Object.values(get().confirmations).filter((item) => item.roomId === roomId);
    const explicit = stripLeadingMentions(body).match(/^\/(?:(?:approval|agentteams-approval)\s+(?:approve|deny|cancel)|approve|reject)\s+([\w.:-]+)(?:\s|$)/i)?.[1];
    if (explicit) {
      const rawContext = stripLeadingMentions(body).match(/^\/(?:agentteams-approval\s+(?:approve|deny)|approve|reject)\s+[\w.:-]+\s+([\w.:-]+)$/i)?.[1];
      const context = rawContext === 'allow-once' || rawContext === 'deny' ? undefined : rawContext;
      const matches = pending.filter((item) => item.requestId === explicit
        && (!context || item.contextId === context)
        && (!relatedEventId || item.eventId === relatedEventId)
        && (!body.trim().startsWith('@') || body.includes(item.sender) || body.includes(`@${item.sender.slice(1).split(':')[0]} `)));
      if (matches.length === 1) {
        const target = matches[0];
        if (target.runtimeApproval || target.awaitsReceipt) get().submitConfirmation(target.id, sender, body);
        else get().resolveConfirmation(target.id, sender, body);
      }
      return;
    }
    if (relatedEventId) {
      const linked = pending.find((item) => item.eventId === relatedEventId);
      if (linked) {
        if (linked.runtimeApproval || linked.awaitsReceipt) get().submitConfirmation(linked.id, sender, body);
        else get().resolveConfirmation(linked.id, sender, body);
      }
      // When a card is explicitly pointed at, do not guess other cards: the target may already have been handled locally.
      return;
    }

    // An intervention reply only matches intervention entries carrying a question; verdicts such as /approve match
    // tool confirmations first. Fall back to all pending items only when no same-kind entry exists (single pending item case).
    const sameKind = pending.filter((item) => !item.runtimeApproval && (kind === 'intervention' ? item.question : !item.question));
    if (kind === 'intervention' && sameKind.length === 0) return;
    if (APPROVAL_COMMAND_RE.test(stripLeadingMentions(body))) return;
    const pool = sameKind.length > 0 ? sameKind : pending.filter((item) => !item.runtimeApproval);
    const target = pool.sort((a, b) => a.timestamp - b.timestamp)[0];
    if (target) {
      if (target.awaitsReceipt) get().submitConfirmation(target.id, sender, body);
      else get().resolveConfirmation(target.id, sender, body);
    }
  },

  setPendingChatRoomId: (roomId) => set({ pendingChatRoomId: roomId }),
  setPendingProjectKey: (key) => set({ pendingProjectKey: key }),
  takePendingChatRoomId: (): string | null => {
    const current = useHitlInboxStore.getState().pendingChatRoomId;
    if (current) {
      useHitlInboxStore.setState({ pendingChatRoomId: null });
    }
    return current;
  },
  takePendingProjectKey: (): PendingProjectKey | null => {
    const current = useHitlInboxStore.getState().pendingProjectKey;
    if (current) {
      useHitlInboxStore.setState({ pendingProjectKey: null });
    }
    return current;
  },
  clearConfirmations: () => set({ confirmations: {}, resolutions: {} }),
    }),
    {
      name: 'agentteams-hitl-inbox',
      version: 1,
      // Persist only the pending and resolved sets. The two deep-link pointers (pendingChatRoomId /
      // pendingProjectKey) are one-shot navigation commands; reapplying them after refresh would bounce the user back to
      // the previous room; rooms are rebuilt by the Matrix side, no cold start needed here.
      // Side effects (recordHitlAudit) also do not rerun on rehydrate, because they live in
      // upsertConfirmation, and rehydrate does not go through actions.
      partialize: (state) => ({
        confirmations: state.confirmations,
        resolutions: state.resolutions,
      }),
    },
  ),
);

export function selectConfirmationList(
  confirmations: Record<string, HitlConfirmation>,
): HitlConfirmation[] {
  return Object.values(confirmations).sort((a, b) => b.timestamp - a.timestamp);
}

/** Unified basis for "waiting on me" items (C-1): the parts sum to total; use it anywhere a total is shown. */
export interface PendingTally {
  /** Intervention requests carrying a question. */
  interventions: number;
  /** Tool approvals (confirmations without a question). */
  approvals: number;
  /** Matrix invites awaiting acceptance. */
  invites: number;
  /** Number of rooms with unread @-mentions of me. */
  mentionRooms: number;
  total: number;
}

/**
 * Pure-function "waiting on me" count: takes the raw maps of three stores, outputs the parts and total.
 * Components should use `usePendingTally()` (`src/hooks/use-pending-tally.ts`).
 */
export function selectPendingTally(
  confirmations: Record<string, HitlConfirmation>,
  invites: Record<string, unknown>,
  roomMeta: Record<string, { unreadHighlightCount?: number }>,
): PendingTally {
  let interventions = 0;
  let approvals = 0;
  for (const item of Object.values(confirmations)) {
    if (item.question) interventions += 1;
    else approvals += 1;
  }
  const inviteCount = Object.keys(invites).length;
  const mentionRooms = Object.values(roomMeta).filter(
    (m) => (m.unreadHighlightCount ?? 0) > 0,
  ).length;
  return {
    interventions,
    approvals,
    invites: inviteCount,
    mentionRooms,
    total: interventions + approvals + inviteCount + mentionRooms,
  };
}

/**
 * Multilingual approve/reject keywords (case-insensitive; see FUNC-07).
 * Exact match on the whole message, so mentioning "approve" in body text is not mistaken for a verdict.
 */
const APPROVE_KEYWORDS = new Set(['/approve', 'approve', 'approved', '同意', '批准', '允许']);
const REJECT_KEYWORDS = new Set(['/deny', 'deny', 'denied', '/reject', 'reject', 'rejected', '拒绝', '驳回', '不允许']);

const INTERVENTION_REPLY_MARKER = '【干预答复】';

/**
 * QwenPaw tool guardrail command family (#235): `/approval approve [id]`,
 * `/approval deny [id] [reason]`、`/approval cancel <id>`。
 * Slash commands are a prefix of the whole message, matched by prefix (deny may have a reason suffix);
 * queries such as `/approval list` are not verdicts and do not match.
 */
const APPROVAL_COMMAND_RE = /^\/approval\s+(approve|deny|cancel)\b/i;

/**
 * Replies in Worker/team rooms are automatically prefixed with `@worker` (see confirmation-reply),
 * so strip the leading @-mention before judging, or neither `/approve` nor intervention replies would match.
 */
export function stripLeadingMentions(body: string): string {
  let text = body.trim();
  const mention = /^@[^\s:]+(?::[^\s]+)?\s*/;
  while (mention.test(text)) {
    text = text.replace(mention, '');
  }
  return text;
}

export type HitlResolutionKind = 'intervention' | 'verdict';

export function hitlResolutionKind(body: string): HitlResolutionKind | null {
  const text = stripLeadingMentions(body).toLowerCase();
  if (text.startsWith(INTERVENTION_REPLY_MARKER)) return 'intervention';
  if (APPROVE_KEYWORDS.has(text) || REJECT_KEYWORDS.has(text)) return 'verdict';
  // /approval command family: cancel also takes the request out of pending (the runtime voids it by id),
  // so it counts as a verdict like approve/reject, and the sameKind pool resolves the matching tool approval card.
  if (APPROVAL_COMMAND_RE.test(text)) return 'verdict';
  if (/^\/agentteams-approval (approve|deny) [\w.-]+ [\w.-]+$/.test(text)) return 'verdict';
  if (/^\/(?:approve|reject)\s+[\w.:-]+(?:\s+[\w.:-]+)?$/.test(text)) return 'verdict';
  return null;
}

export function isHitlResolutionReply(body: string): boolean {
  return hitlResolutionKind(body) !== null;
}

export function resolveEventContent(event: MatrixEvent): Record<string, unknown> {
  const raw = (event.content ?? {}) as Record<string, unknown>;
  const relatesTo = raw['m.relates_to'] as { rel_type?: string } | undefined;
  if (relatesTo?.rel_type === 'm.replace') {
    const newContent = raw['m.new_content'] as Record<string, unknown> | undefined;
    if (newContent && typeof newContent === 'object') {
      return { ...raw, ...newContent };
    }
  }
  return raw;
}

export function rootEventIdOf(event: MatrixEvent): string {
  const relatesTo = event.content?.['m.relates_to'] as { rel_type?: string; event_id?: string } | undefined;
  if (relatesTo?.rel_type === 'm.replace' && typeof relatesTo.event_id === 'string' && relatesTo.event_id) {
    return relatesTo.event_id;
  }
  return event.event_id;
}

/**
 * The card event a reply message explicitly points to: standard reply (m.in_reply_to) or reference
 * (m.reference). m.thread is a structural relation (all thread replies point to the root)
 * and cannot be taken as evidence of "replied to the root card".
 */
export function relatedEventIdOf(event: MatrixEvent): string | undefined {
  const relatesTo = event.content?.['m.relates_to'] as
    | { rel_type?: string; event_id?: string; 'm.in_reply_to'?: { event_id?: string } }
    | undefined;
  const inReplyTo = relatesTo?.['m.in_reply_to']?.event_id;
  if (typeof inReplyTo === 'string' && inReplyTo) return inReplyTo;
  if (
    relatesTo?.rel_type === 'm.reference' &&
    typeof relatesTo.event_id === 'string' &&
    relatesTo.event_id
  ) {
    return relatesTo.event_id;
  }
  return undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

export function extractConfirmationFromEvent(
  event: MatrixEvent,
  roomId: string,
  currentUserId?: string,
): HitlConfirmation | null {
  if (event.type !== 'm.room.message') return null;
  const content = resolveEventContent(event);
  const body = typeof content.body === 'string' ? content.body : '';
  const formattedBody = typeof content.formatted_body === 'string' ? content.formatted_body : undefined;

  const blocks = normalizeToBlocks({
    body,
    formattedBody,
    content,
    isStreaming: false,
    isMine: event.sender === currentUserId,
  });
  const confirmation = blocks.find((block) => block.type === 'confirmation');
  if (!confirmation) return null;

  const payload = (confirmation.payload ?? {}) as Record<string, unknown>;
  const toolName = asString(payload.toolName) ?? asString(payload.tool_name) ?? $t('lib.hitl-inbox.extractConfirmationFromEvent.1');
  // #235: QwenPaw channel approvals (text template) carry requestId; v1 structured blocks use
  // confirmation_id. Both are runtime request identifiers that can be "bound exactly".
  const confirmationId = asString(payload.confirmation_id) ?? asString(payload.requestId);
  const eventId = rootEventIdOf(event);
  const question =
    asString(payload.question) ??
    (Array.isArray(payload.questions)
      ? asString((payload.questions[0] as Record<string, unknown> | undefined)?.question)
      : undefined);

  return {
    id: payload.runtimeApproval === true ? eventId : confirmationId ?? `${roomId}:${eventId}`,
    roomId,
    eventId,
    sender: event.sender,
    toolName,
    triggeredBy: asString(payload.triggeredBy),
    parameters: asString(payload.parameters),
    approveReply: asString(payload.approveReply) ?? '/approve',
    rejectReply: asString(payload.rejectReply) ?? '拒绝',
    ...(question ? { question } : {}),
    ...(asString(payload.severity) ? { severity: asString(payload.severity) } : {}),
    ...(asString(payload.riskDetails) ?? asString(payload.risk_details)
      ? { riskDetails: asString(payload.riskDetails) ?? asString(payload.risk_details) }
      : {}),
    ...(confirmationId ? { requestId: confirmationId } : {}),
    ...(payload.runtimeApproval === true ? { runtimeApproval: true } : {}),
    ...(payload.reply_format === 'com.agentteams.answer' ? { awaitsReceipt: true } : {}),
    ...(asString(payload.contextId) ? { contextId: asString(payload.contextId) } : {}),
    timestamp: event.origin_server_ts,
    ...(typeof payload.expiresAt === 'number' ? { expiresAt: payload.expiresAt } : typeof payload.expires_at === 'number' ? { expiresAt: payload.expires_at } : {}),
  };
}

export function ingestHitlTimelineEvents(
  roomId: string,
  events: MatrixEvent[],
  currentUserId: string,
): void {
  const store = useHitlInboxStore.getState();
  const ordered = [...events].sort((a, b) => a.origin_server_ts - b.origin_server_ts);
  for (const event of ordered) {
    if (event.type !== 'm.room.message') continue;
    const content = resolveEventContent(event);
    const answer = content['com.agentteams.answer'] as Record<string, unknown> | undefined;
    if (event.sender === currentUserId && answer && typeof answer.confirmation_id === 'string' && typeof answer.agent_id === 'string') {
      for (const item of Object.values(useHitlInboxStore.getState().confirmations)) {
        if (item.roomId !== roomId || item.sender !== answer.agent_id || item.requestId !== answer.confirmation_id
          || (item.runtimeApproval && item.contextId !== answer.context_id)) continue;
        store.submitConfirmation(item.id, event.sender, typeof answer.answer === 'string' ? answer.answer : undefined);
      }
      continue;
    }
    const receipts = event.sender !== currentUserId ? questionReceipts(content) : [];
    if (receipts.length) {
      for (const receipt of receipts) {
        const key = `question:${runtimeReceiptKey(roomId, event.sender, receipt.id)}`;
        if (receipt.status === 'expired') store.expireConfirmation(key, event.sender);
        else store.resolveConfirmation(key, event.sender, receipt.status);
        for (const item of Object.values(useHitlInboxStore.getState().confirmations)) {
          if (!item.awaitsReceipt || item.roomId !== roomId || item.sender !== event.sender || item.requestId !== receipt.id) continue;
          if (receipt.status === 'expired') store.expireConfirmation(item.id, event.sender);
          else store.resolveConfirmation(item.id, event.sender, receipt.status);
        }
      }
      continue;
    }
    const approval = event.sender !== currentUserId && parseRuntimeApproval(content[RUNTIME_APPROVAL_KEY]);
    if (approval && approval.status !== 'pending') {
      // Initial sync can deliver a receipt before history pagination loads
      // its request. Keep the exact owner/room/context binding for that case.
      const key = runtimeReceiptKey(roomId, event.sender, approval.request_id, approval.context_id);
      if (approval.status === 'expired') store.expireConfirmation(key, event.sender);
      else store.resolveConfirmation(key, event.sender, approval.status);
      for (const item of Object.values(useHitlInboxStore.getState().confirmations)) {
        if (item.roomId !== roomId || item.sender !== event.sender || item.requestId !== approval.request_id || item.contextId !== approval.context_id) continue;
        if (approval.status === 'expired') store.expireConfirmation(item.id, event.sender);
        else store.resolveConfirmation(item.id, event.sender, approval.status);
      }
      continue;
    }
    const confirmation = extractConfirmationFromEvent(event, roomId, currentUserId);
    if (confirmation) {
      store.upsertConfirmation(confirmation);
      continue;
    }
    // Reconcile this exact event too: older parser versions may have persisted
    // a normal numbered report as a choice request.
    const body = typeof content.body === 'string' ? content.body : '';
    store.resolveRoomReply(roomId, event.sender, body, currentUserId, relatedEventIdOf(event));
    store.dropByEventId(roomId, rootEventIdOf(event));
  }
}
