'use client';

import { CheckCircle2, Loader2, RotateCcw, X, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import { fmtBytes, type UploadItem, type UploadProgress } from '@/lib/files-model';
import { $t } from '@/lib/i18n';

export function UploadQueuePanel({
  items,
  progress,
  onRetry,
  onCancel,
  onDismiss,
}: {
  items: UploadItem[];
  progress: UploadProgress;
  onRetry: (_id: string) => void;
  onCancel: (_id: string) => void;
  onDismiss: () => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="rounded-xl border bg-card p-3" data-testid="upload-queue">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium">
          {$t('components.dashboard.sections.files.upload-panel.UploadQueuePanel.1', progress.finished, progress.total)}
          {progress.failed > 0 && (
            <span className="ml-2 text-destructive">{$t('components.dashboard.sections.files.upload-panel.UploadQueuePanel.2', progress.failed)}</span>
          )}
        </p>
        <Button variant="ghost" size="sm" className="min-h-11 sm:min-h-8" onClick={onDismiss} aria-label={$t('components.dashboard.sections.files.upload-panel.UploadQueuePanel.3')}>
          <X className="size-3.5" />{$t('components.dashboard.sections.files.upload-panel.UploadQueuePanel.4')}
        </Button>
      </div>
      <Progress value={progress.percent} className="mt-2 h-1.5" aria-label={$t('components.dashboard.sections.files.upload-panel.UploadQueuePanel.5')} />
      <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">
        {items.map((item) => (
          <li key={item.id} className="flex min-h-11 items-center gap-2 text-xs">
            <span className="shrink-0">
              {item.status === 'success' ? (
                <CheckCircle2 className="size-4 text-status-done" aria-label={$t('components.dashboard.sections.files.upload-panel.UploadQueuePanel.6')} />
              ) : item.status === 'failed' ? (
                <XCircle className="size-4 text-destructive" aria-label={$t('components.dashboard.sections.files.upload-panel.UploadQueuePanel.7')} />
              ) : item.status === 'uploading' ? (
                <Loader2 className="size-4 animate-spin" aria-label={$t('components.dashboard.sections.files.upload-panel.UploadQueuePanel.8')} />
              ) : (
                <span className="block size-4 rounded-full border" aria-label={$t('components.dashboard.sections.files.upload-panel.UploadQueuePanel.9')} />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate" title={item.path}>
                {item.name}
              </span>
              <span className="block truncate text-xs text-muted-foreground">
                {fmtBytes(item.size)}
                {item.status === 'failed' && item.error ? ` · ${item.error}` : ''}
              </span>
            </span>
            {item.status === 'failed' ? (
              <Button variant="ghost" size="sm" className="min-h-11 sm:min-h-8" onClick={() => onRetry(item.id)}>
                <RotateCcw className="size-3.5" />{$t('components.dashboard.sections.files.upload-panel.UploadQueuePanel.10')}
              </Button>
            ) : item.status !== 'success' ? (
              <Button
                variant="ghost"
                size="sm"
                className={cn('min-h-11 text-muted-foreground sm:min-h-8')}
                onClick={() => onCancel(item.id)}
                aria-label={$t('components.dashboard.sections.files.upload-panel.UploadQueuePanel.11', item.name)}
              >
                {$t('components.dashboard.sections.files.upload-panel.UploadQueuePanel.12')}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
