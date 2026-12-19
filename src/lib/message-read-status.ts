import type { MatrixEvent } from './matrix-api';

export const READ_AUDIENCE_KEY = 'com.agentteams.read_audience';
export const SESSION_RECEIPT_TYPE = 'com.agentteams.session_receipt';
export const GROUP_CONTROL_ACK = 'com.agentteams.group_control_ack';

export interface ReadMember {
  userId: string;
  displayName: string;
  state: 'read' | 'unread';
  kind: 'agent' | 'human';
}

interface ReadMessage {
  eventId?: string;
  latestEventId?: string;
  sender: string;
  timestamp?: number;
  threadId?: string;
  rawContent?: Record<string, unknown>;
}

export interface MemberReadPosition {
  eventId: string;
  ts: number;
  eventTimestamp?: number;
  threadId?: string;
}

export function sessionReceiptTarget(event: MatrixEvent): string | null {
  if (event.type !== SESSION_RECEIPT_TYPE || event.content.version !== 1) return null;
  const relation = event.content['m.relates_to'] as { rel_type?: string; event_id?: string } | undefined;
  return relation?.rel_type === SESSION_RECEIPT_TYPE && typeof relation.event_id === 'string'
    && (event.content.status === 'read' || event.content.status === 'received') ? relation.event_id : null;
}

function groupControlReceiptTarget(event: MatrixEvent): string | null {
  if (event.type !== GROUP_CONTROL_ACK || event.unsigned?.redacted_because) return null;
  const { request_event_id: target, version, status, run_id: run } = event.content;
  return version === 1 && (status === 'accepted' || status === 'rejected') && typeof run === 'string' && run.length > 0
    && typeof target === 'string' && target.startsWith('$') ? target : null;
}

export function groupReadReceiptTarget(event: MatrixEvent): string | null {
  return event.content.status === 'accepted' ? groupControlReceiptTarget(event) : null;
}

export function supplementReceiptLabel(message: ReadMessage, evidence: readonly MatrixEvent[]): string | null {
  const content = message.rawContent;
  if (!message.eventId || content?.version !== 1 || content.action !== 'steer' || !Array.isArray(content.targets)
    || content.targets.length === 0 || message.latestEventId && message.latestEventId !== message.eventId) return null;
  const matching = evidence.filter(event => groupControlReceiptTarget(event) === message.eventId);
  let accepted = 0;
  let rejected = 0;
  let ended = false;
  for (const target of content.targets) {
    const receipts = matching.filter(event => target?.agent_id === event.sender && target.run_id === event.content.run_id);
    if (receipts.some(event => event.content.status === 'accepted')) accepted++;
    else if (receipts.some(event => event.content.status === 'rejected')) {
      rejected++;
      ended ||= receipts.some(event => ['run_ended', 'run_ending'].includes(String(event.content.reason)));
    }
  }
  if (content.targets.length === 1) {
    if (accepted) return '已加入当前执行';
    if (rejected) return ended ? '本轮已结束，补充未加入' : '补充被拒绝';
    return '补充待确认';
  }
  return `已加入 ${accepted}/${content.targets.length}` + (rejected ? ` · 已拒绝 ${rejected}` : '');
}

export function groupReadReceipts(events: MatrixEvent[]) {
  const receipts = new Map<string, MatrixEvent[]>();
  const redacted = new Set(events.filter(event => event.type === 'm.room.redaction')
    .map(event => (event as MatrixEvent & { redacts?: string }).redacts ?? event.content.redacts));
  for (const event of events) {
    if (redacted.has(event.event_id)) continue;
    const target = groupControlReceiptTarget(event) ?? sessionReceiptTarget(event);
    if (!target) continue;
    const matches = receipts.get(target) ?? [];
    matches.push(event);
    receipts.set(target, matches);
  }
  return receipts;
}

// Only infer a historical audience when every leading @name is unambiguous.
function addressedMembers(body: unknown, members: Array<{ user_id: string; display_name?: string }>): string[] {
  if (typeof body !== 'string') return [];
  const ids = new Set<string>();
  for (const word of body.trimStart().split(/\s+/u)) {
    if (!word.startsWith('@')) break;
    if (word === '@room') return [];
    const matches = members.filter(member => member && typeof member.user_id === 'string' && (
      member.user_id === word || member.user_id.split(':')[0] === word || '@' + member.display_name === word
    ));
    if (matches.length !== 1) return [];
    ids.add(matches[0].user_id);
  }
  return [...ids];
}

/** Missing support is intentionally invisible, including in the counts. */
export function messageReadMembers(message: ReadMessage, evidence: MatrixEvent[], positions: Record<string, MemberReadPosition>, humanUserIds: string[] = [], agentUserIds: string[] = []): ReadMember[] {
  const audience = message.rawContent?.[READ_AUDIENCE_KEY] as { version?: number; members?: Array<{ user_id: string; display_name?: string; kind?: string }> } | undefined;
  if (audience?.version !== 1 || !Array.isArray(audience.members) || !message.eventId) return [];
  const targetId = message.latestEventId || message.eventId;
  const mentions = message.rawContent?.['m.mentions'] as { user_ids?: string[]; room?: boolean } | undefined;
  const ids = mentions ? mentions.user_ids : addressedMembers(message.rawContent?.body, audience.members);
  const targets = !mentions?.room && Array.isArray(ids) && ids.length ? new Set(ids) : null;
  const executionTargets = message.rawContent?.version === 1 && message.rawContent.action === 'steer'
    && Array.isArray(message.rawContent.targets) ? message.rawContent.targets : [];
  const states = new Map<string, 'read' | 'unread'>();
  for (const event of evidence) {
    if (groupReadReceiptTarget(event) === targetId
      && executionTargets.some(target => target?.agent_id === event.sender && target?.run_id === event.content.run_id)) {
      states.set(event.sender, 'read');
      continue;
    }
    if (sessionReceiptTarget(event) !== targetId) continue;
    if (event.content.status === 'read') states.set(event.sender, 'read');
    else if (!states.has(event.sender)) states.set(event.sender, 'unread');
  }
  const seen = new Set<string>();
  return audience.members.flatMap((member) => {
    if (!member || typeof member.user_id !== 'string' || member.user_id === message.sender || seen.has(member.user_id) || (targets && !targets.has(member.user_id))) return [];
    seen.add(member.user_id);
    let state = states.get(member.user_id);
    if (!state && (member.kind === 'agent' || agentUserIds.includes(member.user_id))) return [];
    if (!state && member.kind !== 'human' && !humanUserIds.includes(member.user_id)) return [];
    const kind = state || member.kind === 'agent' ? 'agent' : 'human';
    if (kind === 'agent' && !state) return [];
    if (kind === 'human') {
      const position = positions[`${member.user_id}|${message.threadId || 'main'}`] || positions[member.user_id];
      const matchingThread = !position?.threadId || position.threadId === (message.threadId || 'main');
      state = position && matchingThread && (position.eventId === targetId || (targetId === message.eventId && position.eventTimestamp !== undefined && message.timestamp !== undefined && position.eventTimestamp > message.timestamp)) ? 'read' : 'unread';
    }
    return [{ userId: member.user_id, displayName: member.display_name || member.user_id.split(':')[0].slice(1), state: state!, kind }];
  });
}

export function messageReadStatusKey(homeserver: string, userId: string | null, roomId: string, eventId: string) {
  return ['message-read-status', homeserver, userId, roomId, eventId] as const;
}
