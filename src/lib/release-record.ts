/**
 * Release records over Matrix room state events (PRD F3.3, Stateless-safe).
 *
 * Release/revocation is carried by the room state event `com.agentteams.release`: it inherits room permissions,
 * needs no server-side persistence domain (Stateless compatible), and is a natural audit trail. Each action writes
 * with its own stateKey (`release-<ts>`), so history is not overwritten (revocation creates a new record rather than rewriting).
 * Space-level config (auto-release switch F3.4) goes through `com.agentteams.space`.
 */

import { matrixProxyFetch } from './matrix-write';
import { $t } from '@/lib/i18n';

export const RELEASE_STATE_EVENT = 'com.agentteams.release';
export const SPACE_STATE_EVENT = 'com.agentteams.space';

export interface ReleaseRecord {
  action: 'release' | 'revoke';
  project_id?: string;
  task_id?: string;
  /** Review round (release applies only to the latest version of the current round, PRD §7.2). */
  round?: number;
  actor: string;
  ts: number;
  note?: string;
}

export interface SpaceConfigRecord {
  auto_release?: boolean;
  updated_by?: string;
  ts: number;
}

interface RoomStateEventLike {
  type?: unknown;
  state_key?: unknown;
  content?: unknown;
}

function sortContent<T extends { ts: number }>(records: T[]): T[] {
  return [...records].sort((a, b) => a.ts - b.ts);
}

/**
 * Extract the content list of a given custom event type from the room's full state response (ascending by ts).
 * Supports two response shapes: event array (with type/content) and pure content array (old
 * homeserver difference) — the latter's type cannot be determined, so safely return empty.
 */
export function extractStateRecords<T>(state: unknown, eventType: string): T[] {
  if (!Array.isArray(state)) return [];
  const contents: T[] = [];
  for (const entry of state) {
    if (!entry || typeof entry !== 'object') continue;
    const event = entry as RoomStateEventLike;
    if (event.type !== eventType) continue;
    if (event.content && typeof event.content === 'object') {
      contents.push(event.content as T);
    }
  }
  return contents;
}

/** Parse release records (drop malformed entries, ascending by ts). */
export function parseReleaseRecords(state: unknown): ReleaseRecord[] {
  const raw = extractStateRecords<Record<string, unknown>>(state, RELEASE_STATE_EVENT);
  const records: ReleaseRecord[] = [];
  for (const content of raw) {
    if (content.action !== 'release' && content.action !== 'revoke') continue;
    if (typeof content.actor !== 'string' || typeof content.ts !== 'number') continue;
    records.push({
      action: content.action,
      actor: content.actor,
      ts: content.ts,
      ...(typeof content.project_id === 'string' ? { project_id: content.project_id } : {}),
      ...(typeof content.task_id === 'string' ? { task_id: content.task_id } : {}),
      ...(typeof content.round === 'number' ? { round: content.round } : {}),
      ...(typeof content.note === 'string' ? { note: content.note } : {}),
    });
  }
  return sortContent(records);
}

/** Parse space config (auto-release switch F3.4). */
export function parseSpaceConfig(state: unknown): SpaceConfigRecord | null {
  const raw = extractStateRecords<SpaceConfigRecord>(state, SPACE_STATE_EVENT);
  const latest = sortContent(raw.filter((c) => typeof c.ts === 'number')).pop();
  return latest ?? null;
}

/**
 * Current artifact state determination (F3.3): with release history, the latest record wins (release → released,
 * revoke → back to draft); without history, fall back to deriving from task status.
 */
export function latestReleaseForTask(
  records: ReleaseRecord[],
  taskId?: string
): ReleaseRecord | undefined {
  const scoped = records.filter((r) => (taskId ? !r.task_id || r.task_id === taskId : true));
  return scoped[scoped.length - 1];
}

/** stateKey generation: independent key per action, history is not overwritten. */
export function releaseStateKey(action: ReleaseRecord['action']): string {
  return `${action}-${Date.now()}`;
}

/** Send a release/revocation record (via BFF; the server writes the release.* audit). */
export async function sendReleaseRecord(
  roomId: string,
  record: Omit<ReleaseRecord, 'ts'> & { ts?: number }
): Promise<void> {
  const res = await matrixProxyFetch(`/api/matrix/rooms/${encodeURIComponent(roomId)}/state-event`, {
    method: 'POST',
    body: JSON.stringify({
      eventType: RELEASE_STATE_EVENT,
      stateKey: releaseStateKey(record.action),
      content: { ...record, ts: record.ts ?? Date.now() },
    }),
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => null);
    throw new Error(detail?.error ?? $t('lib.release-record.sendReleaseRecord.1', res.status));
  }
}

/** Update space config (auto-release switch, audited via BFF). */
export async function sendSpaceConfig(
  roomId: string,
  config: Partial<SpaceConfigRecord> & { ts?: number }
): Promise<void> {
  const res = await matrixProxyFetch(`/api/matrix/rooms/${encodeURIComponent(roomId)}/state-event`, {
    method: 'POST',
    body: JSON.stringify({
      eventType: SPACE_STATE_EVENT,
      stateKey: 'auto_release',
      content: { ...config, ts: config.ts ?? Date.now() },
    }),
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => null);
    throw new Error(detail?.error ?? $t('lib.release-record.sendSpaceConfig.1', res.status));
  }
}

/** Read the room's full state (via the existing GET BFF). */
export async function fetchRoomState(roomId: string): Promise<unknown> {
  const res = await matrixProxyFetch(`/api/matrix/rooms/${encodeURIComponent(roomId)}/state`, {
    method: 'GET',
  });
  if (!res.ok) throw new Error($t('lib.release-record.fetchRoomState.1', res.status));
  return res.json();
}
