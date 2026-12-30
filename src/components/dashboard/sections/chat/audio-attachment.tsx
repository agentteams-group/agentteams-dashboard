'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Loader2, Music2, Play } from 'lucide-react';

interface AudioAttachmentProps {
  name: string;
  size?: number;
  src?: string;
  load?: (_signal: AbortSignal) => Promise<Blob>;
  children: ReactNode;
}

export function AudioAttachment({ name, size, src, load, children }: AudioAttachmentProps) {
  const audio = useRef<HTMLAudioElement>(null);
  const pending = useRef<AbortController | null>(null);
  const local = useRef('');
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  useEffect(() => () => {
    pending.current?.abort();
    if (local.current) URL.revokeObjectURL(local.current);
  }, []);

  async function play() {
    const player = audio.current;
    if (!player || state === 'loading') return;
    const request = new AbortController();
    pending.current = request;
    setState('loading');
    try {
      if (load) {
        const blob = await load(request.signal);
        if (request.signal.aborted) return;
        if (local.current) URL.revokeObjectURL(local.current);
        player.src = local.current = URL.createObjectURL(blob);
      } else if (state === 'error') player.load();
      await player.play();
      if (!request.signal.aborted) setState('ready');
    } catch {
      if (!request.signal.aborted) setState('error');
    }
  }

  const format = name.match(/\.(mp3|wav|m4a|ogg|oga|flac|aac|opus)$/i)?.[1].toUpperCase() || '音频';
  const icon = 'grid size-10 shrink-0 place-items-center rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400';
  return (
    <div className="my-2 w-[min(100%,23rem)] min-w-0 rounded-xl border bg-card p-3">
      <div className="flex items-center gap-3">
        {state === 'ready' ? <span className={icon}><Music2 className="size-5" /></span> :
          <button type="button" aria-label={'试听 ' + name} disabled={state === 'loading'} onClick={play}
            className={icon + ' hover:bg-emerald-500/20 focus-visible:ring-2 focus-visible:ring-ring'}>
            {state === 'loading' ? <Loader2 className="size-5 animate-spin" /> : <Play className="size-4 fill-current" />}
          </button>}
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-sm font-semibold [overflow-wrap:anywhere]" title={name}>{name}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{format}
            {!!size && ' · ' + (size >= 1048576 ? (size / 1048576).toFixed(1) + ' MB' : Math.ceil(size / 1024) + ' KB')}
            {state === 'loading' && ' · 加载中…'}
          </p>
        </div>
        {children}
      </div>
      <audio ref={audio} src={src} aria-label={'播放 ' + name} controls preload="none"
        hidden={state !== 'ready'} className="mt-2 h-10 w-full min-w-0"
        onLoadedMetadata={() => setState('ready')} onError={() => setState('error')} />
      {state === 'error' && <p role="alert" className="mt-2 text-xs text-destructive">试听失败，请重试或下载原文件。</p>}
    </div>
  );
}
