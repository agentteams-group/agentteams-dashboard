// Knowledge base data plane (split out of knowledge-section.tsx, A5 pure refactor).
// /api/agentteams/workers/[name]/workspace-files/{tree|file-metadata|file-content}
// Backend = read-only Controller Docker proxy tarball (see comments in route.ts) —
// 404 = real failure (container/workspace missing), show the server error directly.

import { assembleGraph } from './graph';
import {
  base,
  CHUNK,
  MAX_CHUNKS,
} from './shared';
import type { FileContentResponse, GEdge, GNode, TreeEntry, TreeResponse } from './types';
import { $t } from '@/lib/i18n';

/** Server error message extraction (401 = friendly session-expired text; prefer error/message in the body, fall back to status code if parsing fails). */
async function httpError(res: Response, what: string): Promise<Error> {
  if (res.status === 401) return new Error($t('components.dashboard.sections.knowledge.api.httpError.1'));
  let detail = '';
  try {
    const b = (await res.json()) as { error?: string; message?: string };
    if (b?.error) detail = b.error;
    else if (b?.message) detail = b.message;
  } catch { /* non-JSON error body, keep the status code message */ }
  return new Error(`${what} → ${detail || `HTTP ${res.status}`}`);
}

/**
 * The success path is fault tolerant too: on gateway cold start/expired login, an HTML page may come back with 200,
 * and calling res.json() directly would throw unreadable errors like "Unexpected token '<'".
 */
async function jsonBody<T>(res: Response, what: string): Promise<T> {
  try {
    return (await res.json()) as T;
  } catch {
    throw new Error(
      $t('components.dashboard.sections.knowledge.api.jsonBody.1', what),
    );
  }
}

export async function fetchTree(worker: string, dir: string): Promise<TreeEntry[]> {
  let cursor: string | null = null;
  const out: TreeEntry[] = [];
  for (let page = 0; page < 5; page += 1) {
    const qs = new URLSearchParams({ path: dir });
    if (cursor) qs.set('cursor', cursor);
    const res = await fetch(`${base(worker)}/tree?${qs.toString()}`, { cache: 'no-store' });
    if (!res.ok) throw await httpError(res, `tree ${dir}`);
    const body = await jsonBody<TreeResponse>(res, `tree ${dir}`);
    out.push(...(body.entries ?? []));
    if (!body.has_more || !body.next_cursor) break;
    cursor = body.next_cursor;
  }
  return out;
}

export async function fetchFullContent(worker: string, path: string, cap = MAX_CHUNKS): Promise<string> {
  let offset = 0;
  let out = '';
  for (let i = 0; i < cap; i += 1) {
    const qs = new URLSearchParams({ path, offset: String(offset), limit: String(CHUNK) });
    const res = await fetch(`${base(worker)}/file-content?${qs.toString()}`, { cache: 'no-store' });
    if (!res.ok) throw await httpError(res, `file-content ${path}`);
    const body = await jsonBody<FileContentResponse>(res, `file-content ${path}`);
    out += body.content ?? '';
    if (body.eof) return out;
    offset = body.next_offset;
    if (!Number.isFinite(offset) || offset <= 0) return out;
  }
  return out;
}

/** Collect all md files in the KB (top-level profile md + memory/** + digest/**, depth ≤4) */
async function collectMdFiles(worker: string): Promise<string[]> {
  const top = await fetchTree(worker, ''); // top-level failure = fatal (workspace unreachable)
  const files: string[] = top
    .filter((e) => e.kind === 'file' && e.name.toLowerCase().endsWith('.md'))
    .map((e) => e.path);
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > 4) return;
    let entries: TreeEntry[];
    try {
      entries = await fetchTree(worker, dir);
    } catch {
      return; // a single directory failure does not take down the whole run
    }
    for (const e of entries) {
      if (e.kind === 'directory') await walk(e.path, depth + 1);
      else if (e.name.toLowerCase().endsWith('.md')) files.push(e.path);
    }
  };
  await Promise.all([walk('memory', 1), walk('digest', 1)]);
  // dedupe (top-level profiles do not overlap the subtrees; this only guards against duplicates)
  return Array.from(new Set(files));
}

/** Build the graph for a single Worker (shared by single-Agent mode and each Worker in aggregate mode):
 *  fetch ≤cap md files (MEMORY.md goes into the graph first if present) → assembleGraph. */
export async function buildAgentGraph(worker: string, cap: number): Promise<{ nodes: Omit<GNode, 'agent'>[]; edges: GEdge[] }> {
  const files = await collectMdFiles(worker);
  // MEMORY.md (KB layout root file) goes into the graph first if present
  const hasMemory = files.includes('MEMORY.md');
  const targets = files.filter((f) => f !== 'MEMORY.md').slice(0, cap - 1);
  const all = hasMemory ? ['MEMORY.md', ...targets] : files.slice(0, cap);
  const contents: (string | null)[] = new Array(all.length).fill(null);
  let idx = 0;
  const concurrency = 6;
  const workerPool = async () => {
    while (idx < all.length) {
      const i = idx;
      idx += 1;
      try {
        contents[i] = await fetchFullContent(worker, all[i]);
      } catch {
        contents[i] = null;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, all.length)) }, () => workerPool()));
  return assembleGraph(all, contents);
}
