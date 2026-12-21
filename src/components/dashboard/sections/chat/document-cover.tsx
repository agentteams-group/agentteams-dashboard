'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { fetchOriginal } from '@/lib/chat-media-client';

const Pdf = dynamic(() => import('../../pdf-slides'), { ssr: false });
const Deck = dynamic(() => import('../../powerpoint-slides'), { ssr: false });
const limit = 16 * 1024 * 1024;
const loaded = () => {};

export function DocumentCover({ url, name, size, children }: {
  url: string; name: string; size?: number; children: ReactNode;
}) {
  const host = useRef<HTMLSpanElement>(null);
  const [data, setData] = useState<ArrayBuffer>();
  const [failed, setFailed] = useState(false);
  const fallback = useCallback(() => setFailed(true), []);
  useEffect(() => {
    if (!host.current || !size || size < 0 || size > limit || !window.IntersectionObserver) return;
    const controller = new AbortController();
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      void (async () => {
        const response = await fetchOriginal(url, { signal: controller.signal });
        if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) {
          await response.body?.cancel();
          return;
        }
        const reader = response.body.getReader();
        const parts: Uint8Array<ArrayBuffer>[] = [];
        let total = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > limit) { await reader.cancel(); return; }
          parts.push(value);
        }
        const bytes = await new Blob(parts).arrayBuffer();
        if (!controller.signal.aborted) setData(bytes);
      })().catch(() => { if (!controller.signal.aborted) fallback(); });
    });
    observer.observe(host.current);
    return () => { controller.abort(); observer.disconnect(); };
  }, [url, size, fallback]);
  const Slides = /\.pdf$/i.test(name) ? Pdf : Deck;
  return <span ref={host} className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted ring-1 ring-border/70">
    {data && !failed ? <span inert aria-hidden className="pointer-events-none relative block size-11">
      <span className={Slides === Pdf ? 'absolute inset-x-0 -inset-y-1/2' : 'absolute inset-y-0 -inset-x-1/2'}>
        <Slides data={data} page={0} thumbnail onLoad={loaded} onError={fallback} />
      </span>
    </span> : children}
  </span>;
}
