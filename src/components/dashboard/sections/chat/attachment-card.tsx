'use client';
import { AudioAttachment } from './audio-attachment';
import { isAudioName } from '@/components/dashboard/sections/files/audio-preview';

import { downloadOriginal } from '@/lib/chat-media-client';
import { useContext, useState, type ReactNode } from 'react';
import { AlertTriangle, Download, Ellipsis, FileText } from 'lucide-react';
import { apiUrl } from '@/lib/api-base';
import type { AttachmentPayload } from '@/lib/a2ui/parser';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { mxcToDownloadUrl } from '@/lib/matrix-media';
import { useMatrixStore } from '@/lib/matrix-store';
import { SaveToHumanFiles } from './save-to-human-files';
import { AttachmentPreviewContext, AttachmentPreviewDrawer, attachmentPreviewKind } from './attachment-preview';
import { cn } from '@/lib/utils';
import { DocumentCover } from './document-cover';
import { ChatFileIcon } from './chat-file-icon';

interface AttachmentCardProps {
  payload: AttachmentPayload & { size?: number };
  homeserver?: string;
  compact?: boolean;
  chat?: boolean;
  outgoing?: boolean;
}

export function ChatAttachmentActions({ children, overlay = false, onClose, panelClassName }: {
  children: ReactNode; overlay?: boolean; onClose?: () => void; panelClassName?: string;
}) {
  return (
    <Popover onOpenChange={open => { if (!open) onClose?.(); }}>
      <PopoverTrigger asChild>
        <button type="button" aria-label="文件操作"
          className={cn('grid size-10 shrink-0 place-items-center rounded-full focus-visible:ring-2 focus-visible:ring-ring',
            overlay ? 'absolute right-1 top-1 z-10' : 'text-muted-foreground hover:bg-muted data-[state=open]:bg-muted')}>
          <span className={cn('grid size-7 place-items-center rounded-full', overlay && 'bg-black/65 text-white')}>
            <Ellipsis className="size-4" aria-hidden="true" />
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" collisionPadding={10} sideOffset={6} aria-label="附件操作"
        className={cn('grid w-52 max-w-[calc(100vw-20px)] gap-1 rounded-xl p-1.5 text-sm shadow-lg',
          !panelClassName && '[&_button]:min-h-9 [&_button]:w-full [&_button]:rounded-lg [&_button]:px-2.5 [&_button]:text-left [&_button:hover]:bg-muted [&_button:hover]:no-underline [&>a]:flex [&>a]:min-h-9 [&>a]:items-center [&>a]:gap-1.5 [&>a]:rounded-lg [&>a]:px-2.5 [&>a:hover]:bg-muted [&>a>svg]:size-4',
          panelClassName)}>
        {children}
      </PopoverContent>
    </Popover>
  );
}

function attachmentType(mimetype: string, kind: ReturnType<typeof attachmentPreviewKind>) {
  if (kind === 'html') return 'HTML';
  if (kind === 'markdown') return 'Markdown';
  if (kind === 'text') return '文本';
  if (mimetype.startsWith('application/pdf')) return 'PDF';
  if (mimetype.startsWith('application/zip')) return '压缩包';
  return '文件';
}

