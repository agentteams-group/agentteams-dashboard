'use client';

import { downloadOriginal, fetchOriginal } from '@/lib/chat-media-client';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import { ChevronUp, ChevronDown, Download, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DOCUMENT_PREVIEW_MAX_BYTES } from '@/lib/document-preview';

export type RenderPageThumbnail = (_index: number, _target: HTMLElement) => Promise<() => void>;

export interface DocumentSlidesProps {
  data: ArrayBuffer;
  page: number;
  thumbnail?: boolean;
  onLoad: (_count: number, _render?: RenderPageThumbnail) => void;
  onError: (_message: string) => void;
}

const PdfSlides = dynamic(() => import('./pdf-slides'), { ssr: false });
const PowerPointSlides = dynamic(() => import('./powerpoint-slides'), { ssr: false });

interface DocumentPreviewProps { url: string; filename: string; accessToken?: string; mimetype?: string; navigationHost?: HTMLElement | null
  controlledPage?: number
  onTurn?: React.Dispatch<React.SetStateAction<number>>
  onCount?: (_count: number) => void
}

export function DocumentPreview(props: DocumentPreviewProps) {
  // A new source gets its own request, page index and parser lifetime.
  return <DocumentPreviewContent key={`${props.url}:${props.filename}:${props.accessToken || ''}`} {...props} />;
}

// The dialog borrows the open document's renderer. Never parse or fetch one copy per page.
function PageThumbnail({ index, render }: { index: number; render: RenderPageThumbnail }) {
  const host = useRef<HTMLSpanElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const element = host.current;
    if (!element || !window.IntersectionObserver) return;
    let cleanup: (() => void) | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      cleanup?.();
      cleanup = undefined;
      if (!entry.isIntersecting) return;
      const target = document.createElement('span');
      element.replaceChildren(target);
      let dispose: (() => void) | undefined;
      cleanup = () => { target.remove(); dispose?.(); };
      void render(index, target).then(release => {
        if (!element.contains(target)) release();
        else dispose = release;
      }).catch(() => { if (element.contains(target)) setFailed(true); });
    }, { rootMargin: '160px 0px' });
    observer.observe(element);
    return () => { observer.disconnect(); cleanup?.(); };
  }, [index, render]);
  return <span aria-hidden className="relative flex min-h-12 w-[176px] max-w-full items-center justify-center overflow-hidden rounded bg-white shadow-sm ring-1 ring-black/10">
    <span ref={host} className="block w-full empty:aspect-video [&>span]:block [&>span:empty]:aspect-video" />
    {failed && <span className="absolute text-xs text-neutral-500">第 {index + 1} 页</span>}
  </span>;
}

