'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { MoonStar, SunMedium, Trash2, XSquare } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { $t } from '@/lib/i18n';

export type BulkAction = 'sleep' | 'wake' | 'delete';

const ACTION_LABEL: Record<BulkAction, string> = {
  get sleep() { return $t('components.dashboard.sections.workers.worker-bulk-bar.ACTION_LABEL.1'); },
  get wake() { return $t('components.dashboard.sections.workers.worker-bulk-bar.ACTION_LABEL.2'); },
  get delete() { return $t('components.dashboard.sections.workers.worker-bulk-bar.ACTION_LABEL.3'); },
};

export function WorkerBulkBar({
  count,
  onTrigger,
  onClear,
}: {
  count: number;
  onTrigger: (_action: BulkAction) => void;
  onClear: () => void;
}) {
  return (
    <AnimatePresence>
      {count > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 20 }}
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 glass-card px-4 py-3 rounded-xl border border-border shadow-lg flex items-center gap-3"
        >
          <span className="text-sm font-medium">{$t('components.dashboard.sections.workers.worker-bulk-bar.WorkerBulkBar.1', count)}</span>
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => onTrigger('wake')}>
            <SunMedium className="w-3 h-3 mr-1" aria-hidden="true" />
            {$t('components.dashboard.sections.workers.worker-bulk-bar.WorkerBulkBar.2')}
          </Button>
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => onTrigger('sleep')}>
            <MoonStar className="w-3 h-3 mr-1" aria-hidden="true" />
            {$t('components.dashboard.sections.workers.worker-bulk-bar.WorkerBulkBar.3')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 text-xs text-destructive hover:text-destructive"
            onClick={() => onTrigger('delete')}
          >
            <Trash2 className="w-3 h-3 mr-1" aria-hidden="true" />
            {$t('components.dashboard.sections.workers.worker-bulk-bar.WorkerBulkBar.4')}
          </Button>
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={onClear}>
            <XSquare className="w-3 h-3 mr-1" aria-hidden="true" />
            {$t('components.dashboard.sections.workers.worker-bulk-bar.WorkerBulkBar.5')}
          </Button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function WorkerBulkConfirm({
  action,
  count,
  onClose,
  onConfirm,
}: {
  action: BulkAction | null;
  count: number;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={!!action} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{$t('components.dashboard.sections.workers.worker-bulk-bar.WorkerBulkConfirm.1')}</AlertDialogTitle>
          <AlertDialogDescription>
            {$t('components.dashboard.sections.workers.worker-bulk-bar.WorkerBulkConfirm.2', action ? ACTION_LABEL[action] : '', count)}
            {action === 'delete' && $t('components.dashboard.sections.workers.worker-bulk-bar.WorkerBulkConfirm.3')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{$t('components.dashboard.sections.workers.worker-bulk-bar.WorkerBulkConfirm.4')}</AlertDialogCancel>
          <AlertDialogAction
            onClick={onConfirm}
            className={action === 'delete' ? 'bg-destructive text-destructive-foreground' : ''}
          >
            {$t('components.dashboard.sections.workers.worker-bulk-bar.WorkerBulkConfirm.5')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
