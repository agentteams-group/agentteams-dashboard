'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { fetchOriginal } from '@/lib/chat-media-client';

const Pdf = dynamic(() => import('../../pdf-slides'), { ssr: false });
const Deck = dynamic(() => import('../../powerpoint-slides'), { ssr: false });
const limit = 16 * 1024 * 1024;
const loaded = () => {};

function HtmlCover({ data }: { data: ArrayBuffer }) {
  const preview = useMemo(() => {
    // Template contents stay inert. Never let saved pages redirect or load remote assets.
    const template = document.createElement('template');
    // A fragment parser discards <body>, including its background and foreground styles.
    template.innerHTML = new TextDecoder().decode(data).replace(/<(\/?)(?:body)(?=[\s>])/gi, (_, close) => close ? '</div' : '<div data-page-body');
    template.content.querySelectorAll('script,meta,base,iframe,frame,object,embed,link,noscript').forEach(node => node.remove());
    // A saved full-screen overlay can obscure the entire cover. Keep the original intact.
    for (const node of Array.from(template.content.children)) {
      if (node instanceof HTMLElement && node.style.position === 'fixed') node.style.setProperty('position', 'static', 'important');
    }
    return `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><style>body{background:white;margin:0}[data-page-body]{min-height:100vh;box-sizing:border-box}</style>${template.innerHTML}`;
  }, [data]);
  return <iframe sandbox="" tabIndex={-1} title="HTML 缩略图" referrerPolicy="no-referrer"
    className="pointer-events-none absolute left-0 top-0 origin-top-left border-0"
    style={{ width: 800, height: 800, transform: 'scale(0.055)' }} srcDoc={preview} />;
}

export function DocumentCover({ url, name, size, html, children }: {
  url: string; name: string; size?: number; html?: boolean; children: ReactNode;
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
  return <span ref={host} className="relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted ring-1 ring-border/70">
    {data && !failed && html ? <HtmlCover data={data} /> : data && !failed ? <span inert aria-hidden className="pointer-events-none relative block size-full">
      <span className={Slides === Pdf ? 'absolute inset-x-0 -inset-y-1/2' : 'absolute inset-y-0 -inset-x-1/2'}>
        <Slides data={data} page={0} thumbnail onLoad={loaded} onError={fallback} />
      </span>
    </span> : children}
  </span>;
}
