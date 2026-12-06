import type { MatrixEvent } from '@/lib/matrix-api';

/**
 * Pure logic layer for room content search (plan v3 B-1).
 *
 * Why a separate file: Matrix `/rooms/{id}/messages?filter=` uses RoomEventFilter, which
 * can only filter by type / sender / limit and **does not support text matching** — the early plan's "add a
 * filter param to messages" cannot deliver "find that message from last week". The only full-text route is
 * `/_matrix/client/v3/search`, and operators can disable Synapse's search index (`search_indexing_enabled`), after which
 * it returns an error code rather than empty results. So this file handles: building the filter, parsing the two historical response shapes,
 * and detecting "server doesn't support search" to fall back to matching locally loaded messages.
 */

/** A single hit: the event itself + server-provided relevance (local fallback results have no rank). */
export interface RoomSearchHit {
  event: MatrixEvent;
  rank?: number;
}

/** Result of one search; empty `nextBatch` means no more pages. */
export interface RoomSearchResult {
  hits: RoomSearchHit[];
  nextBatch?: string;
  /** Total hit count reported by the server, used for the "3/17" counter; undefined when unavailable. */
  totalHits?: number;
  /** true = this homeserver has no usable full-text search; the caller should show a degradation notice. */
  unsupported: boolean;
  /** Degradation reason text (the server's error field), set only when unsupported. */
  reason?: string;
}

const SEARCHABLE_TYPES = ['m.room.message'];

/**
 * Builds the filter JSON string for `search`.
 *
 * Writing both is deliberate: `category` + `filter` is the early Client-Server shape (Synapse has always
 * accepted it), `room_events` is the shape recommended by the search API since 1.2; writing only one would degrade
 * into "search everything" on the other kind of server. Room scope relies on `filter.rooms`, which RoomEventFilter recognizes.
 *
 * @param roomId a specific room; null = no room restriction (cross-room search, used by the command palette's `message` entity).
 */
export function buildRoomSearchFilter(roomId: string | null, term: string, limit = 50): string {
  const clamped = Math.max(1, Math.min(100, Math.floor(limit)));
  // With no room restriction we must not add `rooms: []`: on Synapse an empty array means "match no room", not "unlimited".
  const roomScope = roomId ? { rooms: [roomId] } : {};
  return JSON.stringify({
    search_terms: [term],
    category: 'room',
    filter: {
      ...roomScope,
      types: SEARCHABLE_TYPES,
      limit: clamped,
    },
    order_by: 'recent',
    room_events: {
      limit: clamped,
      order_by: 'recent',
      types: SEARCHABLE_TYPES,
      filter: roomScope,
    },
  });
}

/** Server error codes that mean "search capability unavailable" — not "nothing found" but "cannot search". */
const UNSUPPORTED_ERRCODES = new Set([
  'M_SEARCH_DISABLED',
  'M_UNRECOGNIZED',
  'M_INVALID_PARAM',
  'M_UNKNOWN',
]);

function errcodeOf(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const code = (body as { errcode?: unknown }).errcode;
  return typeof code === 'string' ? code : undefined;
}

/** Upstream `error` text (e.g. Synapse's "Searching is not enabled"), quoted directly in the degradation notice. */
export function searchErrorMessage(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const text = (body as { error?: unknown }).error;
  return typeof text === 'string' ? text : undefined;
}

/**
 * Decides whether this failure is "server doesn't support content search" rather than "nothing found" or a "credential/network problem".
 * 404 = route doesn't exist (non-Synapse implementation or blocked by a gateway); 400/405 with the above error codes also count.
 * 401/403/5xx don't count as unsupported: those are login or upstream failures that must be reported as errors, not disguised as degradation.
 */
export function detectSearchUnsupported(status: number, body: unknown): boolean {
  if (status === 404) return true;
  if (status !== 400 && status !== 405) return false;
  const code = errcodeOf(body);
  return code === undefined ? true : UNSUPPORTED_ERRCODES.has(code);
}