function DocumentPreviewContent({ url, filename, accessToken, mimetype, navigationHost, controlledPage, onTurn, onCount }: DocumentPreviewProps) {
  const [data, setData] = useState<ArrayBuffer | null>(null);
  const [localPage, setLocalPage] = useState(0);
  const setPage = onTurn ?? setLocalPage;
  const [count, setCount] = useState(0);
  const page = Math.min(controlledPage ?? localPage, Math.max(0, count - 1));
  const [error, setError] = useState<string | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const activeDotRef = useRef<HTMLButtonElement>(null);
  const [renderThumbnail, setRenderThumbnail] = useState<RenderPageThumbnail>();
  const onLoad = useCallback((pages: number, render?: RenderPageThumbnail) => {
    setRenderThumbnail(() => render);
    if (pages < 1) setError('文件中没有可预览的页面');
    else { setCount(pages); onCount?.(pages); }
  }, [onCount]);
  const onError = useCallback((message: string) => setError(message), []);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetchOriginal(url, {
          signal: controller.signal, cache: 'no-store',
          headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        if (Number(response.headers.get('content-length')) > DOCUMENT_PREVIEW_MAX_BYTES) {
          throw new Error('文件超过 100 MB，请下载后查看');
        }
        const buffer = await response.arrayBuffer();
        if (buffer.byteLength > DOCUMENT_PREVIEW_MAX_BYTES) throw new Error('文件超过 100 MB，请下载后查看');
        if (!controller.signal.aborted) setData(buffer);
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : '无法读取文件');
      }
    })();
    return () => controller.abort();
  }, [url, accessToken]);

  // Capture the first wheel event as soon as the page controls are visible.
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage || !count) return;
    let lastTurn = -Infinity;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      event.preventDefault();
      // Throttle high-frequency wheel events from trackpad momentum.
      const now = performance.now();
      if ((event.deltaMode === 0 && Math.abs(event.deltaY) < 4) || now - lastTurn < 400) return;
      lastTurn = now;
      setPage((current) => Math.max(0, Math.min(count - 1, current + Math.sign(event.deltaY))));
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [count, setPage]);

  useEffect(() => {
    const dialog = stageRef.current?.closest<HTMLElement>('[role="dialog"]');
    if (!dialog || !count) return;
    const turnPage = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable], [role="slider"]')) return;
      const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
      if (!back && event.key !== 'ArrowRight' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      event.stopPropagation();
      setPage(current => Math.max(0, Math.min(count - 1, current + (back ? -1 : 1))));
    };
    dialog.addEventListener('keydown', turnPage);
    return () => dialog.removeEventListener('keydown', turnPage);
  }, [count, error, setPage]);

  const selectedThumbnail = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    for (const item of [selectedThumbnail.current, activeDotRef.current]) {
      if (item?.offsetWidth) item.scrollIntoView?.({ block: 'nearest' });
    }
  }, [page, navigationHost, renderThumbnail]);

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm">
        <p role="alert" className="text-muted-foreground">预览失败：{error}</p>
        <Button variant="outline" size="sm" asChild>
          <a href={url} onClick={event => downloadOriginal(event, filename)} download><Download className="h-3.5 w-3.5" />下载原文件</a>
        </Button>
      </div>
    );
  }

  const sidebar = navigationHost && renderThumbnail && count > 0;
  const Slides = /\.pdf$/i.test(filename) || mimetype?.toLowerCase().split(';')[0] === 'application/pdf' ? PdfSlides : PowerPointSlides;
  return (
    <section aria-label={`${filename} 分页预览`} className="flex h-full min-h-0 min-w-0 bg-muted/30">
      <div ref={stageRef} aria-label="幻灯片画布" className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
        {count === 0 && (
          <div role="status" className="absolute inset-0 flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />正在加载预览…
          </div>
        )}
        {data && <Slides data={data} page={page} onLoad={onLoad} onError={onError} />}
      </div>
      {sidebar && createPortal(<>
        <div className="flex items-center gap-1 px-4 py-2">
          <span className="mr-auto text-sm font-medium">页面</span>
          <span aria-live="polite" className="mr-1 text-xs tabular-nums text-muted-foreground">{page + 1} / {count}</span>
          <Button variant="ghost" size="icon" className="size-7" aria-label="上一页" disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronUp /></Button>
          <Button variant="ghost" size="icon" className="size-7" aria-label="下一页" disabled={page === count - 1} onClick={() => setPage(page + 1)}><ChevronDown /></Button>
        </div>
        <nav aria-label="页面缩略图" className="custom-scrollbar min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-3 pb-3">
          {Array.from({ length: count }, (_, index) => (
            <button key={index} ref={page === index ? selectedThumbnail : undefined}
              type="button" aria-label={`第 ${index + 1} 页`} aria-current={page === index ? 'page' : undefined}
              onClick={() => setPage(index)}
              className="flex w-full items-center gap-2 rounded-lg py-2 pl-1 pr-2 text-xs tabular-nums text-muted-foreground hover:bg-muted aria-[current=page]:bg-emerald-500/10 aria-[current=page]:font-semibold aria-[current=page]:text-emerald-700 dark:aria-[current=page]:text-emerald-300 focus-visible:outline-ring">
              <span className="w-6 shrink-0">{index + 1}</span>
              <span className={page === index ? 'rounded ring-2 ring-emerald-500' : ''}>
                <PageThumbnail index={index} render={renderThumbnail} />
              </span>
            </button>
          ))}
        </nav>
      </>, navigationHost)}
      {count > 0 && (
        <div className={`flex w-14 shrink-0 flex-col items-center gap-1 border-l bg-background py-2 ${sidebar ? 'md:hidden' : ''}`}>
          <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" aria-label="上一页" disabled={page === 0} onClick={() => setPage(page - 1)}>
            <ChevronUp className="h-4 w-4" />
          </Button>
          <nav aria-label="选择页面" className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto custom-scrollbar">
            {Array.from({ length: count }, (_, index) => (
              <button
                key={index}
                ref={page === index ? activeDotRef : undefined}
                type="button"
                aria-label={`第 ${index + 1} 页`}
                title={`第 ${index + 1} 页`}
                aria-current={page === index ? 'page' : undefined}
                onClick={() => setPage(index)}

                className="flex h-8 w-10 shrink-0 items-center justify-center rounded-md text-xs tabular-nums text-muted-foreground hover:bg-muted aria-[current=page]:bg-primary aria-[current=page]:font-semibold aria-[current=page]:text-primary-foreground focus-visible:outline-2 focus-visible:outline-ring"
              >
                {index + 1}
              </button>
            ))}
          </nav>
          <span aria-live="polite" className="shrink-0 text-xs tabular-nums text-muted-foreground">{page + 1}/{count}</span>
          <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" aria-label="下一页" disabled={page === count - 1} onClick={() => setPage(page + 1)}>
            <ChevronDown className="h-4 w-4" />
          </Button>
        </div>
      )}
    </section>
  );
}
