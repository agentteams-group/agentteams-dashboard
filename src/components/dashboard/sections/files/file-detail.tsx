'use client';

import { useEffect, useState } from 'react';
import {
  Download,
  Eye,
  FolderOpen,
  Loader2,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import {
  TEXT_EDIT_MAX_BYTES,
  fileTypeLabel,
  fmtBytes,
  fmtTs,
  isEditableText,
  maskEtag,
} from '@/lib/files-model';
import { humanFilesApi, humanFileDownloadUrl, type HumanFileEntry } from '@/lib/human-files-api';
import { DocumentPreview } from '@/components/dashboard/document-preview';
import { isSlideDocument } from '@/lib/document-preview';
import { isImageName } from './file-views';
import { $t } from '@/lib/i18n';

const TEXT_PREVIEW_EXT = new Set([
  'md',
  'markdown',
  'txt',
  'json',
  'yaml',
  'yml',
  'csv',
  'tsv',
  'log',
  'xml',
  'sql',
  'ini',
  'conf',
  'toml',
  'html',
  'css',
  'js',
  'ts',
  'tsx',
  'jsx',
  'py',
  'go',
  'sh',
]);

type PreviewState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'image'; url: string }
  | { kind: 'text'; text: string }
  | { kind: 'unsupported' }
  | { kind: 'error'; message: string };