export function AttachmentCard({ payload, homeserver, compact, chat, outgoing }: AttachmentCardProps) {
  const { homeserver: storeHomeserver } = useMatrixStore();
  const openPreview = useContext(AttachmentPreviewContext);
  const [standalonePreview, setStandalonePreview] = useState(false);
  if (payload.taskFile) {
    const { team, taskId, artifactId, version } = payload.taskFile;
    const query = new URLSearchParams({ team, artifactId, version });
    const href = apiUrl(`/api/agentteams/tasks/${encodeURIComponent(taskId)}/files?${query}`);
    if (payload.referenceOnly) {
      if (isAudioName(payload.filename)) {
        return <AudioAttachment key={href} name={payload.filename} size={payload.size} src={href}>
          <a href={href} download={payload.filename} aria-label={'下载 ' + payload.filename}
            className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-muted"><Download className="size-4" /></a>
        </AudioAttachment>;
      }
      return <a href={href} download={payload.filename}
        className="my-2 flex items-center gap-3 rounded-xl border bg-muted/30 p-3 hover:bg-muted/60">
        <FileText aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium" title={payload.filename}>{payload.filename}</span>
        <Download aria-label="下载任务文件" className="size-4 shrink-0" />
      </a>;
    }
    return <div className="my-2 flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3">
      <AlertTriangle aria-hidden="true" className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
      <div className="min-w-0 flex-1 basis-44">
        <p className="text-sm font-medium [overflow-wrap:anywhere]">{payload.filename}</p>
        <p className="text-xs text-muted-foreground">可能含有敏感信息，请确认后下载。</p>
      </div>
      <Button asChild size="sm" variant="outline"><a href={href} download={payload.filename}>确认下载</a></Button>
    </div>;
  }
  const file = { ...payload, homeserver: homeserver || storeHomeserver };
  const download = mxcToDownloadUrl(file.url, file.homeserver, { download: true });
  const audioUrl = isAudioName(file.filename, file.mimetype) && mxcToDownloadUrl(file.url, file.homeserver);
  const actions = download && <ChatAttachmentActions>
          <SaveToHumanFiles filename={file.filename} mediaUrl={file.url} homeserver={file.homeserver} />
          <div className="mx-1 h-px bg-border" />
          <a className="text-foreground" href={download} onClick={event => downloadOriginal(event, file.filename)} download target="_blank" rel="noopener noreferrer"
            aria-label={`下载 ${file.filename}`}><Download aria-hidden="true" />下载文件</a>
        </ChatAttachmentActions>;
  if (audioUrl) return <AudioAttachment key={audioUrl} src={audioUrl} name={file.filename} size={file.size}>
    {actions}
  </AudioAttachment>;
  const kind = attachmentPreviewKind(file);
  const ext = file.filename.split('.').pop()?.toUpperCase() ?? '';
  const badge = /^(PPTX?|PDF|DOCX?|XLSX?|CSV)$/.test(ext) && file.filename.includes('.') ? ext : '';
  const type = badge || attachmentType(payload.mimetype, kind);
  const tone = type.startsWith('PPT') ? 'bg-orange-500/10 text-orange-700 dark:text-orange-300'
    : type.startsWith('DOC') ? 'bg-blue-500/10 text-blue-700 dark:text-blue-300'
    : /^(XLSX?|CSV)$/.test(type) ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
    : type === 'PDF' ? 'bg-red-500/10 text-red-700 dark:text-red-300' : 'bg-muted text-muted-foreground';
  const size = file.size ? (file.size >= 1_048_576 ? `${(file.size / 1_048_576).toFixed(1)} MB` : `${(file.size / 1024).toFixed(1)} KB`) : null;

  function showPreview() {
    if (openPreview) openPreview(file);
    else setStandalonePreview(true);
  }

  if (chat) {
    const icon = <span className={cn('grid size-11 shrink-0 place-items-center rounded-lg text-xs font-semibold', tone)}>
      {type === 'PDF' || badge ? type : <FileText className="size-4" aria-hidden="true" />}
    </span>;
    const cover = (kind === 'document' || (outgoing && kind === 'html')) && file.url.startsWith('mxc://') && mxcToDownloadUrl(file.url, file.homeserver);
    const title = (
      <>
        {cover ? <DocumentCover key={cover} html={kind === 'html'} url={cover} name={file.filename} size={file.size}>{icon}</DocumentCover>
          : <ChatFileIcon name={file.filename}>{icon}</ChatFileIcon>}
        <span className="min-w-0 max-w-full text-left">
          <span className="line-clamp-2 [overflow-wrap:anywhere] text-sm font-semibold" title={file.filename}>{file.filename}</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">{type}{size ? ` · ${size}` : ''}</span>
        </span>
      </>
    );
    return (
      <div data-outgoing-file={outgoing || undefined} className={cn('flex flex-wrap max-w-full gap-1 rounded-xl border bg-card p-2',
        'items-center', outgoing ? 'ml-auto w-80' : 'w-[min(100%,23rem)]')}>
        {kind ? (
          <button type="button" aria-label={`查看 ${file.filename}`} className="flex min-w-0 flex-1 items-center gap-2 rounded-lg focus-visible:ring-2 focus-visible:ring-ring" onClick={showPreview}>
            {title}
          </button>
        ) : <div className="flex min-w-0 flex-1 items-center gap-2">{title}</div>}
        {actions}
        {standalonePreview && <AttachmentPreviewDrawer file={file} onClose={() => setStandalonePreview(false)} />}
      </div>
    );
  }

  return (
    <div className={cn('group/attachment my-2 max-w-full rounded-xl border border-border/70 bg-card transition-colors hover:border-border focus-within:border-border', compact && 'my-1 rounded-lg')}>
      <div className={cn('flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 p-3', compact && 'gap-x-2 p-2')}>
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted/70 text-muted-foreground', compact && 'size-8')}>
            <FileText className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold" title={file.filename}>{file.filename}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{type}{size ? ` · ${size}` : ''}</p>
          </div>
        </div>
        {download && <div className="ml-auto flex shrink-0 items-center gap-1">
          <SaveToHumanFiles filename={file.filename} mediaUrl={file.url} homeserver={file.homeserver} iconsOnly />
          <Button asChild variant="ghost" size="icon" className="size-8 text-muted-foreground">
            <a href={download} onClick={event => downloadOriginal(event, file.filename)} download target="_blank" rel="noopener noreferrer" aria-label={`下载 ${file.filename}`} title="下载"><Download className="size-4" /></a>
          </Button>
          {kind && <Button variant="outline" size="sm" className="h-8 rounded-lg px-2.5"
            aria-label={`查看 ${file.filename}`}
            onClick={event => { event.stopPropagation(); showPreview(); }}>
            查看
          </Button>}
        </div>}
      </div>
      {standalonePreview && <AttachmentPreviewDrawer file={file} onClose={() => setStandalonePreview(false)} />}
    </div>
  );
}
