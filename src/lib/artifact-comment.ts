/**
 * Artifact anchored comments over Matrix messages (PRD F6.2/F6.3).
 *
 * Comments are carried by m.room.message (body enters the room timeline = results accumulate in the conversation flow),
 * anchor metadata goes in the custom content key `com.agentteams.artifact_comment`
 * (Stateless-safe: zero server storage domains). Resolved state is an appended
 * event with action=resolve (history stays traceable, original comment not overwritten). Batch dispatch (F6.3, G2 degradation)
 * generates a structured instruction message sent back to the room for the Manager to consume.
 */

import { matrixProxyFetch } from './matrix-write';
import { $t } from '@/lib/i18n';

export const ARTIFACT_COMMENT_CONTENT_KEY = 'com.agentteams.artifact_comment';

/** Structured content key for batch dispatch (E-2): the Manager can create tasks from it; without the contract the body remains readable. */
export const COMMENT_DISPATCH_CONTENT_KEY = 'com.agentteams.comment_dispatch';

/** Image anchor: relative coordinates (0–1, origin top-left), independent of display size. */
export interface ArtifactCoordinate {
  x: number;
  y: number;
}

export interface ArtifactComment {
  /** Artifact identifier (file name/path). */
  artifact: string;
  /** Line anchor (text artifacts; default = whole file). */
  line?: number;
  /** Coordinate anchor (image artifacts). */
  coordinate?: ArtifactCoordinate;
  body: string;
  author: string;
  ts: number;
  /** Appended event type: default = the comment itself; resolve = mark resolved. */
  action?: 'comment' | 'resolve';
  /** Timestamp of the original comment a resolve event points to. */
  resolvesTs?: number;
}

interface MatrixChunkEvent {
  type?: unknown;
  content?: Record<string, unknown>;
  origin_server_ts?: unknown;
  sender?: unknown;
  event_id?: unknown;
}

function asString(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

/** Extract artifact comments from a /messages response chunk (ascending by time, malformed dropped). */
export function parseArtifactComments(chunk: unknown): ArtifactComment[] {
  if (!chunk || typeof chunk !== 'object' || !Array.isArray((chunk as { chunk?: unknown }).chunk)) {
    return [];
  }
  const events = (chunk as { chunk: unknown[] }).chunk;
  const comments: ArtifactComment[] = [];
  for (const raw of events) {
    if (!raw || typeof raw !== 'object') continue;
    const event = raw as MatrixChunkEvent;
    if (event.type !== 'm.room.message') continue;
    const meta = event.content?.[ARTIFACT_COMMENT_CONTENT_KEY];
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) continue;
    const m = meta as Record<string, unknown>;
    const artifact = asString(m.artifact);
    const author = asString(m.author) ?? asString(event.sender);
    const body = asString(event.content?.body) ?? asString(m.body);
    const ts = typeof event.origin_server_ts === 'number' ? event.origin_server_ts : undefined;
    if (!artifact || !author || ts === undefined) continue;
    const action = m.action === 'resolve' ? 'resolve' : 'comment';
    const coordinate = parseCoordinate(m.coordinate);
    comments.push({
      artifact,
      ...(typeof m.line === 'number' ? { line: m.line } : {}),
      ...(coordinate ? { coordinate } : {}),
      body: body ?? '',
      author,
      ts,
      action,
      ...(typeof m.resolves_ts === 'number' ? { resolvesTs: m.resolves_ts } : {}),
    });
  }
  return comments.sort((a, b) => a.ts - b.ts);
}

/** Comment list → view state: comments + resolution traced back (resolve events merged by resolves_ts). */
export function resolveCommentThreads(
  comments: ArtifactComment[]
): Array<ArtifactComment & { resolvedBy?: string; resolvedAt?: number }> {
  const resolvesByTs = new Map<number, ArtifactComment>();
  for (const c of comments) {
    if (c.action === 'resolve' && c.resolvesTs !== undefined) {
      resolvesByTs.set(c.resolvesTs, c);
    }
  }
  return comments
    .filter((c) => c.action === 'comment')
    .map((c) => {
      const resolution = resolvesByTs.get(c.ts);
      return resolution
        ? { ...c, resolvedBy: resolution.author, resolvedAt: resolution.ts }
        : c;
    });
}

interface SendArtifactCommentInput {
  roomId: string;
  artifact: string;
  body: string;
  author: string;
  line?: number;
  /** Image coordinate anchor (E-1): relative coordinates 0–1. */
  coordinate?: ArtifactCoordinate;
  action?: 'comment' | 'resolve';
  resolvesTs?: number;
}

/** Coordinates must be finite numbers within 0–1; out-of-range/dirty values are dropped, no fake anchor invented. */
function parseCoordinate(raw: unknown): ArtifactCoordinate | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const c = raw as Record<string, unknown>;
  const x = typeof c.x === 'number' ? c.x : NaN;
  const y = typeof c.y === 'number' ? c.y : NaN;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
  if (x < 0 || x > 1 || y < 0 || y > 1) return undefined;
  return { x, y };
}

