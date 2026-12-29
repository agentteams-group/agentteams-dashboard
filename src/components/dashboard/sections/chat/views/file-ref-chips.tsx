'use client';
import { AudioPreview, isAudioName } from '@/components/dashboard/sections/files/audio-preview';

import { useContext, useRef, useState } from 'react';
import { mxcToDownloadUrl } from '@/lib/matrix-media';
import { agentteamsApi } from '@/lib/agentteams-api';
import { collaborationFilesUrl } from '@/lib/collaboration-files';
import { MediaViewer } from '../media-viewer';
import { DocumentCover } from '../document-cover';
import { ChatFileIcon } from '../chat-file-icon';
import { AttachmentPreviewContext, AttachmentPreviewDrawer, attachmentPreviewKind, type PreviewAttachment } from '../attachment-preview';
import { ChevronLeft, ChevronRight, Download, FileIcon, Play } from 'lucide-react';
import type { FileRef } from '@/lib/file-refs';

function formatSize(size?: number): string | null {
  if (size === undefined) return null;
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function address({ workspace, key, name }: FileRef) {
  if (!workspace || !workspace.ownerName || key.split('/').some(p => !p || p === '..' || p === '.') ||
      key.split('/').at(-1) !== name) return;
  const owner = workspace.ownerName;
  if (workspace.kind === 'worker') {
    if (/^[a-zA-Z0-9_-]+$/.test(owner) && key.replace(/^agents\//, '').startsWith(owner + '/')) {
      return agentteamsApi.downloadWorkerFileUrl(owner, key);
    }
  } else {
    const match = /^teams\/[^/]+\/shared\/(.+)$/.exec(key);
    if (match) return collaborationFilesUrl({ team: owner }, { key: match[1] });
  }
}

type Item = FileRef & { url?: string; caption?: string };

export function matrixAlbum(content?: Record<string, unknown>): Item[] | undefined {
  const album = content?.['com.agentteams.image_album'] as {version?: number; images?: unknown[]} | undefined;
  const images = album?.images;
  if (content?.msgtype !== 'm.image' || album?.version !== 1 || !Array.isArray(images) ||
      images.length < 2 || images.length > 20) return;
  const result: Item[] = [];
  for (const item of images) {
    if (!item || typeof item !== 'object') return;
    const {url, filename, caption, info} = item as Record<string, unknown>;
    if (typeof url !== 'string' || !/^mxc:\/\/[a-zA-Z0-9.:-]+\/[a-zA-Z0-9_-]+$/.test(url) ||
        typeof filename !== 'string' || !filename || /[\/\\\0]/.test(filename) ||
        (!result.length && url !== content.url)) return;
    const size = (info as {size?: unknown} | undefined)?.size;
    result.push({ key: url + '#' + result.length, name: filename, url: mxcToDownloadUrl(url),
      size: typeof size === 'number' ? size : undefined, caption: typeof caption === 'string' ? caption : undefined });
  }
  return result;
}

function FileRow({ file }: { file: Item }) {
  const open = useContext(AttachmentPreviewContext);
  const [preview, setPreview] = useState<PreviewAttachment>();
  const { url, name, workspace, size } = file;
  const kind = attachmentPreviewKind({ filename: name, mimetype: '' });
  const icon = <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-muted text-xs font-semibold text-muted-foreground">
    {kind === 'document' ? name.split('.').pop()?.toUpperCase() : <FileIcon className="size-5" />}
  </span>;
  const show = () => {
    if (url && kind) (open ?? setPreview)({ filename:name, url:new URL(url, location.origin).href, mimetype:'', homeserver:'' });
  };
  return <div className="flex w-full min-w-0 items-center gap-3 px-3 py-2 text-sm">
    {kind === 'document' && url ? <button type="button" className="shrink-0" onClick={show} aria-label={'预览 '+name}>
      <DocumentCover url={url} name={name} size={size}>{icon}</DocumentCover>
    </button> : <ChatFileIcon name={name}>{icon}</ChatFileIcon>}
    <div className="min-w-0 flex-1">
      {url && kind ? <button type="button" className="block max-w-full truncate text-left font-medium hover:underline" title={name}
        onClick={show}>{name}</button>
        : <p className="truncate font-medium" title={name}>{name}</p>}
      <div className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
        <span>{[workspace?.ownerName || '工作空间引用',formatSize(size)].filter(Boolean).join(' · ')}</span>
        <details className="min-w-0"><summary className="cursor-pointer">查看路径</summary><p className="break-all">{file.key}</p></details>
      </div>
    </div>
    {url && <a className="p-2 text-muted-foreground hover:text-foreground" href={url} download={name} aria-label={'下载 '+name}><Download className="size-4" /></a>}
    {preview && <AttachmentPreviewDrawer file={preview} onClose={() => setPreview(undefined)} />}
  </div>;
}

export function Gallery({ images }: { images: Item[] }) {
  const [selected, select] = useState(0);
  const [large, enlarge] = useState(false);
  const [failed, fail] = useState<string[]>([]);
  const touch = useRef<[number,number] | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const index = Math.min(selected, images.length - 1);
  const file = images[index];
  const move = (next: number) => {
    const i = (next + images.length) % images.length;
    select(i);
    strip.current?.children[i]?.scrollIntoView?.({ block:'nearest', inline:'nearest' });
  };
  return <div className="w-full max-w-lg space-y-2" role="group" aria-label="消息图片"
    onKeyDown={e => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        move(index + (e.key === 'ArrowLeft' ? -1 : 1));
      }
    }}>
    <div className="relative overflow-hidden rounded-xl bg-muted"
      onTouchStart={e => { touch.current = [e.touches[0].clientX,e.touches[0].clientY]; }}
      onTouchEnd={e => {
        if (!touch.current) return;
        const dx = e.changedTouches[0].clientX - touch.current[0];
        if (Math.abs(dx) > Math.max(36, Math.abs(e.changedTouches[0].clientY - touch.current[1]))) move(index + (dx < 0 ? 1 : -1));
        touch.current = null;
      }}>
      {failed.includes(file.key) ? file.workspace ? <FileRow file={file} /> :
        <a className="block p-4 underline" href={file.url} download={file.name}>下载 {file.name}</a> :
        <button type="button" className="block aspect-video w-full cursor-zoom-in" onClick={() => enlarge(true)} aria-label={'查看原图 '+file.name}>
          <img className="size-full object-contain" src={file.url} loading="lazy" alt={file.name} onError={() => fail(old => [...old,file.key])} />
        </button>}
      {images.length > 1 && !failed.includes(file.key) && <>
        <span className="absolute top-3 left-3 rounded-full bg-black/60 px-2.5 py-1 text-xs text-white">{index+1} / {images.length}</span>
        {[ChevronLeft,ChevronRight].map((Icon,i) => <button type="button" key={i} aria-label={i ? '下一张' : '上一张'}
          className={'absolute top-1/2 -translate-y-1/2 rounded-full bg-black/45 p-2 text-white hover:bg-black/70 '+(i ? 'right-2' : 'left-2')}
          onClick={() => move(index+(i ? 1 : -1))}><Icon className="size-4" /></button>)}
      </>}
    </div>
    {file.caption && <p className="break-words text-sm text-muted-foreground">{file.caption}</p>}
    {images.length > 1 && <div ref={strip} className="flex gap-1.5 overflow-x-auto">
      {images.map((image,i) => <button type="button" key={image.key} aria-pressed={index===i} aria-label={'第 '+(i+1)+' 张 '+image.name}
        className="size-14 shrink-0 rounded-xl border-2 border-transparent p-0.5 aria-pressed:border-foreground" onClick={() => move(i)}>
        <img src={image.url} alt="" loading="lazy" className="size-full rounded-lg object-cover" />
      </button>)}
    </div>}
    {large && file.url && <MediaViewer key={file.key} src={file.url} filename={file.name} onClose={() => enlarge(false)} />}
  </div>;
}

