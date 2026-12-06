// Pure logic for the files page "global search" (cross-directory name / path): input normalization / match ranking /
// result paths / paging state / recursive flat listing -> search entries. No React, no window; directly unit-testable.
//
// Data scheme (component side): first screen = flat recursive listing from listRecursive(human, {limit: 1000})
// (the controller returns only files; directory entries are derived from paths); further pages are fetched explicitly via the nextKey cursor.
// Reused file model / name comparison / path joining all come from files-model; no second set.

import {
  baseName,
  compareEntryName,
  entryRowPath,
  parentDir,
} from '@/lib/files-model';
import {
  entryDisplayName,
  isEntryDir,
  type HumanFileEntry,
  type HumanFileRecursiveEntry,
} from '@/lib/human-files-api';

/** Minimum characters to trigger a search (shorter only shows a hint, no request). */
export const SEARCH_MIN_CHARS = 2;
/** Result display cap (beyond it, prompt to keep typing to narrow). */
export const SEARCH_RESULT_CAP = 200;
/** First-screen fetch cap (no automatic unlimited fetching). */
export const SEARCH_FETCH_LIMIT = 1000;
/** Input debounce (ms). */
export const SEARCH_DEBOUNCE_MS = 250;

export interface SearchQuery {
  /** Raw input (untrimmed, for echoing in the input box). */
  raw: string;
  /** Trimmed original text (for hints). */
  display: string;
  /** Lowercase-normalized match string (matching always uses this). */
  term: string;
  /** Has input but below minimum length (shows "输入至少 2 个字符"). */
  tooShort: boolean;
  /** Minimum length reached -> search can be triggered. */
  active: boolean;
}

export function parseSearchQuery(raw: unknown): SearchQuery {
  const source = typeof raw === 'string' ? raw : '';
  const display = source.trim();
  const term = display.toLowerCase();
  return {
    raw: source,
    display,
    term,
    tooShort: display.length > 0 && display.length < SEARCH_MIN_CHARS,
    active: term.length >= SEARCH_MIN_CHARS,
  };
}

/** Match tier: 0 = name prefix / 1 = name contains / 2 = path contains. */
export type SearchRank = 0 | 1 | 2;

export interface RankedSearch {
  /** Results sorted by tier (at most SEARCH_RESULT_CAP). */
  results: HumanFileEntry[];
  /** Total matches (including those beyond the display cap). */
  matched: number;
  /** Matches exceed the display cap (UI: "仅显示前 200 条…"). */
  capped: boolean;
}

/** Relative path of a result entry (directory paths have no trailing slash). */
export function resultRelPath(entry: HumanFileEntry): string {
  return entryRowPath(entry, '').replace(/\/+$/, '');
}

/** Display name of a result entry (same rule for directories / files; last path segment first). */
export function searchEntryName(entry: HumanFileEntry): string {
  return baseName(resultRelPath(entry)) || entryDisplayName(entry);
}

/** Parent directory of a result row (returns "" at root). */
export function resultParentPath(entry: HumanFileEntry): string {
  return parentDir(resultRelPath(entry));
}

function rankOf(entry: HumanFileEntry, term: string): SearchRank | null {
  const name = searchEntryName(entry).toLowerCase();
  if (name.startsWith(term)) return 0;
  if (name.includes(term)) return 1;
  if (resultRelPath(entry).toLowerCase().includes(term)) return 2;
  return null;
}

/** Result ordering: tier ascending -> directories first -> name numeric / Chinese ascending (same name ordered by path). */
function compareRanked(
  a: { entry: HumanFileEntry; rank: SearchRank },
  b: { entry: HumanFileEntry; rank: SearchRank },
): number {
  if (a.rank !== b.rank) return a.rank - b.rank;
  const da = isEntryDir(a.entry);
  const db = isEntryDir(b.entry);
  if (da !== db) return da ? -1 : 1;
  const byName = compareEntryName(a.entry, b.entry);
  if (byName !== 0) return byName;
  return resultRelPath(a.entry).localeCompare(resultRelPath(b.entry), 'zh-Hans-CN', {
    numeric: true,
    sensitivity: 'base',
  });
}

/** Filter + sort + truncate. Below minimum length / empty query -> empty result. */
export function rankSearchResults(
  entries: readonly HumanFileEntry[],
  query: string | SearchQuery,
): RankedSearch {
  const q = typeof query === 'string' ? parseSearchQuery(query) : query;
  if (!q.active) return { results: [], matched: 0, capped: false };
  const hits: { entry: HumanFileEntry; rank: SearchRank }[] = [];
  for (const entry of entries) {
    const rank = rankOf(entry, q.term);
    if (rank !== null) hits.push({ entry, rank });
  }
  hits.sort(compareRanked);
  const results = hits.slice(0, SEARCH_RESULT_CAP).map((hit) => hit.entry);
  return { results, matched: hits.length, capped: hits.length > results.length };
}

export interface SearchPageState {
  /** Number of entries fetched (including subsequent loaded pages). */
  loaded: number;
  /** Fetch cap for this request (first screen SEARCH_FETCH_LIMIT). */
  limit: number;
  /** There is a next page (nextKey non-empty; UI shows "加载更多"). */
  hasMore: boolean;
  /** First-screen cap filled (UI: "结果基于前 N 项"). */
  atLimit: boolean;
}

/** Paging state (first screen at most SEARCH_FETCH_LIMIT; no automatic unlimited fetching). */
export function searchPageState(inp: {
  entries: readonly HumanFileEntry[];
  nextKey: string | null | undefined;
  limit?: number;
}): SearchPageState {
  const limit =
    typeof inp.limit === 'number' && inp.limit > 0 ? inp.limit : SEARCH_FETCH_LIMIT;
  const loaded = inp.entries.length;
  return {
    loaded,
    limit,
    hasMore: typeof inp.nextKey === 'string' && inp.nextKey !== '',
    atLimit: loaded >= limit,
  };
}

/**
 * Flat recursive listing (controller returns only file entries) -> search entries: files as-is + directories derived from paths.
 * Directories deduplicated (one entry each), ancestor chain filled level by level, for "enter directory" and directories-first ordering.
 */
export function searchEntriesFromRecursive(
  entries: readonly HumanFileRecursiveEntry[],
): HumanFileEntry[] {
  const files: HumanFileEntry[] = [];
  const dirs = new Map<string, HumanFileEntry>();
  for (const raw of entries) {
    const path = String(raw.path ?? '').replace(/\/+$/, '');
    if (!path) continue;
    files.push({
      name: baseName(path),
      type: 'file',
      size: raw.size,
      updatedAt: raw.updatedAt,
      etag: raw.etag,
      path,
    });
    let parent = parentDir(path);
    while (parent) {
      if (!dirs.has(parent)) {
        dirs.set(parent, {
          name: baseName(parent),
          type: 'directory',
          size: 0,
          path: parent,
        });
      }
      parent = parentDir(parent);
    }
  }
  return [...files, ...dirs.values()];
}