interface RawSearchHit {
  event?: MatrixEvent;
  rank?: number;
}

function toHits(raw: unknown): RoomSearchHit[] {
  if (!Array.isArray(raw)) return [];
  const out: RoomSearchHit[] = [];
  for (const item of raw as RawSearchHit[]) {
    // Entries without event_id can't be used to locate a bubble; drop them rather than render empty rows.
    if (!item?.event?.event_id) continue;
    out.push({ event: item.event, rank: typeof item.rank === 'number' ? item.rank : undefined });
  }
  return out;
}

/**
 * Parses a `/search` response. Accepts both shapes:
 * - early: `results.results`
 * - 1.2+：`results.room_events.results`
 * No array available is treated as an empty result, but `unsupported` is left for the caller to decide by HTTP status.
 */
export function parseRoomSearchResponse(body: unknown): RoomSearchResult {
  const results = (body as { results?: Record<string, unknown> } | null)?.results;
  if (!results || typeof results !== 'object') {
    return { hits: [], unsupported: false };
  }

  const scoped = results.room_events as
    | { results?: unknown; next_batch?: unknown; hits?: unknown }
    | undefined;
  const legacy = results as { results?: unknown; next_batch?: unknown };

  const hits = toHits(scoped?.results ?? legacy.results);
  const nextBatch = scoped?.next_batch ?? legacy.next_batch;
  const hitsTotal = scoped?.hits;

  return {
    hits,
    nextBatch: typeof nextBatch === 'string' && nextBatch ? nextBatch : undefined,
    totalHits: typeof hitsTotal === 'number' ? hitsTotal : undefined,
    unsupported: false,
  };
}

/** Builds the proxy path with search params; whitelists only the `filter` and `next_batch` upstream params. */
export function buildSearchProxyPath(filter: string, nextBatch?: string): string {
  const params = new URLSearchParams({ filter });
  if (nextBatch) params.set('next_batch', nextBatch);
  return `/_matrix/client/v3/search?${params.toString()}`;
}

/**
 * Gets a message's plain-text body, used for search result snippets and local fallback matching.
 * `formatted_body` is HTML and substring matching on it would count tags too, so only `body` is used.
 */
export function searchableBody(event: MatrixEvent): string {
  const content = event.content ?? {};
  if (typeof content.body === 'string') return content.body;
  if (typeof content.msgtype === 'string' && content.msgtype !== 'm.text') return '';
  return '';
}

/**
 * Local fallback search: when the server has no full-text index, search messages already loaded in the current chat.
 * Coverage is only the loaded window, so the caller must also label it "searching loaded messages only".
 */
export function searchInLoadedMessages(events: MatrixEvent[], term: string): RoomSearchHit[] {
  const needle = term.trim().toLowerCase();
  if (!needle) return [];
  const out: RoomSearchHit[] = [];
  for (const event of events) {
    if (event.type !== 'm.room.message') continue;
    if (searchableBody(event).toLowerCase().includes(needle)) out.push({ event });
  }
  return out;
}

/**
 * Hit snippet: cuts a segment centered on the first matched term, with padding on both sides for readable context.
 * Returns [prefix, match, suffix]; the UI wraps only the middle in <mark>, avoiding re-parsing the string in the render layer.
 */
export function highlightSnippet(
  text: string,
  term: string,
  radius = 28,
): { before: string; match: string; after: string } | null {
  const needle = term.trim().toLowerCase();
  if (!needle) return null;
  const at = text.toLowerCase().indexOf(needle);
  if (at < 0) return null;
  const start = Math.max(0, at - radius);
  const end = Math.min(text.length, at + needle.length + radius);
  return {
    before: (start > 0 ? '…' : '') + text.slice(start, at),
    match: text.slice(at, at + needle.length),
    after: text.slice(at + needle.length, end) + (end < text.length ? '…' : ''),
  };
}
