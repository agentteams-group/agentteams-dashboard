/**
 * ChatIR — turn assembly over the formatted Matrix timeline.
 *
 * `formatMatrixEvents` already owns the hard Matrix mechanics (edit merging,
 * redactions, thread collapsing). This layer adds what a chat timeline needs
 * on top of raw events:
 *
 *  - turn identity (run id > thread root > event id) and membership,
 *  - answer selection per runtime profile (qwenpaw answers only by editing
 *    its root; thread text there is narration),
 *  - canonical vs latest event ids (reply anchor vs m.fully_read target),
 *  - attachment relations attached to their exact target step,
 *  - interrupted/detached states (display only, never membership),
 *  - top-level media paired to the turn that mentions it, otherwise kept.
 *
 * Assembly is two-pass: raw relations are indexed first, then turns are
 * resolved. Message arrival order therefore cannot change the result.
 */

import { questionReceipts } from '@/lib/runtime-hitl';
import type { DisplayMessage } from '@/hooks/use-matrix';
import { parseRuntimeApproval, RUNTIME_APPROVAL_KEY } from '@/lib/runtime-approval';
import type { MatrixEvent } from '@/lib/matrix-api';
import { isGroupSteerEvent } from '@/lib/group-execution';
import { EXECUTION_KEY } from '@/lib/direct-execution';
import type { AttachmentPayload, ParsedA2uiBlock } from '@/lib/a2ui/parser';
import { parseLongMessage, parseEmbeddedAgentReprBlocks, parseTaskFileWarning } from '@/lib/a2ui/parser';
import { isAgentPlaceholderBody, normalizeToBlocks } from '@/lib/a2ui/normalize';
import { parseWorkerLifecycleNotice } from '@/lib/chat-lifecycle-notice';
import { parseWorkflowNotice } from '@/lib/chat-workflow-notice';
import type { ChatRuntimeProfile, ChatTurn, ChatTurnState } from './types';
import { resolveRuntimeProfile, rulesFor } from './profiles';

/** A top-level tool run can pause for minutes; only heuristic lanes use this. */
const TOP_LEVEL_TURN_MAX_GAP_MS = 10 * 60 * 1000;

/** No answer after this window renders the turn as interrupted. */
export const NO_ANSWER_STALE_MS = 5 * 60 * 1000;

/** Top-level media must land this close to the turn that names it. */
const MEDIA_PAIR_MAX_GAP_MS = 2 * 60 * 1000;

const ATTACHMENT_REL_TYPES = new Set([
  'com.agentteams.attachment',
  'org.agentteams.attachment',
]);

const FOLDABLE_BLOCK_TYPES: ReadonlySet<ParsedA2uiBlock['type']> = new Set([
  'thinking',
  'tool_call',
  'text',
  // Long-message fallbacks (`com.agentteams.long_message`) keep their narration
  // blocks plus one attachment link; both are process material of the run.
  'attachment',
  // A2UI surfaces emitted inside a run belong to its bubble; they render
  // outside the process fold (interactive output must stay visible).
  'a2ui',
]);

export interface RuntimeOwner {
  displayName?: string;
  runtime?: string | null;
  workerName?: string;
}

export interface ChatIrOptions {
  currentUserId: string;
  /** MXID → owning worker, stamped before assembly. */
  runtimeMap?: Record<string, RuntimeOwner>;
  /** Injectable clock (tests). */
  now?: number;
}

export interface ChatIrResult {
  messages: DisplayMessage[];
  turns: ChatTurn[];
  /** Latest visible raw event — m.fully_read target. */
  latestEventId: string | null;
  /** Latest non-thread raw event — room m.read receipt target. */
  latestTopLevelEventId: string | null;
  /** Thread root id → every sender that participated (root + replies). */
  threadParticipants: Record<string, string[]>;
}

interface RawMeta {
  id: string;
  sender: string;
  ts: number;
  order: number;
  relType?: string;
  relTargetId?: string;
  isThreadReply: boolean;
  attachment?: ParsedA2uiBlock;
}

interface RawIndex {
  byId: Map<string, RawMeta>;
  /** Attachment event id → target event id. */
  attachmentTargets: Map<string, string>;
  attachmentsByTarget: Map<string, ParsedA2uiBlock[]>;
  threadParticipants: Map<string, Set<string>>;
  latestEventId: string | null;
  latestTopLevelEventId: string | null;
  executionStarts: Map<string, { event: MatrixEvent; runId: string; status: string }>;
}

function extractAttachment(content: Record<string, unknown>): AttachmentPayload | null {
  const warning = parseTaskFileWarning(content['org.agentteams.task_artifact']);
  if (warning) return warning;
  const longMessage = parseLongMessage(content['com.agentteams.long_message']);
  if (longMessage) return longMessage;
  const url = typeof content.url === 'string' ? content.url : undefined;
  if (!url) return null;
  const body = typeof content.body === 'string' ? content.body.trim() : '';
  const info = content.info as { mimetype?: string; size?: number } | undefined;
  return {
    url,
    filename: body || 'attachment',
    mimetype: info?.mimetype || 'application/octet-stream',
    ...(typeof info?.size === 'number' ? { size: info.size } : {}),
  };
}

