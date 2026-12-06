import { agentteamsApi, type WorkerResponse } from '@/lib/agentteams-api';

// Read-before-write for the detail drawer: list projections lack config fields like skills/env, so the drawer must re-read
// the single Worker on open. 15s TTL matches plugin fetchWorkerDetail: reopening the drawer does not repeat requests,
// nor show "just-changed config" as a stale snapshot.

const TTL_MS = 15_000;
const cache = new Map<string, { at: number; value: WorkerResponse }>();
const inflight = new Map<string, Promise<WorkerResponse>>();

export async function fetchWorkerDetail(name: string, options: { force?: boolean } = {}): Promise<WorkerResponse> {
  const hit = cache.get(name);
  if (!options.force && hit && Date.now() - hit.at < TTL_MS) return hit.value;

  const pending = inflight.get(name);
  if (pending) return pending;

  const request = agentteamsApi
    .getWorker(name)
    .then((worker) => {
      cache.set(name, { at: Date.now(), value: worker });
      return worker;
    })
    .finally(() => {
      inflight.delete(name);
    });
  inflight.set(name, request);
  return request;
}

export function invalidateWorkerDetail(name: string): void {
  cache.delete(name);
}

/** Test hook: clear cache (TTL would persist across cases). */
export function __resetWorkerDetailCacheForTests(): void {
  cache.clear();
  inflight.clear();
}