export function Video({ file, autoPlay = false }: { file: Item; autoPlay?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [duration, setDuration] = useState(0);
  const [playing, play] = useState(false);
  const [failed, fail] = useState(false);
  if (failed) return autoPlay ? <a href={file.url} download={file.name}>无法播放，下载原文件</a> : <FileRow file={file} />;
  return <div className={'relative aspect-video w-full overflow-hidden rounded-xl bg-black text-white '+(autoPlay ? '' : 'max-w-lg')}>
    <video ref={ref} src={file.url+'#t=0.001'} className="size-full object-contain" playsInline autoPlay={autoPlay} controls={playing || autoPlay}
      preload={file.size && file.size <= 16*1024*1024 ? 'metadata' : 'none'}
      onError={() => fail(true)} onPlay={() => play(true)} onEnded={() => play(false)}
      onLoadedMetadata={e => setDuration(Math.round(e.currentTarget.duration))} />
    {!playing && !autoPlay && <>
      <button type="button" aria-label={'播放视频 '+file.name} className="absolute inset-0 grid place-items-center"
        onClick={() => void ref.current?.play().catch(() => fail(true))}><Play className="size-12 rounded-full bg-black/60 fill-white p-3" /></button>
      <a href={file.url} download={file.name} aria-label={'下载 '+file.name} className="absolute top-2 right-2 rounded-full bg-black/55 p-2"><Download className="size-4" /></a>
      <span className="pointer-events-none absolute bottom-2 left-2 rounded bg-black/60 px-2 py-1 text-xs">{duration > 0 && Number.isFinite(duration)
        ? Math.floor(duration/60)+':'+String(duration%60).padStart(2,'0') : file.name}</span>
    </>}
  </div>;
}

export function FileRefChips({ refs, className }: { refs: FileRef[]; className?: string }) {
  const [expanded, expand] = useState(false);
  const photos: Item[] = [], videos: Item[] = [], files: Item[] = [];
  const seen = new Set<string>();
  for (const ref of refs) {
    if (seen.has(ref.key)) continue;
    seen.add(ref.key);
    const item = { ...ref, url:address(ref) };
    if (item.url && /\.(jpe?g|png|webp|gif|bmp)$/i.test(item.name)) photos.push(item);
    else if (item.url && /\.(mp4|mov|m4v|webm)$/i.test(item.name)) videos.push(item);
    else files.push(item);
  }
  if (!refs.length) return null;
  return <div className={'flex min-w-0 flex-col gap-3 '+(className ?? '')}>
    {photos.length > 0 && <Gallery images={photos} />}
    {videos.map(file => <Video key={file.url} file={file} />)}
    {files.length > 0 && <div className="w-full max-w-lg divide-y rounded-xl border bg-card">
      {files.slice(0,expanded ? files.length : 3).map(file => <div key={file.url ?? file.key}>
        <FileRow file={file} />
        {file.url && isAudioName(file.name) && <AudioPreview name={file.name} src={file.url} />}
      </div>)}
      {files.length > 3 && <button type="button" aria-expanded={expanded} onClick={() => expand(!expanded)}
        className="w-full py-2 text-sm text-emerald-800 dark:text-emerald-200">{expanded ? '收起文件' : '展开其余 '+(files.length-3)+' 个文件'}</button>}
    </div>}
  </div>;
}