function buildRawIndex(events: MatrixEvent[], { runtimeMap, currentUserId }: ChatIrOptions): RawIndex {
  const redacted = new Set<string>();
  for (const event of events) {
    if (event.type === 'm.room.redaction') {
      const target = (event as { redacts?: string }).redacts;
      if (target) redacted.add(target);
    }
  }

  const sorted = [...events]
    .map((event, order) => ({ event, order }))
    .sort((a, b) =>
      a.event.origin_server_ts - b.event.origin_server_ts || a.order - b.order);

  const index: RawIndex = {
    byId: new Map(),
    attachmentTargets: new Map(),
    attachmentsByTarget: new Map(),
    threadParticipants: new Map(),
    latestEventId: null,
    latestTopLevelEventId: null,
    executionStarts: new Map(),
  };

  for (const { event, order } of sorted) {
    if ((event.type !== 'm.room.message' && !isGroupSteerEvent(event)) || redacted.has(event.event_id)) continue;
    const content = (event.content ?? {}) as Record<string, unknown>;
    if (runtimeMap?.[event.sender]?.runtime === 'codex' && event.sender !== currentUserId
      && content.msgtype === 'm.notice' && content['org.agentteams.progress_only'] === true) {
      const execution = content[EXECUTION_KEY] as Record<string, unknown> | undefined;
      if (typeof execution?.message_run_id === 'string' && typeof execution.run_id === 'string'
        && typeof execution.status === 'string' && Array.isArray(execution.controllers)
        && execution.controllers.includes(currentUserId)) {
        const runId = execution.message_run_id;
        const lane = senderLaneKey(event.sender, `run:${runId}`);
        const start = index.executionStarts.get(lane);
        if (start) start.status = execution.status;
        else if (execution.status === 'running') index.executionStarts.set(lane, { event, runId, status: 'running' });
      }
    }
    const relation = content['m.relates_to'] as
      | { rel_type?: string; event_id?: string }
      | undefined;
    const isThreadReply = relation?.rel_type === 'm.thread' && Boolean(relation.event_id);

    index.byId.set(event.event_id, {
      id: event.event_id,
      sender: event.sender,
      ts: event.origin_server_ts,
      order,
      relType: relation?.rel_type,
      relTargetId: relation?.event_id,
      isThreadReply,
    });

    index.latestEventId = event.event_id;
    if (!isThreadReply) index.latestTopLevelEventId = event.event_id;

    if (isThreadReply && relation?.event_id) {
      const participants = index.threadParticipants.get(relation.event_id) ?? new Set<string>();
      participants.add(event.sender);
      index.threadParticipants.set(relation.event_id, participants);
    } else if (relation?.rel_type !== 'm.replace') {
      const participants = index.threadParticipants.get(event.event_id) ?? new Set<string>();
      participants.add(event.sender);
      index.threadParticipants.set(event.event_id, participants);
    }

    if (relation?.rel_type && ATTACHMENT_REL_TYPES.has(relation.rel_type) && relation.event_id) {
      const payload = extractAttachment(content);
      if (payload) {
        const block: ParsedA2uiBlock = {
          type: 'attachment',
          payload: payload as unknown as Record<string, unknown>,
        };
        index.attachmentTargets.set(event.event_id, relation.event_id);
        const list = index.attachmentsByTarget.get(relation.event_id) ?? [];
        list.push(block);
        index.attachmentsByTarget.set(relation.event_id, list);
      }
    }
  }

  return index;
}

function stampOwners(
  messages: DisplayMessage[],
  runtimeMap: Record<string, RuntimeOwner> | undefined,
): DisplayMessage[] {
  if (!runtimeMap) return messages;
  return messages.map((message) => {
    const owner = runtimeMap[message.sender];
    if (!owner) return message;
    return {
      ...message,
      runtime: (owner.runtime ?? message.runtime) as DisplayMessage['runtime'],
      workerName: owner.workerName ?? message.workerName,
      senderShort: owner.displayName ?? message.senderShort,
    };
  });
}

function blockInput(message: DisplayMessage) {
  return {
    body: typeof message.content === 'string' ? message.content : '',
    formattedBody: typeof message.formattedContent === 'string' ? message.formattedContent : undefined,
    content: message.rawContent ?? {},
    isStreaming: !!message.isStreaming,
    isMine: message.isMe,
    runtime: message.runtime ?? null,
  };
}

/** Blocks a message contributes to a turn, or null when it stays a tile. */
function turnBlocksOf(message: DisplayMessage): ParsedA2uiBlock[] | null {
  if (message.isMe || !message.workerName) return null;
  if (message.workflow || parseRuntimeApproval(message.rawContent?.[RUNTIME_APPROVAL_KEY])) return null;
  if (message.mediaUrl) return null;
  if (message.fileRefs && message.fileRefs.length > 0) return null;
  if (message.type !== 'm.text' && message.type !== 'm.notice') return null;
  if (parseWorkerLifecycleNotice(message.content)) return null;
  if (parseWorkflowNotice(message.content, message.runtime, message.rawContent)) return null;
  const blocks = normalizeToBlocks(blockInput(message));
  if (blocks.length === 0) return null;
  return blocks.every((block) => FOLDABLE_BLOCK_TYPES.has(block.type) || isRunEnding(block)) ? blocks : null;
}

function isRunEnding(block: ParsedA2uiBlock): boolean {
  return block.type === 'end' || (block.type === 'error' && ['quiet', 'failed', 'cancelled'].includes(String(block.payload?.kind)));
}

function allBlocksOf(message: DisplayMessage): ParsedA2uiBlock[] {
  return normalizeToBlocks(blockInput(message));
}

