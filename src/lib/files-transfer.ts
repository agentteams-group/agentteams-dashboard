// Pure logic for download cache / Range resume / chunked upload (no React, no DOM dependency).
//
// #1544 capability: on an ETag hit GET the controller returns 304 (no body read); Range requests return 206,
// out of range 416, and an If-Range mismatch returns 200 full. This collapses "which branch to take" into
// pure functions; the transport layer just obeys.

/** Threshold above which large files use presigned download (8 MiB). */
export const PRESIGN_THRESHOLD_BYTES = 8 * 1024 * 1024;

export function shouldPresign(size: number | undefined): boolean {
  return typeof size === 'number' && Number.isFinite(size) && size >= PRESIGN_THRESHOLD_BYTES;
}

interface CacheEntry {
  blob: Blob;
  etag: string;
}

/** In-process LRU (default 50 entries; key = `${human}:${path}`). */
export class FileEtagCache {
  private readonly max: number;
  private readonly map = new Map<string, CacheEntry>();

  constructor(max = 50) {
    this.max = max;
  }

  get(key: string): CacheEntry | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    // Touching refreshes the LRU order.
    this.map.delete(key);
    this.map.set(key, hit);
    return hit;
  }

  set(key: string, entry: CacheEntry): void {
    if (!entry.etag) return;
    this.map.delete(key);
    this.map.set(key, entry);
    while (this.map.size > this.max) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }
}

export type ContentRange = { start: number; end: number; total: number | null };

/** Parse `bytes 100-199/2000` (invalid → null). */
export function parseContentRange(header: string | null | undefined): ContentRange | null {
  if (!header) return null;
  const m = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(header.trim());
  if (!m) return null;
  const start = Number(m[1]);
  const end = Number(m[2]);
  const total = m[3] === '*' ? null : Number(m[3]);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start) return null;
  return { start, end, total };
}

export type DownloadDecision =
  | { kind: 'reuse-cache' }
  | { kind: 'append'; headers: Record<string, string> }
  | { kind: 'restart'; headers: Record<string, string> }
  | { kind: 'full' };

/** Download response dispatch:
 *  304 → reuse the local cache;
 *  206 → append only if the Content-Range start matches the bytes received;
 *  416 → restart from the beginning;
 *  other → full. */
export function decideDownloadResponse(o: {
  status: number;
  hasCache: boolean;
  received: number;
  etag?: string | null;
  contentRange?: string | null;
}): DownloadDecision {
  if (o.status === 304) return { kind: 'reuse-cache' };
  if (o.status === 206) {
    const range = parseContentRange(o.contentRange);
    if (range && range.start === o.received) {
      return {
        kind: 'append',
        headers: { Range: `bytes=${o.received}-` },
      };
    }
    return { kind: 'restart', headers: {} };
  }
  if (o.status === 416) return { kind: 'restart', headers: {} };
  return { kind: 'full' };
}

/** Resume request headers: Range start + If-Range (a changed server version returns 200 full). */
export function resumeHeaders(received: number, etag?: string | null): Record<string, string> {
  const headers: Record<string, string> = { Range: `bytes=${received}-` };
  if (etag) headers['If-Range'] = etag;
  return headers;
}

/** Concatenate chunks (order preserved; empty array → empty Blob). */
export function concatChunks(chunks: readonly Uint8Array[], type = ''): Blob {
  if (chunks.length === 0) return new Blob([], { type });
  return new Blob([...chunks] as BlobPart[], { type });
}

/** Chunk upload progress percentage (total unknown/0 → null = indeterminate). */
export function uploadPercent(loaded: number, total: number): number | null {
  if (!Number.isFinite(total) || total <= 0) return null;
  return Math.min(100, Math.max(0, Math.round((loaded / total) * 100)));
}