/** Readable anchor label: line / coordinates / full text (shared by list badges and dispatch body). */
export function commentAnchorLabel(
  comment: Pick<ArtifactComment, 'line' | 'coordinate'>,
): string {
  if (comment.line !== undefined) return `L${comment.line}`;
  if (comment.coordinate) {
    return `(${Math.round(comment.coordinate.x * 100)}%, ${Math.round(comment.coordinate.y * 100)}%)`;
  }
  return $t('lib.artifact-comment.commentAnchorLabel.1');
}

/**
 * Artifact-side aggregation (E-1): group the whole room's comments by artifact and merge resolved state,
 * so artifact detail just takes its own group without re-filtering in the render layer.
 */
export function groupCommentsByArtifact(
  comments: ArtifactComment[],
): Map<string, Array<ArtifactComment & { resolvedBy?: string; resolvedAt?: number }>> {
  const grouped = new Map<string, ArtifactComment[]>();
  for (const comment of comments) {
    const list = grouped.get(comment.artifact) ?? [];
    list.push(comment);
    grouped.set(comment.artifact, list);
  }
  const out = new Map<string, Array<ArtifactComment & { resolvedBy?: string; resolvedAt?: number }>>();
  for (const [artifact, list] of grouped) {
    out.set(artifact, resolveCommentThreads(list));
  }
  return out;
}

/** Send a comment (body into the timeline, metadata into the custom content key). */
export async function sendArtifactComment(input: SendArtifactCommentInput): Promise<void> {
  const coordinate = input.coordinate ? parseCoordinate(input.coordinate) : undefined;
  const meta: Record<string, unknown> = {
    artifact: input.artifact,
    author: input.author,
    ...(input.line !== undefined ? { line: input.line } : {}),
    ...(coordinate ? { coordinate } : {}),
    ...(input.action === 'resolve' ? { action: 'resolve', resolves_ts: input.resolvesTs } : {}),
  };
  const anchorText =
    input.line !== undefined
      ? `L${input.line} `
      : coordinate
        ? `(${Math.round(coordinate.x * 100)}%, ${Math.round(coordinate.y * 100)}%) `
        : '';
  const res = await matrixProxyFetch(`/api/matrix/rooms/${encodeURIComponent(input.roomId)}/send`, {
    method: 'PUT',
    body: JSON.stringify({
      msgtype: 'm.text',
      body:
        input.action === 'resolve'
          ? $t('lib.artifact-comment.sendArtifactComment.1', input.artifact, anchorText.trim())
          : $t('lib.artifact-comment.sendArtifactComment.2', anchorText, input.artifact, input.body),
      'com.agentteams.artifact_comment': meta,
    }),
  });
  if (!res.ok) throw new Error($t('lib.artifact-comment.sendArtifactComment.3', res.status));
}

export interface CommentDispatchPayload {
  assignee: string;
  artifact: string;
  dispatchedBy: string;
  comments: Array<{
    ts: number;
    body: string;
    author: string;
    line?: number;
    coordinate?: ArtifactCoordinate;
  }>;
}

/**
 * Batch dispatch (E-2 / PRD F6.3, G2 degradation): the body is a structured instruction the Manager can read directly,
 * and also carries a `com.agentteams.comment_dispatch` structured payload (without an upstream task-creation contract,
 * consumers can still parse by field; the human-readable body is never lost).
 */
export async function sendCommentDispatch(input: {
  roomId: string;
  artifact: string;
  assignee: string;
  comments: ArtifactComment[];
  dispatchedBy: string;
}): Promise<void> {
  const assignee = input.assignee.trim();
  if (!assignee) throw new Error($t('lib.artifact-comment.sendCommentDispatch.1'));
  if (input.comments.length === 0) throw new Error($t('lib.artifact-comment.sendCommentDispatch.2'));
  const payload: CommentDispatchPayload = {
    assignee,
    artifact: input.artifact,
    dispatchedBy: input.dispatchedBy,
    comments: input.comments.map((comment) => ({
      ts: comment.ts,
      body: comment.body,
      author: comment.author,
      ...(comment.line !== undefined ? { line: comment.line } : {}),
      ...(comment.coordinate ? { coordinate: comment.coordinate } : {}),
    })),
  };
  const lines = input.comments.map(
    (comment, index) => $t('lib.artifact-comment.sendCommentDispatch.3', index + 1, commentAnchorLabel(comment), comment.body, comment.author),
  );
  const body = [
    $t('lib.artifact-comment.sendCommentDispatch.4', assignee),
    $t('lib.artifact-comment.sendCommentDispatch.5', input.artifact, input.comments.length),
    '',
    ...lines,
  ].join('\n');
  const res = await matrixProxyFetch(`/api/matrix/rooms/${encodeURIComponent(input.roomId)}/send`, {
    method: 'PUT',
    body: JSON.stringify({
      msgtype: 'm.text',
      body,
      [COMMENT_DISPATCH_CONTENT_KEY]: payload,
    }),
  });
  if (!res.ok) throw new Error($t('lib.artifact-comment.sendCommentDispatch.6', res.status));
}

/** Send a plain text message (degradation channel for F6.3 batch dispatch). */
export async function sendRoomText(roomId: string, body: string): Promise<void> {
  const res = await matrixProxyFetch(`/api/matrix/rooms/${encodeURIComponent(roomId)}/send`, {
    method: 'PUT',
    body: JSON.stringify({ msgtype: 'm.text', body }),
  });
  if (!res.ok) throw new Error($t('lib.artifact-comment.sendRoomText.1', res.status));
}