export function PreviewDialog({
  open,
  onOpenChange,
  humanName,
  entry,
  path,
}: {
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  humanName: string;
  entry: HumanFileEntry | null;
  path: string;
}) {
  const [state, setState] = useState<PreviewState>({ kind: 'idle' });

  useEffect(() => {
    if (!open || !entry || isSlideDocument(entry.name)) {
      setState({ kind: 'idle' });
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;
    const run = async () => {
      if (isImageName(entry.name)) {
        setState({ kind: 'loading' });
        try {
          const blob = await humanFilesApi.download(humanName, path, { size: entry.size });
          if (cancelled) return;
          objectUrl = URL.createObjectURL(blob);
          setState({ kind: 'image', url: objectUrl });
        } catch (err) {
          if (!cancelled) setState({ kind: 'error', message: err instanceof Error ? err.message : $t('components.dashboard.sections.files.file-detail.run.1') });
        }
        return;
      }
      const ext = entry.name.split('.').pop()?.toLowerCase() ?? '';
      if (TEXT_PREVIEW_EXT.has(ext) && (entry.size ?? 0) <= TEXT_EDIT_MAX_BYTES) {
        setState({ kind: 'loading' });
        try {
          const r = await humanFilesApi.readText(humanName, path);
          if (!cancelled) setState({ kind: 'text', text: r.text });
        } catch (err) {
          if (!cancelled) setState({ kind: 'error', message: err instanceof Error ? err.message : $t('components.dashboard.sections.files.file-detail.run.2') });
        }
        return;
      }
      setState({ kind: 'unsupported' });
    };
    void run();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [open, entry, humanName, path]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={entry && isSlideDocument(entry.name)
        ? 'inset-y-0 left-auto right-0 top-0 flex h-dvh w-[min(52rem,100vw)] max-w-none translate-x-0 translate-y-0 flex-col rounded-none sm:max-w-none'
        : 'flex max-h-[85vh] flex-col sm:max-w-2xl'}>
        <DialogHeader>
          <DialogTitle className="truncate">{entry?.name ?? ''}</DialogTitle>
          <DialogDescription>{path}</DialogDescription>
        </DialogHeader>
        {entry && isSlideDocument(entry.name) && <div className="min-h-0 flex-1 overflow-hidden rounded-lg border">
          <DocumentPreview url={humanFileDownloadUrl(humanName, path)} filename={entry.name} />
        </div>}
        {!(entry && isSlideDocument(entry.name)) && (
        <div className="min-h-0 flex-1 overflow-auto rounded-lg border bg-muted/20 p-2">
          {state.kind === 'loading' && (
            <p className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />{$t('components.dashboard.sections.files.file-detail.PreviewDialog.1')}
            </p>
          )}
          {state.kind === 'image' && (
            <img src={state.url} alt={entry?.name ?? ''} className="mx-auto max-h-[60vh] object-contain" />
          )}
          {state.kind === 'text' && (
            <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-5">{state.text}</pre>
          )}
          {state.kind === 'unsupported' && (
            <p className="py-8 text-center text-xs text-muted-foreground" role="status">
              {$t('components.dashboard.sections.files.file-detail.PreviewDialog.2')}
            </p>
          )}
          {state.kind === 'error' && (
            <p role="alert" className="py-8 text-center text-xs text-destructive">
              {state.message}
            </p>
          )}
        </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export interface FileDetailProps {
  humanName: string;
  entry: HumanFileEntry | null;
  path: string;
  dirPath: string;
  childCount?: number;
  canAdmin: boolean;
  onClose: () => void;
  onDownload: (_entry: HumanFileEntry) => void;
  onRename: (_entry: HumanFileEntry) => void;
  onMove: (_entry: HumanFileEntry) => void;
  onEdit: (_entry: HumanFileEntry) => void;
  onDelete: (_entry: HumanFileEntry) => void;
  onOpenDir: (_entry: HumanFileEntry) => void;
}

/** File/directory detail card (10px outer radius, opaque, scrolls independently). */
export function FileDetailCard({
  humanName,
  entry,
  path,
  dirPath,
  childCount,
  canAdmin,
  onClose,
  onDownload,
  onRename,
  onMove,
  onEdit,
  onDelete,
  onOpenDir,
}: FileDetailProps) {
  const [previewOpen, setPreviewOpen] = useState(false);
  if (!entry) return null;
  const isDir = entry.type === 'directory';
  const editable = !isDir && isEditableText(entry.name, entry.size);
  const previewable = !isDir && (isSlideDocument(entry.name) || isImageName(entry.name) || isEditableText(entry.name, entry.size));

  return (
    <div
      className={cn(
        'flex h-full min-h-0 flex-col gap-3 overflow-hidden rounded-xl border bg-card p-3',
      )}
      data-testid="file-detail-card"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium" title={entry.name}>
            {entry.name}
          </p>
          <p className="truncate text-xs text-muted-foreground" title={path || dirPath}>
            {path || dirPath || $t('components.dashboard.sections.files.file-detail.FileDetailCard.1')}
          </p>
        </div>
        <Button variant="ghost" size="icon" className="size-11 shrink-0 sm:size-8" aria-label={$t('components.dashboard.sections.files.file-detail.FileDetailCard.2')} onClick={onClose}>
          <X className="size-4" />
        </Button>
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto text-xs">
        <dl className="grid grid-cols-[72px_minmax(0,1fr)] gap-y-1.5">
          <dt className="text-muted-foreground">{$t('components.dashboard.sections.files.file-detail.FileDetailCard.3')}</dt>
          <dd>{fileTypeLabel(entry)}</dd>
          <dt className="text-muted-foreground">{$t('components.dashboard.sections.files.file-detail.FileDetailCard.4')}</dt>
          <dd>{isDir ? $t('components.dashboard.sections.files.file-detail.FileDetailCard.5', childCount ?? 0) : fmtBytes(entry.size)}</dd>
          <dt className="text-muted-foreground">{$t('components.dashboard.sections.files.file-detail.FileDetailCard.6')}</dt>
          <dd>{fmtTs(entry.updatedAt) || '—'}</dd>
          <dt className="text-muted-foreground">{$t('components.dashboard.sections.files.file-detail.FileDetailCard.7')}</dt>
          <dd className="break-all font-mono">{path || '/'}</dd>
          {!isDir && (
            <>
              <dt className="text-muted-foreground">ETag</dt>
              <dd className="font-mono">{maskEtag(entry.etag)}</dd>
            </>
          )}
        </dl>
        {!canAdmin && (
          <p className="text-xs text-muted-foreground">
            <Badge variant="outline" className="mr-1 text-xs">{$t('components.dashboard.sections.files.file-detail.FileDetailCard.8')}</Badge>
            {$t('components.dashboard.sections.files.file-detail.FileDetailCard.9')}
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        {isDir ? (
          <Button className="col-span-2 h-11" variant="outline" onClick={() => onOpenDir(entry)}>
            <FolderOpen className="size-4" />{$t('components.dashboard.sections.files.file-detail.FileDetailCard.10')}
          </Button>
        ) : (
          <>
            <Button className="h-11" variant="outline" onClick={() => onDownload(entry)}>
              <Download className="size-4" />{$t('components.dashboard.sections.files.file-detail.FileDetailCard.11')}
            </Button>
            <Button
              className="h-11"
              variant="outline"
              disabled={!previewable}
              onClick={() => setPreviewOpen(true)}
            >
              <Eye className="size-4" />{$t('components.dashboard.sections.files.file-detail.FileDetailCard.12')}
            </Button>
          </>
        )}
        <Button className="h-11" variant="outline" onClick={() => onRename(entry)}>
          <Pencil className="size-4" />{$t('components.dashboard.sections.files.file-detail.FileDetailCard.13')}
        </Button>
        <Button className="h-11" variant="outline" onClick={() => onMove(entry)}>
          <FolderOpen className="size-4" />{$t('components.dashboard.sections.files.file-detail.FileDetailCard.14')}
        </Button>
        {!isDir && editable && (
          <Button className="col-span-2 h-11" variant="outline" onClick={() => onEdit(entry)}>
            <Pencil className="size-4" />{$t('components.dashboard.sections.files.file-detail.FileDetailCard.15')}
          </Button>
        )}
        <Button
          className="col-span-2 h-11 text-destructive"
          variant="outline"
          disabled={isDir}
          onClick={() => onDelete(entry)}
        >
          <Trash2 className="size-4" /> {isDir ? $t('components.dashboard.sections.files.file-detail.FileDetailCard.16') : $t('components.dashboard.sections.files.file-detail.FileDetailCard.17')}
        </Button>
      </div>

      <PreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        humanName={humanName}
        entry={entry}
        path={path}
      />
    </div>
  );
}

/** Empty state of the detail pane when nothing is selected (the right pane must not be blank). */
export function DetailPlaceholder({
  mode,
  loading,
  empty,
}: {
  mode: 'empty-dir' | 'pick' | 'loading';
  loading: boolean;
  empty: boolean;
}) {
  if (loading) {
    return (
      <div className="flex h-full items-center justify-center rounded-xl border bg-card p-3 text-xs text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" />{$t('components.dashboard.sections.files.file-detail.DetailPlaceholder.1')}
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 rounded-xl border bg-card p-4 text-center">
      <FolderOpen className="size-8 text-muted-foreground" aria-hidden="true" />
      <p className="text-sm font-medium">{empty ? $t('components.dashboard.sections.files.file-detail.DetailPlaceholder.2') : $t('components.dashboard.sections.files.file-detail.DetailPlaceholder.3')}</p>
      <p className="text-xs text-muted-foreground">
        {mode === 'empty-dir'
          ? $t('components.dashboard.sections.files.file-detail.DetailPlaceholder.4')
          : $t('components.dashboard.sections.files.file-detail.DetailPlaceholder.5')}
      </p>
    </div>
  );
}
