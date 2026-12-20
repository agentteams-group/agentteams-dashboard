import { clearOriginals } from './chat-originals';
import type { MatrixEvent } from './matrix-api';

type Session = { historySession: string; homeserver: string; userId: string; deviceId: string; isLoggedIn: boolean };
export function historyKey(session: Session, room: string) {
  const { historySession, homeserver, userId, deviceId } = session;
  return session.isLoggedIn && historySession && homeserver && userId && deviceId && room
    ? JSON.stringify([historySession, homeserver, userId, deviceId, room]) : '';
}

export function newHistorySession() {
  return typeof window !== 'undefined' && typeof globalThis.crypto?.getRandomValues === "function"
    ? crypto.getRandomValues(new Uint32Array(4)).join('-') : '';
}

function replacement(e: MatrixEvent) {
  const rel = e.content['m.relates_to'] as { rel_type?: string; event_id?: string } | undefined;
  return rel?.rel_type === 'm.replace' ? rel.event_id : undefined;
}

function historyRunId(event: MatrixEvent) {
  const id = (event.content['org.agentteams.run'] as { run_id?: unknown } | undefined)?.run_id
    ?? event.content['org.agentteams.run_id'];
  return typeof id === 'string' ? id : undefined;
}

// A room is stored newest first. Edits, tools and execution notices must not
// evict earlier conversation turns. Keep the original tool for elapsed time.
export function compactHistory(events: MatrixEvent[]) {
  const removed = new Set<string>();
  const runs = new Map<string, string>();
  for (const e of events) {
    if (e.type === 'm.room.redaction') {
      const id = (e as { redacts?: string }).redacts ?? e.content.redacts;
      if (typeof id === 'string') removed.add(id);
    }
    if (e.unsigned?.redacted_because) removed.add(e.event_id);
    const run = historyRunId(e);
    if (typeof run === 'string' && run) {
      const key = JSON.stringify([e.sender, run]);
      runs.set(e.event_id, key);
      const root = replacement(e);
      if (root && !runs.has(root)) runs.set(root, key);
    }
  }
  const seen = new Set<string>();
  const edits = new Set<string>();
  const messages = new Set<string>();
  const kept: MatrixEvent[] = [];
  for (const e of [...events].sort((a,b) => b.origin_server_ts - a.origin_server_ts)) {
    if (e.type !== 'm.room.message' || !e.event_id || seen.has(e.event_id) || removed.has(e.event_id)) continue;
    seen.add(e.event_id);
    const root = replacement(e);
    const editKey = JSON.stringify([e.sender, root]);
    if (root && (removed.has(root) || edits.has(editKey))) continue;
    if (root) edits.add(editKey);
    const execution = e.content['com.agentteams.execution'] as { message_run_id?: string } | undefined;
    const key = runs.get(root || e.event_id) ?? runs.get(e.event_id) ??
      (execution?.message_run_id ? JSON.stringify([e.sender, execution.message_run_id]) : root || e.event_id);
    if (!messages.has(key)) {
      if (messages.size >= 2000) continue;
      messages.add(key);
    }
    kept.push(e);
  }
  return kept;
}

// Never splice disconnected time windows. Wait for a common event before
// extending a server page, and always prefer server versions and redactions.
export function withHistory(live: MatrixEvent[], saved: MatrixEvent[], hasMore: boolean) {
  if (!saved.length || !hasMore || !live.length) return live;
  const ids = new Set(live.map(e => e.event_id));
  const overlap = saved.findIndex(e => ids.has(e.event_id));
  if (overlap < 0) return live;
  const tail = saved.slice(overlap + 1).filter(e => !ids.has(e.event_id));
  return tail.length ? live.concat(tail) : live;
}

let opening: Promise<IDBDatabase> | undefined;
// Logout may precede React effect cleanup. Never recreate a cleared session.
const cleared = new Set<string>();
function openHistory() {
  return opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('agentteams-room-history', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('rooms');
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); opening = undefined; };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  });
}

// Private browsing, quota exhaustion or a disabled database must never block chat.
export async function roomHistory(key: string, write?: MatrixEvent[] | null): Promise<MatrixEvent[]> {
  if (!key || typeof indexedDB === 'undefined') return [];
  try {
    const db = await openHistory();
    if (cleared.has(JSON.parse(key)[0])) return [];
    return await new Promise<MatrixEvent[]>((resolve, reject) => {
      const tx = db.transaction('rooms', write === undefined ? 'readonly' : 'readwrite');
      const store = tx.objectStore('rooms');
      const request = write === undefined ? store.get(key) : null;
      if (write === null) store.delete(key);
      else if (write) store.put(write, key);
      tx.oncomplete = () => resolve(Array.isArray(request?.result) ? request.result : []);
      tx.onabort = () => reject(tx.error);
    });
  } catch { return []; }
}

export async function clearHistory(session: string) {
  if (!session || typeof indexedDB === 'undefined') return;
  cleared.add(session);
  await clearOriginals(session);
  try {
    const db = await openHistory();
    const prefix = '[' + JSON.stringify(session) + ',';
    db.transaction('rooms','readwrite').objectStore('rooms').delete(IDBKeyRange.bound(prefix, prefix + '\uffff'));
  } catch { /* Session id rotates even if storage is unavailable. */ }
}

// A newest-first page can end halfway through a tool call. Only follow the
// initial boundary run, never the next unrelated run exposed by pagination.
export function splitRunCursor(pages: { chunk: MatrixEvent[]; end: string }[]) {
  const cursor = pages.at(-1)?.end;
  if (!cursor || pages.length > 4 || pages.slice(0, -1).some(page => page.end === cursor)) return;
  const boundary = pages[0].chunk.findLast(event => event.type === 'm.room.message');
  if (!boundary) return;
  const id = historyRunId(boundary);
  if (!id) return;
  const matches = (event: MatrixEvent) => event.sender === boundary.sender && historyRunId(event) === id;
  const tail = pages.at(-1)?.chunk.findLast(event => event.type === 'm.room.message');
  if (!tail || !matches(tail)) return;
  // A lone progress notice is enough for execution controls, but does not
  // establish that earlier steps are missing.
  if (!replacement(boundary) && !pages[0].chunk.some(event =>
    event.type === 'm.room.message' && event.event_id !== boundary.event_id && matches(event))) return;
  return cursor;
}
