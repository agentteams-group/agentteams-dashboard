import { isSensitiveObjectKey } from './sensitive-files';
import { humanFileDownloadUrl, humanFilesApi } from './human-files-api';
import { collaborationFilesUrl, listCollaborationFiles } from './collaboration-files';

export async function readBounded(url: string, limit: number, signal: AbortSignal) {
  const response = await fetch(url, { signal, redirect: 'error' });
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    throw new Error('无法读取或超过预览上限');
  }
  const reader = response.body.getReader();
  const parts: BlobPart[] = [];
  let length = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > limit) {
      await reader.cancel();
      throw new Error('超过预览上限');
    }
    parts.push(value as Uint8Array<ArrayBuffer>);
  }
  return new Blob(parts, { type: response.headers.get('content-type') || '' });
}

export type SavedCopy = { space: string; path: string; url: string };
type Source = { key: string; sourcePath: string; taskId: string; teamId?: string; url: string };
const limit = 32 * 1024 * 1024;

async function fingerprint(url: string, signal: AbortSignal) {
  const blob = await readBounded(url, limit, signal);
  if (!blob.size) return;
  const bytes = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return { size: blob.size, hash: Array.from(new Uint8Array(bytes)).join(',') };
}

// Only inspect authorized files for the selected task. No persistent content index.
export async function findCopies(sources: Source[], owner: string, teams: string[], signal: AbortSignal) {
  const result: Record<string, SavedCopy[]> = {};
  const sizes = new Set<number>();
  const targets = new Map<string, Source[]>();
  for (const src of sources) {
    signal.throwIfAborted();
    if (isSensitiveObjectKey(src.sourcePath)) continue;
    const value = await fingerprint(src.url, signal).catch(() => undefined);
    if (!value) continue;
    sizes.add(value.size);
    targets.set(value.hash, [...(targets.get(value.hash) || []), src]);
  }
  if (!sizes.size) return result;
  async function inspect(path: string, size: number, url: string, team?: string) {
    signal.throwIfAborted();
    if (!sizes.has(size) || isSensitiveObjectKey(path)) return;
    const value = await fingerprint(url, signal).catch(() => undefined);
    if (!value) return;
    for (const src of targets.get(value.hash) || []) {
      const root = 'tasks/' + src.taskId + '/';
      if (
        team &&
        (!src.teamId || src.teamId === team) &&
        [src.sourcePath, root + src.sourcePath, root + 'workspace/' + src.sourcePath].includes(path)
      )
        continue;
      (result[src.key] ??= []).push({ space: team ? '团队文件 · ' + team : '个人文件', path, url });
    }
  }
  const cursors = new Set<string>();
  let cursor = '';
  while (owner && !cursors.has(cursor)) {
    signal.throwIfAborted();
    cursors.add(cursor);
    const page = await humanFilesApi.listRecursive(owner, { cursor, limit: 1000, signal }).catch(() => null);
    if (!page) break;
    for (const f of page.entries) await inspect(f.path, f.size, humanFileDownloadUrl(owner, f.path));
    if (!page.nextKey) break;
    cursor = page.nextKey;
  }
  for (const team of teams) {
    const pending = [''];
    const seen = new Set<string>();
    while (pending.length) {
      signal.throwIfAborted();
      const prefix = pending.pop()!;
      if (seen.has(prefix)) continue;
      seen.add(prefix);
      const page = await listCollaborationFiles({ team }, prefix).catch(() => null);
      for (const f of page?.objects || []) {
        if (!f.key.startsWith(prefix) || /^tasks\/[^/]+\/artifacts\//.test(f.key)) continue;
        if (f.isPrefix) pending.push(f.key);
        else await inspect(f.key, f.size, collaborationFilesUrl({ team }, { key: f.key }), team);
      }
    }
  }
  return result;
}
