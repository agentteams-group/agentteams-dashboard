'use client';

// Worker details right-side drawer — thin chrome wrapper: Dialog shell (slides in from the right at 560px /
// full width on narrow screens) + WorkerDetailPanel (the only implementation; the inline details of the "teams and agents" page
// reuse the same panel, F7 single data source).
// Entry: clicking a Worker list row.

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { WorkerResponse } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';
import { WorkerDetailPanel } from './worker-detail-panel';
import { $t } from '@/lib/i18n';

type WorkerDrawerProps = {
  worker: WorkerResponse | null;
  onOpenChange: (_open: boolean) => void;
  modelOptions: ModelSelectionOption[];
  sessionIssue?: string | null;
  userLevel: number;
  onChanged?: () => void;
  onDeleted?: () => void;
};

/** The whole subtree is not mounted when closed: useQuery in the drawer panels does not run idly on the list page. */
export function WorkerDrawer({ worker, onOpenChange, ...rest }: WorkerDrawerProps) {
  if (!worker) return null;
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent
        className="left-auto right-0 top-0 h-full max-h-full w-full max-w-none translate-x-0 translate-y-0 gap-0 rounded-none border-l p-0 sm:w-[min(92vw,560px)] sm:max-w-[560px] data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right"
        showCloseButton={false}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>{$t('components.dashboard.sections.workers.worker-drawer.WorkerDrawer.1')}</DialogTitle>
          <DialogDescription>{$t('components.dashboard.sections.workers.worker-drawer.WorkerDrawer.2')}</DialogDescription>
        </DialogHeader>
        <WorkerDetailPanel
          key={worker.name}
          worker={worker}
          onClose={() => onOpenChange(false)}
          {...rest}
        />
      </DialogContent>
    </Dialog>
  );
}