function textOfBlocks(blocks: ParsedA2uiBlock[]): string {
  return blocks
    .filter((block): block is ParsedA2uiBlock & { text: string } =>
      block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .filter((text) => text.trim().length > 0 && !isAgentPlaceholderBody(text))
    .join('\n\n')
    .trim();
}

function supplementOf(message: DisplayMessage) {
  const run = message.rawContent?.['org.agentteams.run'] as {
    supplement_event_id?: unknown;
    supplement_ack?: unknown;
    supplement_progress?: unknown;
  } | undefined;
  if (typeof run?.supplement_event_id === 'string' && run.supplement_event_id.startsWith('$')) {
    return { id: run.supplement_event_id, ack: run.supplement_ack === true, publicProgress: run.supplement_progress === true };
  }
}

// Keep receipts, answers and media in Matrix order. Only execution steps
// move for explicitly linked supplements. A group can interleave other
// speakers, so relocate a progress-only disclosure to the new activity.
export function assistantTimeline(messages: DisplayMessage[], group = false): DisplayMessage[] {
  const moved = new Set<DisplayMessage>();
  const result: DisplayMessage[] = [];
  const origins = new Map<string, DisplayMessage>();
  const step = (block: ParsedA2uiBlock) => block.type === 'thinking' || block.type === 'tool_call'
    || (block.type === 'text' && block.isIntermediate);
  for (const message of messages) {
    const blocks = message.precomputedBlocks;
    if (!message.runId || message.isMe || message.detached || !blocks) {
      result.push(message);
      continue;
    }
    const key = JSON.stringify([message.sender, message.threadId, message.runId]);
    const origin = origins.get(key);
    if (!origin || !supplementOf(message)) {
      const copy = { ...message };
      if (blocks.some(step)) origins.set(key, copy);
      result.push(copy);
      continue;
    }
    const prior = origin.precomputedBlocks ?? [];
    if (group && blocks.some(step) && prior.every(step) && !origin.mediaUrl &&
        origin.rawContent?.['org.agentteams.progress_only'] === true) {
      const next = {
        ...message,
        precomputedBlocks: [...prior, ...blocks],
        sourceEventIds: [...new Set([...(origin.sourceEventIds ?? []), origin.id, ...(message.sourceEventIds ?? [])])],
      };
      moved.add(origin);
      origins.set(key, next);
      result.push(next);
      continue;
    }
    origin.precomputedBlocks = [...prior.filter(step), ...blocks.filter(step), ...prior.filter(b => !step(b))];
    origin.turnState = message.turnState;
    origin.runCompleted = message.runCompleted;
    origin.continuedToolActive = message.continuedToolActive;
    const body = blocks.filter(b => !step(b));
    if (body.length || message.content || message.mediaUrl) {
      result.push({ ...message, precomputedBlocks: body });
    } else {
      origin.sourceEventIds = [...new Set([...(origin.sourceEventIds ?? []), ...(message.sourceEventIds ?? []), message.id])];
    }
  }
  return moved.size ? result.filter(message => !moved.has(message)) : result;
}

/** Keep standalone receipts when the referenced card or its answer isn't visible. */
export function foldChoiceReceipts(messages: DisplayMessage[], resolutions: Record<string, import('../hitl-inbox').HitlResolution>) {
  const cards = new Map<string, number>();
  const result: DisplayMessage[] = [];
  for (const message of messages) {
    const answer = message.rawContent?.['com.agentteams.answer'] as
      { kind?: string; actor?: string; agent_id?: string; confirmation_id?: string; answer?: string } | undefined;
    const ref = message.rawContent?.['m.relates_to'] as { rel_type?: string; event_id?: string } | undefined;
    if (message.isMe && message.status !== 'error' && message.status !== 'sending' &&
        answer?.kind === 'ask_user' && answer.confirmation_id && answer.answer &&
        (!answer.actor || answer.actor === message.sender) && ref?.rel_type === 'm.reference' && ref.event_id) {
      const index = cards.get(ref.event_id);
      const resolution = resolutions[answer.confirmation_id];
      if (index !== undefined && resolution?.answer === answer.answer && resolution.status !== 'expired') {
        const card = result[index];
        if (card.sender === answer.agent_id && card.threadId === message.threadId &&
            (card.precomputedBlocks ?? allBlocksOf(card)).some(block => block.type === 'confirmation' &&
              block.payload?.confirmation_id === answer.confirmation_id && block.payload?.reply_format === 'com.agentteams.answer')) {
          result[index] = { ...card, sourceEventIds: [...new Set([...messageEventIds(card), ...messageEventIds(message)])] };
          continue;
        }
      }
    }
    if (!message.isMe) for (const id of messageEventIds(message)) cards.set(id, result.length);
    result.push(message);
  }
  return result;
}

function laneOf(message: DisplayMessage): string {
  if (message.runId) {
    const supplement = supplementOf(message);
    return supplement ? `run:${message.runId}:supplement:${supplement.id}` : `run:${message.runId}`;
  }
  if (message.detached) return `thread:${message.id}`;
  if (message.isThreadReply && message.threadId) return `thread:${message.threadId}`;
  return `thread:${message.canonicalEventId ?? message.eventId ?? message.id}`;
}

function isExplicitLane(message: DisplayMessage): boolean {
  return Boolean(message.runId || message.isThreadReply || message.detached);
}

function senderLaneKey(sender: string, lane: string): string {
  return `${sender}\u0000${lane}`;
}

function qwenPawTraceKey(message: DisplayMessage): string | undefined {
  if (resolveRuntimeProfile(message.runtime) !== 'qwenpaw') return;
  const trace = message.rawContent?.['com.agentteams.trace'] as { traceparent?: unknown } | undefined;
  if (typeof trace?.traceparent !== 'string') return;
  const traceId = /^[0-9a-f]{2}-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$/i.exec(trace.traceparent)?.[1];
  if (traceId && traceId !== '00000000000000000000000000000000') {
    return senderLaneKey(message.sender, traceId.toLowerCase());
  }
}

function isStructuredRunAnswer(message: DisplayMessage): boolean {
  return !!message.runId && message.type === 'm.text' && !message.isThreadReply && !message.isStreaming
    && !!message.agentBlocks?.some(block => block.type === 'text' && block.text?.trim() && !block.isStreaming);
}

function isExplicitAnswer(message: DisplayMessage): boolean {
  return message.type === 'm.text' && !message.isStreaming
    && message.rawContent?.['org.agentteams.progress_only'] === false;
}

function isAnswerPreview(message: DisplayMessage): boolean {
  return message.isStreaming === true && message.rawContent?.['org.agentteams.answer_preview'] === true;
}

// Normalize only joins. Markdown within a segment, including code, stays verbatim.
function previewText(parts: string[], separator = '\n'): string {
  let text = '';
  for (const part of parts) {
    if (!part) continue;
    if (text) {
      const paragraph = /[\r\n]$/.test(text) || /^[\r\n]/.test(part);
      // Keep the original body for history matching, compact only the rendered stage boundary.
      text = text.replace(/[\r\n]+$/, '') + (paragraph && separator === '\n' ? '\n\n' : separator);
    }
    text += part.replace(/^[\r\n]+/, '');
  }
  return text.replace(/[\r\n]+$/, '');
}

function isAnswerSegment(message: DisplayMessage): boolean {
  return isAnswerPreview(message) && message.rawContent?.['org.agentteams.answer_segment'] === true;
}

function isPersistedQuotedReply(message: DisplayMessage): boolean {
  const transaction = message.rawContent?.['org.agentteams.reply_txn'];
  return !message.isThreadReply && !message.isStreaming && message.type === 'm.text'
    && !!message.replyToEventId && typeof transaction === 'string' && transaction.startsWith('matrix-reply:');
}

/** Files/images a runtime delivers mid-run (thread announcement or upload). */
function isRunMedia(message: DisplayMessage): boolean {
  return Boolean(message.mediaUrl)
    || (message.fileRefs?.length ?? 0) > 0
    || /\[(?:File|Image|Video|Audio):/i.test(message.content ?? '');
}

function messageEventIds(message: DisplayMessage): string[] {
  return [...new Set(
    [message.id, message.eventId, ...(message.sourceEventIds ?? [])]
      .filter((id): id is string => Boolean(id)),
  )];
}

function attachmentsFor(
  message: DisplayMessage,
  index: RawIndex,
): ParsedA2uiBlock[] {
  const blocks: ParsedA2uiBlock[] = [];
  const seen = new Set<string>();
  for (const id of messageEventIds(message)) {
    for (const block of index.attachmentsByTarget.get(id) ?? []) {
      const payload = block.payload as unknown as AttachmentPayload | undefined;
      const key = payload ? `${payload.url}\u0000${payload.filename}` : `${id}:${blocks.length}`;
      if (seen.has(key)) continue;
      seen.add(key);
      blocks.push(block);
    }
  }
  return blocks;
}

/**
 * A long-message event carries the same file twice: its own
 * `com.agentteams.long_message` payload and the related `m.file` upload
 * targeted at it. Rendering both produced two identical cards.
 */
function withoutOwnAttachments(
  blocks: ParsedA2uiBlock[],
  attachments: ParsedA2uiBlock[],
): ParsedA2uiBlock[] {
  const own = new Set(
    blocks
      .filter((block) => block.type === 'attachment')
      .map((block) => (block.payload as unknown as AttachmentPayload | undefined)?.url)
      .filter((url): url is string => Boolean(url)),
  );
  if (own.size === 0) return attachments;
  return attachments.filter((block) => {
    const url = (block.payload as unknown as AttachmentPayload | undefined)?.url;
    return !url || !own.has(url);
  });
}

interface Entry {
  message: DisplayMessage;
  blocks: ParsedA2uiBlock[];
  attachments: ParsedA2uiBlock[];
  text: string;
  /** Copaw agentscope repr dump: a process step, never the turn's answer. */
  repr: boolean;
  /**
   * Long-message process notice (`m.notice` + `com.agentteams.long_message`):
   * upstream uploads over-long narration this way, so even a detached turn
   * must not mistake it for the answer.
   */
  narration: boolean;
}

function entryOf(message: DisplayMessage, index: RawIndex): Entry {
  const blocks = allBlocksOf(message);
  return {
    message,
    blocks,
    attachments: withoutOwnAttachments(blocks, attachmentsFor(message, index)),
    text: textOfBlocks(blocks),
    repr: message.runtime === 'copaw'
      && parseEmbeddedAgentReprBlocks(typeof message.content === 'string' ? message.content : '') !== null,
    narration: message.type === 'm.notice'
      && parseLongMessage(message.rawContent?.['com.agentteams.long_message']) !== null,
  };
}

function isAnswerEntry(
  profile: ChatRuntimeProfile,
  entry: Entry,
  detached: boolean,
): boolean {
  if (!entry.text || entry.repr || entry.narration || supplementOf(entry.message)?.ack) return false;
  if (isExplicitAnswer(entry.message)) return true;
  if (detached) return true;
  if (profile === 'qwenpaw') {
    // QwenPaw answers by editing the root placeholder; thread text is
    // visible intermediate output and does not finalize the turn.
    return !entry.message.isThreadReply;
  }
  return true;
}

interface WorkingTurn {
  key: string;
  sender: string;
  profile: ChatRuntimeProfile;
  runtime: DisplayMessage['runtime'];
  workerName: string;
  entries: Entry[];
  explicit: boolean;
  topLevel: boolean;
  answered: boolean;
  detached: boolean;
  startedAt: number;
}

function lastTsOf(turn: WorkingTurn): number {
  return turn.entries[turn.entries.length - 1].message.timestamp;
}

function canJoin(
  open: WorkingTurn,
  message: DisplayMessage,
  entry: Entry,
  key: string,
  index: RawIndex,
): boolean {
  // A reminder choice must reply to the reminder's own Matrix event.
  if (message.rawContent?.['org.agentteams.assistant_reminder']) return false;
  if (open.detached !== !!message.detached) return false;
  if (key === open.key) return true;
  if (open.explicit || isExplicitLane(message)) return false;
  if (!open.topLevel) return false;
  const rules = rulesFor(open.profile);
  if (!rules.foldsTopLevelProcess) return false;
  if ((message.revisionCount ?? 0) > 0) {
    // A revised root whose placeholder existed before this run started is the
    // run's in-place answer (copaw/qwenpaw edit "处理中..." once the work is
    // done), so it belongs to the open process fold. One created later starts
    // a fresh turn of its own.
    const created = index.byId.get(message.id)?.ts;
    if (created === undefined || created > open.startedAt) return false;
  }
  if (isAgentPlaceholderBody(message.content)) return false;
  if (open.answered) return false;
  if (message.timestamp - lastTsOf(open) > TOP_LEVEL_TURN_MAX_GAP_MS) return false;
  // Only process notices or a first text answer may extend a top-level run.
  return entry.blocks.length > 0;
}

function chooseAnswer(
  profile: ChatRuntimeProfile,
  entries: Entry[],
  detached: boolean,
): Entry | null {
  const withText = entries.filter((entry) => entry.text && !supplementOf(entry.message)?.ack);
  if (withText.length === 0) return null;
  if (detached) return withText[withText.length - 1];

  // Copaw's agentscope repr text is reasoning/tool output; a later plain text
  // step is the answer. Only fall back to repr text when nothing else exists.
  const answerable = withText.filter((entry) => !entry.repr && !entry.narration);
  if (answerable.length === 0) {
    return withText.filter((entry) => !entry.narration).at(-1) ?? null;
  }
  const root = entries.find((entry) => !entry.message.isThreadReply && !supplementOf(entry.message)?.ack) ?? null;
  // A declared final body survives native root edits and runtime switches;
  // legacy profile rules are only a fallback when that declaration is absent.
  const declaredFinal = answerable.findLast(entry => isExplicitAnswer(entry.message));
  if (declaredFinal) return declaredFinal;
  const preview = answerable.findLast(entry => isAnswerPreview(entry.message));
  if (preview) {
    return answerable.findLast(entry => !isAnswerPreview(entry.message) && !entry.message.isStreaming
      && entry.message.timestamp >= preview.message.timestamp) ?? preview;
  }
  if (profile === 'qwenpaw') {
    const final = answerable.findLast(entry => isStructuredRunAnswer(entry.message) || isPersistedQuotedReply(entry.message));
    return final ?? (root && root.text && !root.narration ? root : null);
  }
  if (profile === 'openclaw' || profile === 'manager') {
    return answerable[answerable.length - 1];
  }
  // An edited root is the runtime's in-place final answer; otherwise the last
  // text step is the best answer candidate.
  if (root && root.text && !root.repr && !root.narration && (root.message.revisionCount ?? 0) > 0) {
    return root;
  }
  return answerable[answerable.length - 1];
}

function latestEventIdOf(entries: Entry[]): { latest: string; latestTopLevel: string | null } {
  let latest = '';
  let latestTopLevel: string | null = null;
  let latestTs = Number.NEGATIVE_INFINITY;
  for (const entry of entries) {
    const message = entry.message;
    const id = message.latestEventId ?? message.eventId ?? message.id;
    if (message.timestamp >= latestTs) {
      latestTs = message.timestamp;
      latest = id;
      if (!message.isThreadReply) latestTopLevel = id;
    }
  }
  return { latest, latestTopLevel };
}

function lifecyclePauses(events: MatrixEvent[]): Map<string, number> {
  const paused = new Map<string, number>();
  // 按 origin_server_ts 升序扫描——与 buildRawIndex 及文件头「消息到达顺序
  // 不能改变结果」契约一致（f3-3）。生产调用链 ChatRoom.tsx 传 dir:'b' 最新
  // 在前的分页 chunk：倒序输入 [resumed(t2), paused(t1)] 若按到达序处理会以
  // paused 收尾，worker 被误记 paused。
  const sorted = events
    .filter((e) => e.type === 'm.room.message')
    .sort((a, b) => a.origin_server_ts - b.origin_server_ts);
  for (const event of sorted) {
    const body = typeof event.content.body === 'string' ? event.content.body : '';
    const notice = parseWorkerLifecycleNotice(body);
    if (!notice) continue;
    if (notice.kind === 'paused') paused.set(notice.worker, event.origin_server_ts);
    else paused.delete(notice.worker);
  }
  return paused;
}

// A Harness acknowledgement updates the card via the inbox. Fold it before
// turn assembly so its Matrix fallback cannot become part of a later preview.
function foldAgentReceipts(messages: DisplayMessage[]) {
  const cards = new Map<string, number>();
  const rows: DisplayMessage[] = [];
  for (const message of messages) {
    const content = message.rawContent;
    const run = content?.['org.agentteams.run'] as { blocks?: unknown } | undefined;
    if (!message.isMe && content && Array.isArray(run?.blocks)) {
      const key = (id: string) => JSON.stringify([message.sender, message.threadId, id]);
      const [receipt] = questionReceipts(content);
      if (receipt?.status === 'answered' && run.blocks.length === 1 &&
          message.content === 'Question answered' && !message.mediaUrl && !message.fileRefs?.length) {
        const index = cards.get(key(receipt.id));
        if (index !== undefined) {
          const card = rows[index];
          rows[index] = { ...card, sourceEventIds: [...new Set([...messageEventIds(card), ...messageEventIds(message)])] };
          continue;
        }
      }
      if (run.blocks.some(block => block?.type === 'confirmation') && !receipt) {
        for (const block of allBlocksOf(message)) {
          if (block.type === 'confirmation' && block.payload?.reply_format === 'com.agentteams.answer' &&
              typeof block.payload.confirmation_id === 'string') {
            cards.set(key(block.payload.confirmation_id), rows.length);
          }
        }
      }
    }
    rows.push(message);
  }
  return rows;
}

export function assembleChatTimeline(
  messages: DisplayMessage[],
  events: MatrixEvent[],
  options: ChatIrOptions,
): ChatIrResult {
  const now = options.now ?? Date.now();
  const index = buildRawIndex(events, options);
  const pauses = lifecyclePauses(events);
  const stamped = stampOwners(messages, options.runtimeMap);

  // Suppress attachment relation events whose target is present: they render
  // inside the target step. Untargeted ones stay standalone (never drop).
  const visible = stamped.filter((message) => {
    // Control events drive execution controls, not reasoning. Task rooms may
    // not supply ChatRoom's optional worker id list; ownership is known here.
    const execution = message.rawContent?.[EXECUTION_KEY] as Record<string, unknown> | undefined;
    if (!message.isMe && (message.workerName || options.runtimeMap?.[message.sender]?.runtime === 'codex') && message.type === 'm.notice'
      && message.rawContent?.['org.agentteams.progress_only'] === true
      && execution && typeof execution.run_id === 'string'
      && ['running', 'stopping', 'stopped', 'completed', 'failed', 'unavailable'].includes(String(execution.status))) return false;
    const targetId = index.attachmentTargets.get(message.id);
    if (!targetId) return true;
    return !stamped.some((candidate) =>
      candidate !== message && messageEventIds(candidate).includes(targetId));
  });

  const sorted = foldAgentReceipts([...visible]
    .map((message, order) => ({ message, order }))
    .sort((a, b) =>
      a.message.timestamp - b.message.timestamp || a.order - b.order)
    .map(({ message }) => message));

  const projected: DisplayMessage[] = [];
  const turns: ChatTurn[] = [];
  /** Keep run membership across interleaved files, cards and other senders.
   * Final display order is resolved after each turn selects its answer. */
  type Placement =
    | { kind: 'turn'; turn: WorkingTurn }
    | { kind: 'message'; message: DisplayMessage };
  const placements: Placement[] = [];
  // A root placeholder has no thread relation itself. Its replies establish
  // the lane even while the root is still streaming or waiting for an edit.
  const explicitLanes = new Set(sorted.filter(isExplicitLane)
    .map(message => senderLaneKey(message.sender, laneOf(message))));
  const explicitTurns = new Map<string, WorkingTurn>();
  const tracedPlaceholders = new Map<string, WorkingTurn | null>();
  let open: WorkingTurn | null = null;

  for (const message of sorted) {
    // An attachment whose parent is off-page remains a file, even for m.notice.
    const blocks = index.attachmentTargets.has(message.id) ? null : turnBlocksOf(message);
    const key = laneOf(message);
    const senderLane = senderLaneKey(message.sender, key);
    const explicit = explicitLanes.has(senderLane);
    const laneTurn = explicitTurns.get(senderLane);
    const entry = entryOf(message, index);

    if (blocks) {
      const profile = resolveRuntimeProfile(message.runtime);
      const trace = qwenPawTraceKey(message);
      // The durable reply is a top-level quote of the user's input. The
      // placeholder and its process use a different Matrix lane, but share
      // the runtime trace. Only pair an unambiguous, still-open placeholder.
      const traced = trace && entry.text && isPersistedQuotedReply(message) ? tracedPlaceholders.get(trace) : undefined;
      const matchedReply = traced && !traced.answered
        && message.timestamp - lastTsOf(traced) <= TOP_LEVEL_TURN_MAX_GAP_MS ? traced : undefined;
      const candidate: WorkingTurn | null | undefined = matchedReply ?? (explicit ? laneTurn : open);
      if (candidate?.sender === message.sender && canJoin(candidate, message, entry, matchedReply?.key ?? key, index)) {
        candidate.entries.push(entry);
        candidate.answered ||= isAnswerEntry(profile, entry, candidate.detached);
        open = candidate;
        continue;
      }
      open = {
        key,
        sender: message.sender,
        profile,
        runtime: message.runtime,
        workerName: message.workerName ?? message.senderShort,
        entries: [entry],
        explicit,
        topLevel: !message.isThreadReply && !message.detached,
        answered: isAnswerEntry(profile, entry, !!message.detached),
        detached: !!message.detached,
        startedAt: message.timestamp,
      };
      if (explicit) explicitTurns.set(senderLane, open);
      if (trace && open.topLevel && isAgentPlaceholderBody(message.content)) {
        tracedPlaceholders.set(trace, tracedPlaceholders.has(trace) ? null : open);
      }
      placements.push({ kind: 'turn', turn: open });
      continue;
    }

    // Interactive output, media, human messages: their own tiles. A runtime's
    // own files / long-message fallbacks do not end its run — closing here
    // split one QwenPaw run into several answerless bubbles.
    const sameLane = open && open.sender === message.sender && key === open.key;
    const runMedia = isRunMedia(message);
    const mediaInRun = open
      && open.sender === message.sender
      && runMedia
      && message.timestamp - lastTsOf(open) <= TOP_LEVEL_TURN_MAX_GAP_MS;
    if (!sameLane && !mediaInRun) {
      open = null;
      // Explicit thread/run ids retain ownership across interleaved messages.
    }
    placements.push({ kind: 'message', message });
  }

  // Workflow notifications can split a QwenPaw turn into several tiles.
  // A final root edit or persisted quoted reply closes its process tiles.
  const answeredQwenPawLanes = new Set<string>();
  const latestSupplement = new Map<string, { id: string; timestamp: number }>();
  const priorSegments = new Map<string, string[]>();
  const closedRuns = new Set<string>();
  const pendingExecutions = new Map(index.executionStarts);
  for (const placement of placements) {
    if (placement.kind !== 'turn') continue;
    const turn = placement.turn;
    const message = turn.entries[0].message;
    if (message.runId) {
      const answer = chooseAnswer(turn.profile, turn.entries, turn.detached);
      if (turn.entries.some(entry => entry.blocks.some(isRunEnding))
        || (answer && !isAnswerPreview(answer.message) && !answer.message.isStreaming)) {
        closedRuns.add(senderLaneKey(turn.sender, message.runId));
      }
    }
    const supplement = supplementOf(message);
    if (message.runId && supplement) {
      const run = senderLaneKey(turn.sender, message.runId);
      const timestamp = index.byId.get(supplement.id)?.ts ?? turn.startedAt;
      if ((latestSupplement.get(run)?.timestamp ?? -Infinity) <= timestamp) {
        latestSupplement.set(run, { id: supplement.id, timestamp });
      }
    }
    if (turn.profile === 'qwenpaw' && !turn.detached && turn.entries.some(entry =>
      (entry.message.isEdited || isPersistedQuotedReply(entry.message) || isStructuredRunAnswer(entry.message))
      && !entry.message.isStreaming && isAnswerEntry(turn.profile, entry, false)
    )) answeredQwenPawLanes.add(senderLaneKey(turn.sender, turn.key));
  }

  for (const placement of placements) {
    if (placement.kind === 'message') {
      projected.push(enrichStandalone(placement.message, index));
      continue;
    }
    const working = placement.turn;
    const message = working.entries[0].message;
    const lane = senderLaneKey(working.sender, working.key);
    const run = message.runId && senderLaneKey(working.sender, message.runId);
    const latest = run ? latestSupplement.get(run) : undefined;
    const superseded = latest !== undefined && latest.id !== supplementOf(message)?.id;
    const runExecution = index.executionStarts.get(senderLaneKey(working.sender, `run:${message.runId}`));
    const runEnded = Boolean(run && closedRuns.has(run))
      || (runExecution !== undefined && runExecution.status !== 'running');
    const turn = projectTurn(working, index, pauses, now, index.latestTopLevelEventId,
      answeredQwenPawLanes.has(lane) || superseded, superseded, runEnded, run ? priorSegments.get(run) : undefined);
    // A steered turn keeps its already-rendered segments above the user's input.
    if (run && superseded && turn.message?.content) {
      const segment = working.entries.filter(e => isAnswerSegment(e.message)).map(e => e.message.content).join('\n');
      // Native joins preserve trailing newlines even though each visible bubble is trimmed.
      if (previewText(working.entries.filter(e => isAnswerSegment(e.message)).map(e => e.message.content)) === turn.message.content) {
        const prior = priorSegments.get(run) ?? [];
        prior.push(segment);
        priorSegments.set(run, prior);
      }
    }
    const execution = pendingExecutions.get(lane);
    pendingExecutions.delete(lane);
    if (turn.message) {
      if (execution) {
        turn.message.executionStartId = execution.event.event_id;
        turn.message.turnTiming = {
          ...turn.message.turnTiming,
          startedAt: execution.event.origin_server_ts,
        };
      } else if (isAnswerPreview(message) && message.id !== turn.message.id) {
        // Keep the first visible row when the durable reply replaces its preview.
        turn.message.executionStartId = message.id;
      }
      projected.push(turn.message);
    }
    if (turn.turn) turns.push(turn.turn);
  }

  // Project the start notice only while it has no real reply tile. Keep the
  // action/reply IDs of that tile tied to the actual Matrix message.
  for (const { event, runId, status } of pendingExecutions.values()) {
    if (status !== 'running' || now - event.origin_server_ts > NO_ANSWER_STALE_MS) continue;
    const id = event.event_id;
    const owner = options.runtimeMap?.[event.sender];
    const workerName = owner?.workerName || event.sender.split(':')[0].replace(/^@/, '');
    projected.push({
      id, executionStartId: id, runId, sender: event.sender, senderShort: owner?.displayName || workerName,
      workerName, runtime: 'codex', content: '', precomputedBlocks: [], type: 'm.text', isMe: false,
      timestamp: event.origin_server_ts, turnId: id, turnState: 'pending',
      turnTiming: { startedAt: event.origin_server_ts },
    });
  }

  // A turn's answer has its own event time. Keeping the turn's original slot
  // would move that answer before messages received while it was running.
  // Canonical ids still target the original event for replies and read marks.
  projected.sort((a, b) => a.timestamp - b.timestamp);
  const paired = associateTopLevelMedia(projected, turns);

  const threadParticipants: Record<string, string[]> = {};
  for (const [rootId, participants] of index.threadParticipants) {
    threadParticipants[rootId] = [...participants];
  }

  return {
    messages: paired,
    turns,
    latestEventId: index.latestEventId,
    latestTopLevelEventId: index.latestTopLevelEventId,
    threadParticipants,
  };
}

/** A message's own ids; used to test whether an attachment target is present. */
function enrichStandalone(
  message: DisplayMessage,
  index: RawIndex,
): DisplayMessage {
  const ownBlocks = message.precomputedBlocks ?? allBlocksOf(message);
  const attached = withoutOwnAttachments(ownBlocks, attachmentsFor(message, index));
  let blocks = message.precomputedBlocks;
  if (attached.length > 0) {
    blocks = [...(blocks ?? allBlocksOf(message)), ...attached];
  } else if (index.attachmentTargets.has(message.id)) {
    // Unmatched attachment relation: render the file card itself.
    const payload = extractAttachment((message.rawContent ?? {}) as Record<string, unknown>);
    if (payload) {
      blocks = [{
        type: 'attachment',
        payload: payload as unknown as Record<string, unknown>,
      }];
    }
  }
  const canonicalEventId = message.canonicalEventId ?? message.eventId ?? message.id;
  const latestEventId = message.latestEventId ?? message.eventId ?? message.id;
  return {
    ...message,
    precomputedBlocks: blocks,
    canonicalEventId,
    latestEventId,
    latestTopLevelEventId: index.latestTopLevelEventId ?? undefined,
    turnState: message.turnState ?? (message.detached ? 'detached' : undefined),
  };
}

interface ProjectedTurn {
  message: DisplayMessage | null;
  turn: ChatTurn | null;
}

function repeatsFinalAnswer(text: string, answer: string): boolean {
  const step = text.trim();
  if (step === answer) return true;

  // Agents may publish a report before a final tool call and revise it in the
  // final reply. Match the report heading, its opening detail and its sections.
  const lines = step.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines[0] === '---') lines.shift();
  const title = lines[0];
  const level = title?.match(/^(#{1,5})\s+\S/)?.[1].length;
  const openingDetail = lines[1];
  if (!level || !openingDetail || openingDetail.length < 24 || openingDetail.startsWith('#')) return false;

  const finalLines = answer.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const titleIndex = finalLines.indexOf(title);
  if (titleIndex < 0 || finalLines[titleIndex + 1] !== openingDetail) return false;
  const finalSections = new Set<string>();
  for (const line of finalLines.slice(titleIndex + 2)) {
    const headingLevel = line.match(/^(#{1,6})\s+\S/)?.[1].length;
    if (!headingLevel) continue;
    if (headingLevel <= level) break;
    finalSections.add(line);
  }
  return new Set(lines.slice(2).filter(line => finalSections.has(line))).size >= 2;
}

function projectTurn(
  open: WorkingTurn,
  index: RawIndex,
  pauses: Map<string, number>,
  now: number,
  latestTopLevelEventId: string | null,
  laneFinalized: boolean,
  superseded: boolean,
  runEnded: boolean,
  priorSegments?: string[],
): ProjectedTurn {
  const entries = open.entries;
  const latestEnding = entries.flatMap(entry => entry.blocks).filter(isRunEnding).at(-1);
  const showEnding = latestEnding?.payload?.kind === 'failed' || latestEnding?.payload?.kind === 'cancelled';
  const candidate = chooseAnswer(open.profile, entries, open.detached);
  const answer = candidate && isAnswerPreview(candidate.message)
    && showEnding ? null : candidate;
  // Matrix edits already resolve to one entry per segment.
  const segments = entries.filter(entry => isAnswerSegment(entry.message)).map(entry => entry.message.content);
  const preview = previewText(segments);
  let answerText = answer && isAnswerSegment(answer.message)
    ? preview
    : answer?.text ?? '';

  const completedContinuation = answer && !answer.message.isStreaming && supplementOf(answer.message);
  if (completedContinuation && priorSegments?.length) {
    // Preserve the full durable reply on a partial history page or if the final rewrote a segment.
    const prefix = priorSegments.join('\n').trimStart() + '\n';
    if (answerText.startsWith(prefix)) answerText = answerText.slice(prefix.length).trim() || answerText;
  }

  // Only format confirmed boundaries. A final reply can replace the preview entirely.
  const stageMarkdown = preview && (answerText === preview || answerText.startsWith(preview + '\n'))
    ? previewText(segments, '  \n') + answerText.slice(preview.length).replace(/^\n(?!\n)/, '  \n')
    : undefined;
  const processBlocks: ParsedA2uiBlock[] = [];
  const answerVideos: ParsedA2uiBlock[] = [];
  let previewPosition: number | undefined;
  let hiddenActivity = false;
  const acknowledgement = entries.find(entry => supplementOf(entry.message)?.ack);
  if (acknowledgement?.text) {
    const publicProgress = supplementOf(acknowledgement.message)?.publicProgress;
    if (!(completedContinuation && open.profile === 'codex') || publicProgress && acknowledgement.text.trim() !== answerText.trim()) {
      processBlocks.push({ type: 'text', text: acknowledgement.text });
    }
  }
  for (const entry of entries) {
    if (entry === acknowledgement) continue;
    if (isAnswerPreview(entry.message)) {
      if (entry !== answer) continue;
      // Later tool calls still belong to the live process, after this preview.
      previewPosition = processBlocks.length;
    }
    const processTimestamp = entry.blocks.length === 1 ? entry.message.timestamp : undefined;
    for (const block of entry.blocks) {
      // A recovered attempt supersedes the old ending, not its tool history.
      if (isRunEnding(block) && (block !== latestEnding || !showEnding)) continue;
      if (block.type === 'thinking') {
        const activity = block.activityOnly === true || block.content?.trim() === '推理已结束';
        if (activity && (block.isStreaming !== true || superseded || runEnded || latestEnding)) {
          hiddenActivity = true;
          continue;
        }
      }
      if (block.type === 'text') {
        if (!block.text?.trim() || isAgentPlaceholderBody(block.text)) continue;
        if (entry === answer) continue;
        if (answer && !answer.message.isStreaming && repeatsFinalAnswer(block.text, answerText)) continue;
        processBlocks.push({ ...block, isIntermediate: true, processTimestamp });
        continue;
      }
      if (block.type === 'attachment') {
        processBlocks.push({ ...block, isIntermediate: true, processTimestamp });
        continue;
      }
      processBlocks.push(processTimestamp === undefined ? block : { ...block, processTimestamp });
    }
    for (const attachment of entry.attachments) {
      const mimetype = attachment.payload?.mimetype;
      if (entry === answer && answerText && typeof mimetype === 'string' && mimetype.startsWith('video/')) {
        answerVideos.push(attachment);
      } else {
        processBlocks.push(attachment);
      }
    }
  }
  if (!answerText && !processBlocks.length && (hiddenActivity || latestEnding && !showEnding)) return { message: null, turn: null };
  if (answerText) {
    processBlocks.splice(previewPosition ?? processBlocks.length, 0, {
      type: 'text',
      text: answerText,
      isStreaming: (!latestEnding && answer?.message.isStreaming) || undefined,
    }, ...answerVideos);
  }

  const rootEntry =
    acknowledgement ?? entries.find((entry) => !entry.message.isThreadReply && !entry.message.detached
      && (!isAnswerPreview(entry.message) || entry === answer))
    ?? null;
  const rootMessage = (rootEntry ?? entries[0]).message;
  const detached = open.detached;
  // A segment that starts mid-thread (an interactive tile split the run) has
  // no root entry; keying it by the root id would duplicate the earlier turn.
  const turnId = detached
    ? rootMessage.id
    : rootEntry
      ? rootEntry.message.canonicalEventId ?? rootEntry.message.eventId ?? rootEntry.message.id
      : rootMessage.id;
  const canonicalEventId = detached
    ? rootMessage.id
    : rootMessage.canonicalEventId ?? rootMessage.eventId ?? rootMessage.id;
  const { latest, latestTopLevel } = latestEventIdOf(entries);
  const lastEntry = entries[entries.length - 1];
  const startedAt = open.startedAt;
  const lastEventAt = lastEntry.message.timestamp;

  const pausedAt = pauses.get(open.workerName);
  const paused = pausedAt !== undefined && pausedAt >= startedAt && lastEventAt <= pausedAt;
  const expired = paused || now - lastEventAt > NO_ANSWER_STALE_MS;
  const streaming = !latestEnding && !laneFinalized && !paused && entries.some((entry) => entry.message.isStreaming
    && (!isAnswerPreview(entry.message) || entry === answer));
  let state: ChatTurnState;
  if (detached) state = 'detached';
  else if (streaming) state = 'running';
  else if (answerText || laneFinalized || latestEnding) state = 'finalized';
  else if (expired) state = 'interrupted';
  else state = 'pending';

  // An edited reply is displayed at the final revision's time. Recover the
  // original root/tool event times from the same turn for the measured start.
  const observedStart = entries.reduce((earliest, { message }) => {
    const original = index.byId.get(message.canonicalEventId ?? message.eventId ?? message.id);
    return Math.min(earliest, original?.ts ?? message.timestamp);
  }, startedAt);
  const endedAt = answer?.message.timestamp ?? (superseded ? lastEventAt : undefined);
  const hasTiming = !detached && Number.isFinite(observedStart) && observedStart > 0
    && !(rootMessage.revisionCount && !index.byId.has(canonicalEventId));
  const hasEndTime = state === 'finalized' && endedAt !== undefined && Number.isFinite(endedAt) && endedAt > observedStart;
  const turnTiming = hasTiming
    ? { startedAt: observedStart, ...(hasEndTime ? { endedAt } : {}) }
    : undefined;

  const sourceEventIds = [...new Set(
    entries.flatMap((entry) => messageEventIds(entry.message)),
  )];

  const message: DisplayMessage = {
    ...rootMessage,
    id: turnId,
    eventId: rootMessage.eventId ?? rootMessage.id,
    canonicalEventId,
    latestEventId: latest,
    latestTopLevelEventId: latestTopLevel ?? latestTopLevelEventId ?? undefined,
    sourceEventIds,
    turnId,
    turnState: state,
    runCompleted: latestEnding?.payload?.kind === 'completed',
    turnTiming,
    detached,
    content: answerText,
    stageMarkdown: stageMarkdown !== answerText ? stageMarkdown : undefined,
    answerRawContent: answer?.message.rawContent,
    formattedContent: undefined,
    timestamp: superseded || supplementOf(rootMessage) ? observedStart : answer?.message.timestamp ?? lastEventAt,
    type: 'm.text',
    isStreaming: streaming,
    continuedToolActive: superseded && !runEnded && processBlocks.some(block => block.type === 'tool_call'
      && block.payload?.confidence !== 'low' && ['running', 'in_progress'].includes(String(block.payload?.status))) || undefined,
    hasAnswerPreview: entries.some(entry => isAnswerPreview(entry.message)) || undefined,
    isEdited: lastEntry.message.isEdited ?? rootMessage.isEdited,
    revisionCount: rootMessage.revisionCount ?? lastEntry.message.revisionCount,
    agentStatus: [...entries].reverse().find((entry) => entry.message.agentStatus)?.message.agentStatus,
    precomputedBlocks: !streaming && (expired || laneFinalized || latestEnding)
      ? processBlocks.map(block => block.isStreaming ? { ...block, isStreaming: false } : block)
      : processBlocks,
    replyCount: rootMessage.replyCount,
    replyToEventId: answer?.message.replyToEventId ?? rootMessage.replyToEventId,
    threadId: rootMessage.threadId,
    threadParticipants: rootMessage.threadId
      ? index.threadParticipants.get(rootMessage.threadId)
        ? [...(index.threadParticipants.get(rootMessage.threadId) as Set<string>)]
        : undefined
      : undefined,
  };

  // A missing root has no event to edit/delete; keep the first loaded reply id
  // as the action target while the synthetic root id anchors the thread.
  if (detached) {
    message.eventId = rootMessage.eventId ?? rootMessage.id;
  }

  const turn: ChatTurn = {
    turnId,
    sender: rootMessage.sender,
    runtime: open.profile,
    state,
    canonicalEventId,
    latestEventId: latest,
    latestTopLevelEventId: latestTopLevel ?? latestTopLevelEventId,
    sourceEventIds,
    detached,
    startedAt,
    lastEventAt,
  };

  return { message, turn };
}

function basenameOf(url: string | undefined, body: string | undefined): string | null {
  const source = (url ?? '').split(/[?#]/)[0];
  const path = decodeURIComponent(source.split('/').pop() ?? '').trim();
  const nameFromBody = (body ?? '').trim();
  // Uploads carry the filename in the body and an opaque mxc media id in the
  // URL, so the body wins whenever it looks like a real filename.
  if (nameFromBody.length >= 4 && /^[^/\\]{3,}\.[A-Za-z0-9]{1,8}$/.test(nameFromBody)) {
    return nameFromBody;
  }
  if (path.length >= 4 && /\.[A-Za-z0-9]{1,8}$/.test(path)) return path;
  const bodyMatch = (body ?? '').match(/\[(?:File|Image|Video|Audio):\s*([^\]]+)\]/i);
  if (bodyMatch) {
    const name = bodyMatch[1].trim().split('/').pop() ?? '';
    return name.length >= 4 ? name : null;
  }
  return null;
}

/**
 * Top-level media carries no relation to the turn it belongs to. Associate it
 * (sourceEventIds) with the turn when exactly one turn of the same sender
 * mentions the unique filename. The media event always keeps its own tile:
 * its msgtype is what renders the image/video preview, which a folded text
 * turn cannot reproduce.
 */
function associateTopLevelMedia(
  messages: DisplayMessage[],
  turns: ChatTurn[],
): DisplayMessage[] {
  const media = messages.filter((message) =>
    !!message.mediaUrl
    && !message.isMe
    && !message.isThreadReply
    && !message.detached);
  if (media.length === 0) return messages;

  const turnText = new Map<string, string>();
  for (const message of messages) {
    if (!message.turnId) continue;
    const blocks = message.precomputedBlocks ?? [];
    turnText.set(
      message.turnId,
      [message.content, ...blocks.map((block) => block.text ?? '')].join('\n'),
    );
  }
  const windows = new Map(turns.map((turn) => [turn.turnId, turn]));

  for (const file of media) {
    const name = basenameOf(file.mediaUrl, file.content);
    if (!name) continue;
    const sameName = media.filter((candidate) => basenameOf(candidate.mediaUrl, candidate.content) === name);
    if (sameName.length !== 1) continue;
    const candidates = messages.filter((candidate) => {
      if (!candidate.turnId || candidate.sender !== file.sender || candidate.mediaUrl) return false;
      const window = windows.get(candidate.turnId);
      const startedAt = window?.startedAt ?? candidate.timestamp;
      const lastEventAt = window?.lastEventAt ?? candidate.timestamp;
      if (file.timestamp < startedAt - MEDIA_PAIR_MAX_GAP_MS) return false;
      if (file.timestamp > lastEventAt + MEDIA_PAIR_MAX_GAP_MS) return false;
      return (turnText.get(candidate.turnId) ?? '').includes(name);
    });
    if (candidates.length !== 1) continue;
    const target = candidates[0];
    target.sourceEventIds = [...new Set([
      ...(target.sourceEventIds ?? []),
      ...messageEventIds(file),
    ])];
  }

  return messages;
}
