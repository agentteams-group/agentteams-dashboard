// Matrix Client-Server API Client
// All requests go through Next.js API proxy routes to the Matrix homeserver

import { FILE_REFS_CONTENT_KEY, type FileRefsPayload } from '@/lib/file-refs';
import { apiUrl } from '@/lib/api-base';
import { CONTROL_KEY, type DirectControl } from './direct-execution';
import { GROUP_CONTROL_EVENT, type GroupControl } from './group-execution';
import type { ConfirmationAnswerField } from '@/components/dashboard/sections/chat/confirmation-reply';
import {
  detectSearchUnsupported,
  parseRoomSearchResponse,
  searchErrorMessage,
  type RoomSearchResult,
} from '@/lib/matrix-search';
import { $t } from '@/lib/i18n';

export interface ArchivedRoom {
  room_id: string;
  name: string | null;
  joined_member_count: number;
  can_archive: boolean;
  can_delete: boolean;
  room_meta: { teamName?: string; teamAdmin?: { userId?: string }; humanMembers?: { userId?: string }[]; roomKind?: string } | null;
}

export interface ArchivedRoomFilters {
  team?: string;
  team_admin?: string;
  human_member?: string;
}

export interface RoomArchiveStatus {
  is_task_room: boolean;
  archived: boolean;
  can_archive: boolean;
  can_delete: boolean;
}

export interface MatrixLoginResponse {
  access_token: string;
  user_id: string;
  home_server: string;
  device_id: string;
}

export interface MatrixEvent {
  event_id: string;
  sender: string;
  content: {
    msgtype?: string;
    body?: unknown;
    format?: string;
    formatted_body?: string;
    membership?: string;
    displayname?: string;
    avatar_url?: string;
    name?: string;
    topic?: string;
    url?: string;
    info?: { mimetype?: string; size?: number; w?: number; h?: number };
    user_ids?: string[];
  } & Record<string, unknown>;
  type: string;
  origin_server_ts: number;
  /**
   * Only events returned by `/search` (and server pushes) carry this field; the timeline endpoint doesn't, since the room
   * is already in the request path. Cross-room search relies on it to map hits back to the specific chat.
   */
  room_id?: string;
  state_key?: string;
  unsigned?: Record<string, unknown>;
}

export interface MatrixJoinedRoom {
  timeline: {
    events: MatrixEvent[];
    limited: boolean;
    prev_batch: string;
  };
  state: {
    events: MatrixEvent[];
  };
  ephemeral?: {
    events: MatrixEvent[];
  };
  summary: {
    heroes?: string[];
    joined_member_count?: number;
    invited_member_count?: number;
  };
  unread_notifications?: {
    highlight_count: number;
    notification_count: number;
  };
}

export interface MatrixSyncResponse {
  next_batch: string;
  rooms?: {
    join?: Record<string, MatrixJoinedRoom>;
    /** Map of roomId → invite snapshot. Each entry carries at least an
     *  `invite_state.events` array with the invite event (m.room.member
     *  with membership=invite) and the canonical m.room.name state event
     *  for the sidebar's "from <name>" line. The previous loose
     *  `Record<string, unknown>` lost the sender field on the client. */
    invite?: Record<string, MatrixInviteRoom>;
    leave?: Record<string, unknown>;
  };
  presence?: { events: MatrixEvent[] };
  account_data?: { events: MatrixEvent[] };
  ephemeral?: { events: MatrixEvent[] };
}

/** Shape of a single entry in `rooms.invite` from a /sync response. */
export interface MatrixInviteRoom {
  invite_state?: { events?: MatrixEvent[] };
}

export interface MatrixMessagesResponse {
  chunk: MatrixEvent[];
  start: string;
  end: string;
}

export interface MatrixRelationsResponse {
  chunk: MatrixEvent[];
  next_batch?: string;
}

export interface MatrixReadMarker {
  event_id?: string;
  /** Server timestamp of the last read event, if known. */
  origin_server_ts?: number;
}

export interface MatrixMembersResponse {
  chunk: MatrixEvent[];
}

export interface MatrixJoinedRoomsResponse {
  joined_rooms: string[];
}

export interface MatrixRoomStateEvent {
  event_id?: string;
  type: string;
  state_key: string;
  content: Record<string, unknown>;
  sender?: string;
}

function buildHeaders(accessToken?: string, extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  if (accessToken) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }
  return headers;
}

