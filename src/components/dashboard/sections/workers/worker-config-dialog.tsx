'use client';

import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { $t } from '@/lib/i18n';

export function WorkerConfigDialog({
  open,
  value,
  onChange,
  onOpenChange,
  onApply,
  isPending,
  error,
}: {
  open: boolean;
  value: string;
  onChange: (_next: string) => void;
  onOpenChange: (_open: boolean) => void;
  onApply: () => void;
  isPending: boolean;
  error: string | null;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-w-[95vw]">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.workers.worker-config-dialog.WorkerConfigDialog.1')}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-4">
          <Label>{$t('components.dashboard.sections.workers.worker-config-dialog.WorkerConfigDialog.2')}</Label>
          <Textarea
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder='{"name": "worker-x", "runtime": "qwenpaw", "model": "gpt-4"}'
            rows={12}
            className="font-mono text-xs"
          />
          {error && <p className="text-xs text-red-500">{error}</p>}
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              onOpenChange(false);
              onChange('');
            }}
          >
            {$t('components.dashboard.sections.workers.worker-config-dialog.WorkerConfigDialog.3')}
          </Button>
          <Button
            onClick={onApply}
            disabled={isPending || !value.trim()}
          >
            {isPending ? $t('components.dashboard.sections.workers.worker-config-dialog.WorkerConfigDialog.4') : $t('components.dashboard.sections.workers.worker-config-dialog.WorkerConfigDialog.5')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
