'use client';

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { StatusDot } from '@/components/dashboard/status-dot';
import { PhaseBadge, RuntimeBadge } from '@/components/dashboard/phase-badge';
import { RUNTIME_LABELS } from '@/lib/phase-colors';
import { getRuntimeMeta } from '@/lib/runtime-meta';
import { countToolCalls24h } from '@/lib/tool-call-counter';
import { formatAgoZh, formatDurationZh } from '@/lib/worker-activity';
import { useNowTick } from '@/hooks/use-now-tick';
import type { WorkerResponse } from '@/lib/agentteams-api';
import { $t } from '@/lib/i18n';

const DETAIL_FIELDS: Array<[string, (_w: WorkerResponse) => string]> = [
  [$t('components.dashboard.sections.workers.worker-detail-dialog.DETAIL_FIELDS.1'), (w) => w.name],
  [$t('components.dashboard.sections.workers.worker-detail-dialog.DETAIL_FIELDS.2'), (w) => w.state],
  [$t('components.dashboard.sections.workers.worker-detail-dialog.DETAIL_FIELDS.3'), (w) => RUNTIME_LABELS[w.runtime] || w.runtime],
  [$t('components.dashboard.sections.workers.worker-detail-dialog.DETAIL_FIELDS.4'), (w) => getRuntimeMeta(w.runtime)?.description || '-'],
  [$t('components.dashboard.sections.workers.worker-detail-dialog.DETAIL_FIELDS.5'), (w) => w.model || '-'],
  [$t('components.dashboard.sections.workers.worker-detail-dialog.DETAIL_FIELDS.6'), (w) => w.image || '-'],
  [$t('components.dashboard.sections.workers.worker-detail-dialog.DETAIL_FIELDS.7'), (w) => w.team || '-'],
  [$t('components.dashboard.sections.workers.worker-detail-dialog.DETAIL_FIELDS.8'), (w) => w.role || '-'],
  [$t('components.dashboard.sections.workers.worker-detail-dialog.DETAIL_FIELDS.9'), (w) => w.agents || '-'],
  [$t('components.dashboard.sections.workers.worker-detail-dialog.DETAIL_FIELDS.10'), (w) => w.matrixUserID || '-'],
  [$t('components.dashboard.sections.workers.worker-detail-dialog.DETAIL_FIELDS.11'), (w) => w.roomID || '-'],
  [$t('components.dashboard.sections.workers.worker-detail-dialog.DETAIL_FIELDS.12'), (w) => (w.containerManaged ? $t('components.dashboard.sections.workers.worker-detail-dialog.DETAIL_FIELDS.13') : $t('components.dashboard.sections.workers.worker-detail-dialog.DETAIL_FIELDS.14'))],
  [$t('components.dashboard.sections.workers.worker-detail-dialog.DETAIL_FIELDS.15'), (w) => w.containerState || '-'],
  [$t('components.dashboard.sections.workers.worker-detail-dialog.DETAIL_FIELDS.16'), (w) => w.message || '-'],
  [$t('components.dashboard.sections.workers.worker-detail-dialog.DETAIL_FIELDS.17'), (w) => w.lastTaskSummary || '-'],
];

/**
 * Read-only detail dialog. Config items (run config / skills / approval / channels / tools / Coding CLI /
 * LLM tuning…) have moved to the right-side detail drawer WorkerDrawer; this only answers "what is this Worker".
 */
export function WorkerDetailDialog({
  worker,
  onOpenChange,
}: {
  worker: WorkerResponse | null;
  onOpenChange: (_open: boolean) => void;
}) {
  const now = useNowTick(30_000);
  const activityFields = worker ? [
    [$t('components.dashboard.sections.workers.worker-detail-dialog.WorkerDetailDialog.1'), worker.stateStartedAt ? formatDurationZh(worker.stateStartedAt, now) || '-' : '-'],
    [$t('components.dashboard.sections.workers.worker-detail-dialog.WorkerDetailDialog.2'), worker.lastActivityAt ? formatAgoZh(worker.lastActivityAt, now) || '-' : '-'],
    [$t('components.dashboard.sections.workers.worker-detail-dialog.WorkerDetailDialog.3'), $t('components.dashboard.sections.workers.worker-detail-dialog.WorkerDetailDialog.4', countToolCalls24h(worker.name, now))],
  ] : [];
  return (
    <Dialog open={!!worker} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[min(100%-2rem,40rem)] sm:max-w-[min(100%-2rem,40rem)] max-h-[85vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.workers.worker-detail-dialog.WorkerDetailDialog.5')}{worker?.name}</DialogTitle>
        </DialogHeader>
        {worker && (
          <div className="min-w-0 space-y-3 py-2 text-sm">
            <div className="flex items-center gap-2 mb-3">
              <StatusDot phase={worker.phase} />
              <PhaseBadge kind="worker" phase={worker.phase} />
              <RuntimeBadge runtime={worker.runtime} />
            </div>
                  {[...DETAIL_FIELDS.map(([label, read]) => [label, read(worker)]), ...activityFields].map(([label, value]) => (
              <div
                key={label}
                className="flex justify-between py-1 border-b border-border/50"
              >
                <span className="text-muted-foreground">{label}</span>
                <span className="font-mono text-xs max-w-[75%] text-right break-all">
                  {value}
                </span>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
