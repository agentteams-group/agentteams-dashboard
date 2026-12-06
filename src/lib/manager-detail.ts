import { agentteamsApi, type ManagerResponse } from '@/lib/agentteams-api';

// Read-before-write for the Manager detail drawer: the list projection carries only scalar columns; when the drawer opens, reread the single Manager
// so each config card's summary (document length / skills / MCP / env / config) has a basis.
// 15s TTL same tier as Worker details: reopening the drawer repeatedly does not refetch, nor is a just-saved config
// shown as a stale snapshot (the caller explicitly invalidates after every save).

const TTL_MS = 15_000;
const cache = new Map<string, { at: number; value: ManagerResponse }>();
const inflight = new Map<string, Promise<ManagerResponse>>();

export async function fetchManagerFull(
  name: string,
  options: { force?: boolean } = {},
): Promise<ManagerResponse> {
  const hit = cache.get(name);
  if (!options.force && hit && Date.now() - hit.at < TTL_MS) return hit.value;

  const pending = inflight.get(name);
  if (pending) return pending;

  const request = agentteamsApi
    .getManager(name)
    .then((manager) => {
      cache.set(name, { at: Date.now(), value: manager });
      return manager;
    })
    .finally(() => {
      inflight.delete(name);
    });
  inflight.set(name, request);
  return request;
}

export function invalidateManagerDetail(name: string): void {
  cache.delete(name);
}

/** Test hook: clear the cache (TTL would carry over across cases). */
export function __resetManagerDetailCacheForTests(): void {
  cache.clear();
  inflight.clear();
}
