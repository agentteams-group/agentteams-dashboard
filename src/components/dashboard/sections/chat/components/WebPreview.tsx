'use client';

import { createContext, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, Globe, Loader2, RotateCw, X } from 'lucide-react';

export type WebLink = { url: URL; label: string };
export const WebPreviewContext = createContext<((_link: WebLink) => void) | null>(null);

interface Paper {
  title: string[];
  author?: { given?: string; family?: string; name?: string }[];
  'container-title'?: string[];
  published?: { 'date-parts'?: number[][] };
  abstract?: string;
}

function PaperPreview({ doi, label }: { doi: string; label: string }) {
  const { data, isPending, refetch } = useQuery({
    queryKey: ['crossref', doi],
    queryFn: async ({ signal }) => {
      const response = await fetch('https://api.crossref.org/works/' + doi, {
        signal, credentials: 'omit', referrerPolicy: 'no-referrer',
      });
      if (!response.ok) throw new Error('Crossref unavailable');
      const paper: Paper = (await response.json()).message;
      if (!paper?.title?.[0]) throw new Error('Missing title');
      return paper;
    },
    staleTime: 600_000,
    retry: false,
  });
  const authors = data?.author?.map(a => a.name || [a.given, a.family].filter(Boolean).join(' '));
  const publication = [data?.['container-title']?.[0], data?.published?.['date-parts']?.[0]?.[0]].filter(Boolean);
  const abstract = data?.abstract?.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return <article className="min-h-0 flex-1 overflow-y-auto p-5 text-sm leading-relaxed [overflow-wrap:anywhere]">
    <div className="mb-3 flex items-center gap-2 text-xs text-muted-foreground">
      <span className="rounded bg-muted px-1.5 py-0.5 text-foreground">论文</span>
      {publication.join(' · ')}
    </div>
    <h3 className="text-base font-medium leading-snug">{data?.title[0] || label}</h3>
    {authors?.length ? <p className="mt-2 text-muted-foreground">{authors.join(', ')}</p> : null}
    <p className="mt-3 text-xs text-muted-foreground">DOI {doi}</p>
    <div className="mt-5 border-t border-border pt-4">
      {isPending ? <p role="status">正在获取论文信息…</p> : !data ? <p role="status">
        暂时无法获取论文信息。<button type="button" className="underline" onClick={() => void refetch()}>重试</button>
      </p> : <>
        {abstract ? <><h4 className="mb-2 font-medium">摘要</h4><p>{abstract}</p></> :
          <p className="text-muted-foreground">未提供公开摘要，可打开原文查看。</p>}
        <p className="mt-5 text-xs text-muted-foreground">来源 · Crossref</p>
      </>}
    </div>
  </article>;
}

export function WebPreview({ link: { url, label }, onClose }: { link: WebLink; onClose: () => void }) {
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const doi = ['doi.org', 'dx.doi.org'].includes(url.hostname) && /^\/10\.\d{4,9}\/.+/.test(url.pathname)
    ? url.pathname.slice(1) : null;
  const iconClass = 'grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground';
  return <div className="flex h-full flex-col">
    <div className="flex shrink-0 items-center gap-1 border-b border-border px-2 py-1.5 text-xs">
      <Globe className="mx-1 size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate" title={url.href}>{url.host}</span>
      {!doi && <button type="button" className={iconClass} aria-label="重新加载" title="重新加载"
        onClick={() => { setLoading(true); setReload(n => n + 1); }}>
        {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RotateCw className="size-3.5" />}
      </button>}
      <a className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1 hover:bg-muted" href={url.href}
        target="_blank" rel="noopener noreferrer">打开原文<ExternalLink className="size-3" /></a>
      <button type="button" className={iconClass} aria-label="关闭网页" title="关闭网页" onClick={onClose}><X className="size-4" /></button>
    </div>
    {doi ? <PaperPreview doi={doi} label={label} /> : <>
      <iframe key={reload} title="网页预览" className="min-h-0 w-full flex-1 border-0 bg-white"
        src={url.href} sandbox="allow-scripts" referrerPolicy="no-referrer" onLoad={() => setLoading(false)} />
      <p className="border-t border-border px-3 py-1.5 text-xs text-muted-foreground">若网站不支持预览，请点击「打开原文」。</p>
    </>}
  </div>;
}
