'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DOCUMENT_PREVIEW_MAX_BYTES } from '@/lib/document-preview';
import { fetchOriginal } from '@/lib/chat-media-client';

const Pdf = dynamic(() => import('../../pdf-slides'), { ssr: false });
const Deck = dynamic(() => import('../../powerpoint-slides'), { ssr: false });
const compactLimit = 16 * 1024 * 1024;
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

export function DocumentCover({ url, name, size, html, grid, children }: {
  url: string; name: string; size?: number; html?: boolean; grid?: boolean; children: ReactNode;
}) {
  const limit = html ? compactLimit : DOCUMENT_PREVIEW_MAX_BYTES;
  const host = useRef<HTMLSpanElement>(null);
  const [data, setData] = useState<ArrayBuffer>();
  const [failed, setFailed] = useState(false);
  const fallback = useCallback(() => setFailed(true), []);
  useEffect(() => {
    if (!host.current || !size || size < 0 || size > limit || !window.IntersectionObserver) return;
    // Release large decks outside the viewport instead of retaining every visited slide.
    let active: AbortController | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) {
        active?.abort();
        active = undefined;
        setData(undefined);
        return;
      }
      if (active) return;
      if (size <= compactLimit) observer.disconnect();
      const controller = new AbortController();
      active = controller;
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
    }, { rootMargin: '120px' });
    observer.observe(host.current);
    return () => { active?.abort(); observer.disconnect(); };
  }, [url, size, limit, fallback]);
  const Slides = /\.pdf$/i.test(name) ? Pdf : Deck;
  return <span ref={host} className={'relative grid shrink-0 place-items-center overflow-hidden rounded-lg bg-muted ring-1 ring-border/70 ' + (grid ? 'h-20 w-full' : 'size-11')}>
    {data && !failed && html ? <HtmlCover data={data} /> : data && !failed ? <span inert aria-hidden className="pointer-events-none relative block size-full">
      {/* The slide viewer clamps zoom to 10%. Give it a larger layout box
          and scale the whole slide back down so small covers don't crop. */}
      <span className={Slides === Pdf
        ? (grid ? 'absolute inset-0' : 'absolute inset-x-0 -inset-y-1/2')
        : (grid ? 'absolute left-0 top-0 size-[400%] origin-top-left scale-[0.25]'
          : 'absolute left-0 top-0 size-[800%] origin-top-left scale-[0.125]')}>
        <Slides data={data} page={0} thumbnail onLoad={loaded} onError={fallback} />
      </span>
    </span> : children}
  </span>;
}
