import { useEffect, useState, type MouseEvent } from 'react';
import { cachedOriginal, rememberOriginal } from './chat-originals';
import { historyKey } from './matrix-history';
import { useMatrixStore } from './matrix-store';

function originalKey(url?: string) {
  if (!url || typeof indexedDB === 'undefined' || !url.startsWith('/') ||
      !url.includes('/api/matrix/media/v3/download/') || !useMatrixStore.getState) return '';
  const parsed = new URL(url, location.origin);
  if (parsed.origin !== location.origin) return '';
  parsed.searchParams.delete('download');
  return historyKey(useMatrixStore.getState(), parsed.pathname + parsed.search);
}

export async function fetchOriginal(url: string, options?: RequestInit) {
  const key = originalKey(url);
  if (!key) return fetch(url, options);
  const hit = await cachedOriginal(key);
  if (hit) return new Response(hit, { headers: { 'content-length': String(hit.size) } });
  const response = await fetch(url, options);
  // A preview may intentionally stop reading after the first 512 KiB.
  // Collect only chunks consumed by the caller, never fetch past cancellation.
  const limit = 512 * 1024 * 1024;
  if (!response.body || response.status !== 200 || response.headers.has('content-range') ||
      Number(response.headers.get('content-length')) > limit) return response;
  const chunks: BlobPart[] = [];
  let length = 0;
  const stream = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      length += chunk.byteLength;
      if (length <= limit) chunks.push(chunk as Uint8Array<ArrayBuffer>);
      else chunks.length = 0;
      controller.enqueue(chunk);
    },
    flush() {
      if (chunks.length) void rememberOriginal(key, new Response(new Blob(chunks), { headers: response.headers }));
    },
  }));
  return new Response(stream, { headers: response.headers });
}

const pending = new Set<string>();
export function useChatSource(url: string | undefined, session: string) {
  const key = session ? originalKey(url) : '';
  const [source, setSource] = useState<{ key: string; local?: string }>();
  useEffect(() => {
    if (!key) return;
    let disposed = false, local: string | undefined;
    void cachedOriginal(key).then(blob => {
      if (disposed) return;
      if (blob) local = URL.createObjectURL(blob);
      setSource({ key, local });
    });
    return () => { disposed = true; if (local) URL.revokeObjectURL(local); };
  }, [key]);

  // A player's range requests are never a complete file. Warm the original
  // after playback starts without swapping the current source or playhead.
  function warm() {
    if (!url || !key || source?.local || pending.has(key) || originalKey(url) !== key) return;
    pending.add(key);
    void cachedOriginal(key).then(async hit => {
      if (!hit) await rememberOriginal(key, await fetch(url));
    }).catch(() => undefined).finally(() => pending.delete(key));
  }
  return { src: !key ? url : source?.key === key ? source.local || url : undefined, warm };
}

export function downloadOriginal(event: MouseEvent<HTMLAnchorElement>, name: string) {
  const url = event.currentTarget.getAttribute('href');
  if (!url || !originalKey(url) || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  void (async () => {
    const response = await fetchOriginal(url);
    if (response.status !== 200 || Number(response.headers.get('content-length')) > 512 * 1024 * 1024) {
      await response.body?.cancel();
      throw new Error('Use browser download');
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(await response.blob());
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  })().catch(() => window.location.assign(url));
}
