// Files page refresh / cache policy (stale-while-revalidate).
//
// Pure logic, no React / fetch dependency, for easy direct unit testing:
//  * freshness constants (staleTime / gcTime) centralized, so page and tests share one definition;
//  * `shouldBackgroundRefresh`: time gate before a background refetch when the page becomes visible / is triggered;
//  * `pruneSelection`: after refresh, removes vanished entries from the selection (and reports which);
//  * `mergeOptimisticRename`: optimistic cache replacement for rename / move;
//  * `queryKeysForWrite`: writes invalidate only related keys (not clearing search + trash + recursive all at once).

import type { HumanFileEntry } from '@/lib/human-files-api';

/** Freshness of directory / recursive listings: suppresses window-focus refetch (no request on every focus). */
export const FILES_STALE_MS = 30_000;

/** Cache retention: returning within 5 minutes of leaving a directory hits the cache without waiting on the network. */
export const FILES_GC_MS = 5 * 60_000;

/** Trash changes slowly; stretched to 1 minute. */
export const TRASH_STALE_MS = 60_000;

/** Search results 1 minute: switching back and forth on the same term doesn't rescan the whole tree. */
export const SEARCH_STALE_MS = 60_000;

/** Page returning from hidden to visible: background refetch only if more than 60s since last success. */
export const VISIBLE_REFRESH_AFTER_MS = 60_000;

/** Minimum refetch interval for a query: dedup gate for concurrency (React Query further merges in-flight requests). */
export const MIN_REFETCH_GAP_MS = 5_000;

/** Whether to background refetch, based on time since last success.
 *
 * `lastUpdatedAt` = React Query's `dataUpdatedAt` (epoch ms; 0 / not loaded → must fetch);
 * clock rollback (last > now) counts as stale, so a future timestamp can't suppress refresh forever. */
export function shouldBackgroundRefresh(
  lastUpdatedAt: number | null | undefined,
  now: number,
  hiddenMs: number,
): boolean {
  if (!Number.isFinite(now)) return false;
  if (lastUpdatedAt == null || !Number.isFinite(lastUpdatedAt) || lastUpdatedAt <= 0) return true;
  if (lastUpdatedAt > now) return false;
  return now - lastUpdatedAt > hiddenMs;
}

export interface PrunedSelection {
  /** Still-visible selection (keeps the original reference when all are visible, avoiding extra re-renders). */
  selected: Set<string>;
  /** Paths that were removed (order = original selection order), for the UI notice. */
  removed: string[];
}

/** Selection pruning: keep only paths still present in `paths`. */
export function pruneSelection(
  paths: readonly string[],
  selected: Iterable<string>,
): PrunedSelection {
  const visible = new Set(paths);
  const next = new Set<string>();
  const removed: string[] = [];
  for (const p of selected) {
    if (visible.has(p)) next.add(p);
    else removed.push(p);
  }
  return { selected: next, removed };
}

function lastSegment(path: string): string {
  const parts = path.split('/').filter((seg) => seg !== '');
  return parts.length > 0 ? parts[parts.length - 1] : path;
}

/** An entry's own row path: the new shape has `path`, the old one only `name` (= name within the current directory). */
function rowPathOf(entry: HumanFileEntry): string {
  return (entry.path ?? entry.name).replace(/\/+$/, '');
}

/** Optimistic replacement for rename / move: the entry matching `from` becomes `to`, directory children rewritten by prefix.
 *  Returns the original array reference when nothing matches (callers use this to decide whether to setQueryData). */
export function mergeOptimisticRename(
  entries: readonly HumanFileEntry[],
  from: string,
  to: string,
): HumanFileEntry[] {
  const source = from.replace(/\/+$/, '');
  const target = to.replace(/\/+$/, '');
  if (!source || !target || source === target) return entries as HumanFileEntry[];
  const sourceName = lastSegment(source);
  let changed = false;
  const out = entries.map((entry) => {
    const current = rowPathOf(entry);
    const hit = entry.path ? current === source : entry.name === sourceName;
    if (hit) {
      changed = true;
      return { ...entry, path: target, name: lastSegment(target) };
    }
    if (current.startsWith(`${source}/`)) {
      changed = true;
      const nextPath = `${target}${current.slice(source.length)}`;
      return { ...entry, path: nextPath, name: lastSegment(nextPath) };
    }
    return entry;
  });
  return changed ? out : (entries as HumanFileEntry[]);
}

/** Query keys used by the page (all built here so invalidation never misses or mistypes a key). */
export const filesQueryKeys = {
  dir: (human: string, dir: string) => ['human-files', human, dir] as const,
  recursive: (human: string) => ['human-files-recursive', human] as const,
  search: (human: string) => ['human-files-search', human] as const,
  searchTerm: (human: string, term: string) => ['human-files-search', human, term] as const,
  trash: (human: string) => ['human-trash', human] as const,
  quota: (human: string) => ['human-quota', human] as const,
};

/** Write operation kind (determines the invalidation scope). */
export type FilesWriteKind =
  | 'upload'
  | 'create'
  | 'rename'
  | 'move'
  | 'delete'
  | 'restore'
  | 'purge'
  | 'quota';

export interface FilesWriteScope {
  kind: FilesWriteKind;
  human: string;
  /** Affected directory (current directory / directory containing the deleted item / move source). */
  dir: string;
  /** Target directory of move / rename (may be omitted when same directory). */
  destDir?: string;
}

/** Write operation → query key prefixes to invalidate.
 *
 * Deliberately **excludes** `human-files-search`: search has its own 60s cache + keepPreviousData, and
 * clearing results on a write would flash what's being viewed to blank (for new results, change the term / wait out freshness). */
export function queryKeysForWrite(
  scope: FilesWriteScope,
): ReadonlyArray<readonly unknown[]> {
  const { kind, human } = scope;
  if (!human) return [];
  if (kind === 'quota') return [filesQueryKeys.quota(human)];
  if (kind === 'purge') return [filesQueryKeys.trash(human), filesQueryKeys.quota(human)];

  const keys: (readonly unknown[])[] = [filesQueryKeys.dir(human, scope.dir)];
  if (scope.destDir != null && scope.destDir !== scope.dir) {
    keys.push(filesQueryKeys.dir(human, scope.destDir));
  }
  if (kind === 'delete' || kind === 'restore') keys.push(filesQueryKeys.trash(human));
  return [...keys, filesQueryKeys.recursive(human), filesQueryKeys.quota(human)];
}
