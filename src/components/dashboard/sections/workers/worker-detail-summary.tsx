'use client';

import { countToolCalls24h } from '@/lib/tool-call-counter';
import { formatAgoZh, formatDurationZh } from '@/lib/worker-activity';
import { useNowTick } from '@/hooks/use-now-tick';
import type { WorkerResponse } from '@/lib/agentteams-api';
import { $t } from '@/lib/i18n';

const DETAIL_FIELDS: Array<[string, (_w: WorkerResponse) => string]> = [
  [$t('components.dashboard.sections.workers.worker-detail-summary.DETAIL_FIELDS.1'), (w) => w.image || '-'],
  [$t('components.dashboard.sections.workers.worker-detail-summary.DETAIL_FIELDS.2'), (w) => w.team || '-'],
  [$t('components.dashboard.sections.workers.worker-detail-summary.DETAIL_FIELDS.3'), (w) => w.agents || '-'],
  [$t('components.dashboard.sections.workers.worker-detail-summary.DETAIL_FIELDS.4'), (w) => w.matrixUserID || '-'],
  [$t('components.dashboard.sections.workers.worker-detail-summary.DETAIL_FIELDS.5'), (w) => w.roomID || '-'],
  [$t('components.dashboard.sections.workers.worker-detail-summary.DETAIL_FIELDS.6'), (w) => (w.containerManaged ? $t('components.dashboard.sections.workers.worker-detail-summary.DETAIL_FIELDS.7') : $t('components.dashboard.sections.workers.worker-detail-summary.DETAIL_FIELDS.8'))],
  [$t('components.dashboard.sections.workers.worker-detail-summary.DETAIL_FIELDS.9'), (w) => w.containerState || '-'],
  [$t('components.dashboard.sections.workers.worker-detail-summary.DETAIL_FIELDS.10'), (w) => w.message || '-'],
  [$t('components.dashboard.sections.workers.worker-detail-summary.DETAIL_FIELDS.11'), (w) => w.lastTaskSummary || '-'],
];

/** Supplementary fields in the right-side details; name, status, runtime, model and role are shown by the header. */
export function WorkerDetailSummary({ worker }: { worker: WorkerResponse }) {
  const now = useNowTick(30_000);
  const activityFields: Array<[string, string]> = [
    [$t('components.dashboard.sections.workers.worker-detail-summary.WorkerDetailSummary.1'), worker.stateStartedAt ? formatDurationZh(worker.stateStartedAt, now) || '-' : '-'],
    [$t('components.dashboard.sections.workers.worker-detail-summary.WorkerDetailSummary.2'), worker.lastActivityAt ? formatAgoZh(worker.lastActivityAt, now) || '-' : '-'],
    [$t('components.dashboard.sections.workers.worker-detail-summary.WorkerDetailSummary.3'), $t('components.dashboard.sections.workers.worker-detail-summary.WorkerDetailSummary.4', countToolCalls24h(worker.name, now))],
  ];
  return (
    <div className="min-w-0 space-y-3 py-2 text-sm">
      {[...DETAIL_FIELDS.map(([label, read]) => [label, read(worker)]), ...activityFields].filter(([, value]) => value && value !== '-').map(([label, value]) => (
        <div
          key={label}
          className="flex min-w-0 items-baseline justify-between gap-3 py-1 border-b border-border/50"
        >
          {/* Labels do not wrap or get squashed: in narrow columns (420px drawer / section dialog) per-character wrapping makes values look like they "did not follow". */}
          <span className="shrink-0 whitespace-nowrap text-muted-foreground">{label}</span>
          <span className="min-w-0 max-w-[75%] break-all text-right font-mono text-xs">
            {value}
          </span>
        </div>
      ))}
    </div>
  );
}