function buildMatrixUrl(path: string, params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) search.set(k, String(v));
  }
  const qs = search.toString();
  const base = apiUrl(path);
  return qs ? `${base}?${qs}` : base;
}

async function throwIfNotOk(res: Response, fallback: string): Promise<void> {
  if (res.ok) return;
  const data = await res.json().catch(() => ({}));
  const errcode = typeof data.errcode === 'string' ? data.errcode : undefined;
  const error = typeof data.error === 'string' ? data.error : typeof data.message === 'string' ? data.message : fallback;
  const retryAfterMs =
    typeof data.retry_after_ms === 'number'
      ? data.retry_after_ms
      : typeof data.retry_after_ms === 'string'
        ? Number(data.retry_after_ms)
        : undefined;
  throw new MatrixRequestError(error, errcode, res.status, retryAfterMs);
}

/**
 * Structured Matrix Client-Server error. Carries the standard `errcode`
 * (e.g. M_LIMIT_EXCEEDED), the HTTP status and — when the homeserver throttles
 * the client — the suggested `retry_after_ms` so the UI can surface a
 * "rate limited, retry in Ns" hint inside the conversation.
 */
export class MatrixRequestError extends Error {
  readonly errcode: string | undefined;
  readonly status: number;
  readonly retryAfterMs: number | undefined;

  constructor(message: string, errcode: string | undefined, status: number, retryAfterMs?: number) {
    super(message);
    this.name = 'MatrixRequestError';
    this.errcode = errcode;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }

  get isRateLimited(): boolean {
    return this.errcode === 'M_LIMIT_EXCEEDED' || this.status === 429;
  }
}

/**
 * Number of milliseconds until the rate limit lifts, bounded to a sane window
 * so the UI never shows a multi-hour countdown. Falls back to a 30s default.
 */
export function getRateLimitRetryDelay(err: unknown): number {
  if (err instanceof MatrixRequestError && err.isRateLimited && err.retryAfterMs) {
    return Math.min(err.retryAfterMs, 5 * 60 * 1000);
  }
  return 30 * 1000;
}

export const matrixApi = {
  login: async (homeserver: string, username: string, password: string): Promise<MatrixLoginResponse> => {
    const res = await fetch(apiUrl('/api/matrix/login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ homeserver, username, password }),
    });
    await throwIfNotOk(res, $t('lib.matrix-api.matrixApi.6'));
    return res.json();
  },

  sync: async (
    homeserver: string,
    accessToken: string,
    since?: string,
    timeout = 30000,
    filter?: string,
  ): Promise<MatrixSyncResponse> => {
    const url = buildMatrixUrl('/api/matrix/sync', { homeserver, timeout, since, filter });
    const res = await fetch(url, { headers: buildHeaders(accessToken) });
    await throwIfNotOk(res, $t('lib.matrix-api.matrixApi.7'));
    return res.json();
  },

  getJoinedRooms: async (homeserver: string, accessToken: string): Promise<MatrixJoinedRoomsResponse> => {
    const url = buildMatrixUrl('/api/matrix/joined-rooms', { homeserver });
    const res = await fetch(url, { headers: buildHeaders(accessToken) });
    await throwIfNotOk(res, $t('lib.matrix-api.matrixApi.8'));
    return res.json();
  },

  getArchivedRooms: async (homeserver: string, accessToken: string, filters: ArchivedRoomFilters = {}): Promise<{ rooms: ArchivedRoom[] }> => {
    const res = await fetch(buildMatrixUrl('/api/matrix/archived-rooms', { homeserver, ...filters }), { headers: buildHeaders(accessToken), cache: 'no-store' });
    await throwIfNotOk(res, $t('lib.matrix-api.matrixApi.1'));
    return res.json();
  },

  getRoomArchiveStatus: async (homeserver: string, accessToken: string, roomId: string): Promise<RoomArchiveStatus> => {
    const res = await fetch(buildMatrixUrl(`/api/matrix/rooms/${encodeURIComponent(roomId)}/archive`, { homeserver }), { headers: buildHeaders(accessToken), cache: 'no-store' });
    await throwIfNotOk(res, $t('lib.matrix-api.matrixApi.2'));
    return res.json();
  },

  setRoomArchived: async (homeserver: string, accessToken: string, roomId: string, archived: boolean): Promise<void> => {
    const res = await fetch(buildMatrixUrl(`/api/matrix/rooms/${encodeURIComponent(roomId)}/${archived ? 'archive' : 'unarchive'}`, { homeserver }), { method: 'POST', headers: buildHeaders(accessToken) });
    await throwIfNotOk(res, archived ? $t('lib.matrix-api.matrixApi.3') : $t('lib.matrix-api.matrixApi.4'));
  },

  deleteArchivedRoom: async (homeserver: string, accessToken: string, roomId: string): Promise<void> => {
    const res = await fetch(buildMatrixUrl(`/api/matrix/rooms/${encodeURIComponent(roomId)}/delete`, { homeserver }), { method: 'POST', headers: buildHeaders(accessToken) });
    await throwIfNotOk(res, $t('lib.matrix-api.matrixApi.5'));
  },

  joinRoom: async (homeserver: string, accessToken: string, roomId: string): Promise<MatrixJoinedRoom> => {
    // F-6 / 需求 4.5: this goes through the dashboard server-side proxy
    // so the homeserver allowlist + audit log stay on the server. Client-Server
    // spec: POST /join/{roomIdOrAlias} accepts both `!room:hs` and `#alias:hs`.
    const url = buildMatrixUrl(
      `/api/matrix/rooms/${encodeURIComponent(roomId)}/join`,
      { homeserver },
    );
    const res = await fetch(url, {
      method: 'POST',
      headers: { ...buildHeaders(accessToken), 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    await throwIfNotOk(res, $t('lib.matrix-api.matrixApi.9'));
    return res.json();
  },

  leaveRoom: async (homeserver: string, accessToken: string, roomId: string): Promise<unknown> => {
    const url = buildMatrixUrl(
      `/api/matrix/rooms/${encodeURIComponent(roomId)}/leave`,
      { homeserver },
    );
    const res = await fetch(url, {
      method: 'POST',
      headers: { ...buildHeaders(accessToken), 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    await throwIfNotOk(res, $t('lib.matrix-api.matrixApi.10'));
    return res.json();
  },

  getRoomMessages: async (
    homeserver: string,
    accessToken: string,
    roomId: string,
    options: { dir?: string; limit?: number; from?: string } = {}
  ): Promise<MatrixMessagesResponse> => {
    const url = buildMatrixUrl(
      `/api/matrix/rooms/${encodeURIComponent(roomId)}/messages`,
      { homeserver, dir: options.dir || 'b', limit: options.limit || 50, from: options.from }
    );
    const res = await fetch(url, { headers: buildHeaders(accessToken) });
    await throwIfNotOk(res, $t('lib.matrix-api.matrixApi.11'));
    return res.json();
  },

  /**
   * Full-text room content search (plan v3 B-1). Proxied upstream via `/api/matrix/search`
   * `/_matrix/client/v3/search`。
   *
   * Unlike other methods in this file, 4xx does **not** throw here: operators can turn off Synapse's search index,
   * which is a missing capability rather than a failed call, so return `unsupported: true` for the UI to show a degradation
   * notice and fall back to local matching. Expired login (401/403) and upstream failures still throw; they mustn't masquerade as degradation.
   */
  searchRoomMessages: async (
    homeserver: string,
    accessToken: string,
    roomId: string | null,
    term: string,
    options: { limit?: number; from?: string } = {}
  ): Promise<RoomSearchResult> => {
    // The filter JSON is assembled by the /api/matrix/search proxy from whitelisted params (see buildRoomSearchFilter);
    // the client never touches upstream query syntax. roomId null means no room restriction (cross-room search).
    const url = buildMatrixUrl('/api/matrix/search', {
      homeserver,
      room_id: roomId ?? undefined,
      search_term: term,
      limit: options.limit ?? 50,
      next_batch: options.from,
    });
    const res = await fetch(url, { headers: buildHeaders(accessToken) });
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }

    if (detectSearchUnsupported(res.status, body)) {
      return { hits: [], unsupported: true, reason: searchErrorMessage(body) };
    }
    if (!res.ok) {
      throw new Error($t('lib.matrix-api.matrixApi.12', res.status));
    }
    return parseRoomSearchResponse(body);
  },

  getRoomEvent: async (homeserver: string, accessToken: string, roomId: string, eventId: string): Promise<MatrixEvent> => {
    const url = buildMatrixUrl(`/api/matrix/rooms/${encodeURIComponent(roomId)}/event/${encodeURIComponent(eventId)}`, { homeserver });
    const response = await fetch(url, { headers: buildHeaders(accessToken) });
    await throwIfNotOk(response, $t('lib.matrix-api.matrixApi.13'));
    return response.json();
  },

  getRoomRelations: async (
    homeserver: string,
    accessToken: string,
    roomId: string,
    eventId: string,
    relType = 'm.thread',
    options: { limit?: number; from?: string } = {}
  ): Promise<MatrixRelationsResponse> => {
    const url = buildMatrixUrl(
      `/api/matrix/rooms/${encodeURIComponent(roomId)}/relations/${encodeURIComponent(eventId)}/${relType}`,
      { homeserver, limit: options.limit || 30, from: options.from }
    );
    const res = await fetch(url, { headers: buildHeaders(accessToken) });
    await throwIfNotOk(res, $t('lib.matrix-api.matrixApi.14'));
    return res.json();
  },

  getReadMarker: async (
    homeserver: string,
    accessToken: string,
    userId: string,
    roomId: string
  ): Promise<MatrixReadMarker> => {
    const url = buildMatrixUrl(
      `/api/matrix/rooms/${encodeURIComponent(roomId)}/read-marker`,
      { homeserver, userId }
    );
    const res = await fetch(url, { headers: buildHeaders(accessToken) });
    await throwIfNotOk(res, $t('lib.matrix-api.matrixApi.15'));
    return res.json();
  },

  setReadMarker: async (
    homeserver: string,
    accessToken: string,
    userId: string,
    roomId: string,
    eventId: string
  ): Promise<void> => {
    const url = buildMatrixUrl(
      `/api/matrix/rooms/${encodeURIComponent(roomId)}/read-marker`,
      { homeserver, userId }
    );
    const res = await fetch(url, {
      method: 'PUT',
      headers: buildHeaders(accessToken, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ event_id: eventId }),
    });
    await throwIfNotOk(res, $t('lib.matrix-api.matrixApi.16'));
  },

  /**
   * Send an m.read receipt so the homeserver clears the unread counter and
   * other members see our read position. Best-effort: failures are logged by
   * the caller and never disturb the UI.
   */
  sendReadReceipt: async (
    homeserver: string,
    accessToken: string,
    roomId: string,
    eventId: string
  ): Promise<void> => {
    const url = buildMatrixUrl(
      `/api/matrix/rooms/${encodeURIComponent(roomId)}/receipt`,
      { homeserver }
    );
    const res = await fetch(url, {
      method: 'POST',
      headers: buildHeaders(accessToken, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ eventId }),
    });
    await throwIfNotOk(res, $t('lib.matrix-api.matrixApi.17'));
  },

  getRoomMembers: async (homeserver: string, accessToken: string, roomId: string): Promise<MatrixMembersResponse> => {
    const url = buildMatrixUrl(`/api/matrix/rooms/${encodeURIComponent(roomId)}/members`, { homeserver });
    const res = await fetch(url, { headers: buildHeaders(accessToken) });
    await throwIfNotOk(res, $t('lib.matrix-api.matrixApi.18'));
    return res.json();
  },

  getRoomState: async (homeserver: string, accessToken: string, roomId: string): Promise<MatrixRoomStateEvent[]> => {
    const url = buildMatrixUrl(`/api/matrix/rooms/${encodeURIComponent(roomId)}/state`, { homeserver });
    const res = await fetch(url, { headers: buildHeaders(accessToken) });
    await throwIfNotOk(res, $t('lib.matrix-api.matrixApi.19'));
    return res.json();
  },

  sendTyping: async (
    homeserver: string,
    accessToken: string,
    roomId: string,
    userId: string,
    typing: boolean,
    timeout = 30000
  ): Promise<void> => {
    const url = buildMatrixUrl(
      `/api/matrix/rooms/${encodeURIComponent(roomId)}/typing/${encodeURIComponent(userId)}`,
      { homeserver }
    );
    const res = await fetch(url, {
      method: 'PUT',
      headers: buildHeaders(accessToken, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ typing, timeout }),
    });
    // Typing notifications are fire-and-forget, don't throw on error
    if (!res.ok) {
      console.warn('Failed to send typing notification:', res.status);
    }
  },

  uploadMedia: async (
    homeserver: string,
    accessToken: string,
    roomId: string,
    file: File
  ): Promise<{ content_uri: string }> => {
    const url = buildMatrixUrl(`/api/matrix/rooms/${encodeURIComponent(roomId)}/upload`, { homeserver });
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${accessToken}` },
      body: formData,
    });
    await throwIfNotOk(res, $t('lib.matrix-api.matrixApi.20'));
    return res.json();
  },

  sendMessage: async (
    homeserver: string,
    accessToken: string,
    roomId: string,
    body: string,
    options: { 'com.agentteams.answer'?: ConfirmationAnswerField; [CONTROL_KEY]?: DirectControl; [GROUP_CONTROL_EVENT]?: GroupControl; [FILE_REFS_CONTENT_KEY]?: FileRefsPayload; msgtype?: string; format?: string; formattedBody?: string; url?: string; info?: Record<string, unknown>; mentions?: { user_ids: string[] }; relatesTo?: { rel_type?: string; event_id?: string; 'm.in_reply_to'?: { event_id: string } }; newContent?: Record<string, unknown>; trackReadStatus?: boolean; agentUserIds?: string[]; humanUserIds?: string[] } = {}
  ): Promise<{ event_id: string }> => {
    const url = buildMatrixUrl(`/api/matrix/rooms/${encodeURIComponent(roomId)}/send`, { homeserver });
    const messageBody: Record<string, unknown> = {
      msgtype: options.msgtype || 'm.text',
      body,
    };
    if (options.trackReadStatus) {
      messageBody.track_read_status = true;
      messageBody.agent_user_ids = options.agentUserIds || [];
      messageBody.human_user_ids = options.humanUserIds || [];
    }
    if (options.format) messageBody.format = options.format;
    if (options.formattedBody) messageBody.formatted_body = options.formattedBody;
    if (options.url) messageBody.url = options.url;
    if (options.info) messageBody.info = options.info;
    if (options[CONTROL_KEY]) messageBody[CONTROL_KEY] = options[CONTROL_KEY];
    if (options[GROUP_CONTROL_EVENT]) messageBody[GROUP_CONTROL_EVENT] = options[GROUP_CONTROL_EVENT];
    if (options['com.agentteams.answer']) messageBody['com.agentteams.answer'] = options['com.agentteams.answer'];
    if (options[FILE_REFS_CONTENT_KEY]) messageBody[FILE_REFS_CONTENT_KEY] = options[FILE_REFS_CONTENT_KEY];
    if (options.mentions) messageBody['m.mentions'] = options.mentions;
    // Thread replies carry an m.thread relation pointing at the root event.
    if (options.relatesTo) messageBody['m.relates_to'] = options.relatesTo;
    // Edits carry the replacement content under m.new_content.
    if (options.newContent) messageBody['m.new_content'] = options.newContent;
    const res = await fetch(url, {
      method: 'PUT',
      headers: buildHeaders(accessToken, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(messageBody),
    });
    await throwIfNotOk(res, $t('lib.matrix-api.matrixApi.21'));
    return res.json();
  },

  /**
   * Edit an existing message by sending an m.replace relation. The body sent
   * to the homeserver is the spec-mandated "* <new body>" fallback while the
   * real content lives in m.new_content.
   */
  editMessage: async (
    homeserver: string,
    accessToken: string,
    roomId: string,
    eventId: string,
    body: string,
    options: { msgtype?: string; format?: string; formattedBody?: string; mentions?: { user_ids: string[] } } = {}
  ): Promise<{ event_id: string }> => {
    const { msgtype = 'm.text', format = 'org.matrix.custom.html', formattedBody, mentions } = options;
    const newContent: Record<string, unknown> = { msgtype, body };
    if (formattedBody) {
      newContent.format = format;
      newContent.formatted_body = formattedBody;
    }
    return matrixApi.sendMessage(homeserver, accessToken, roomId, `* ${body}`, {
      msgtype,
      format: formattedBody ? format : undefined,
      formattedBody,
      mentions,
      relatesTo: { rel_type: 'm.replace', event_id: eventId },
      newContent,
    });
  },

  /** Redact (delete) a message via m.room.redaction. */
  redactMessage: async (
    homeserver: string,
    accessToken: string,
    roomId: string,
    eventId: string,
    reason?: string
  ): Promise<{ event_id: string }> => {
    const url = buildMatrixUrl(
      `/api/matrix/rooms/${encodeURIComponent(roomId)}/redact/${encodeURIComponent(eventId)}`,
      { homeserver }
    );
    const res = await fetch(url, {
      method: 'PUT',
      headers: buildHeaders(accessToken, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(reason ? { reason } : {}),
    });
    await throwIfNotOk(res, $t('lib.matrix-api.matrixApi.22'));
    return res.json();
  },
};
