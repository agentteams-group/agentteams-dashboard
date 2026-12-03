'use client';

import { CheckSquare, Eye, MessageSquare, Square } from 'lucide-react';
import { AccountAvatar } from '@/components/dashboard/account-avatar';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ResourceListMenu } from '@/components/dashboard/resource-list-menu';
import { StatusDot } from '@/components/dashboard/status-dot';
import { WorkerSessionName } from './worker-session-name';
import { PhaseBadge, RuntimeBadge } from '@/components/dashboard/phase-badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { WorkerResponse } from '@/lib/agentteams-api';
import { isLegacyCopaw } from '@/lib/runtime-options';
import { $t } from '@/lib/i18n';

export function WorkerTable({
  workers,
  selectedWorkers,
  onToggleSelect,
  onView,
  onEdit,
  onOpenChat,
  onWake,
  onSleep,
  onEnsureReady,
  onUpgradeToQwenPaw,
  onDelete,
  isActionPending,
  deletingWorkerNames,
  compact = false,
}: {
  workers: WorkerResponse[];
  selectedWorkers: Set<string>;
  onToggleSelect: (_name: string) => void;
  onView: (_worker: WorkerResponse) => void;
  onEdit: (_worker: WorkerResponse) => void;
  onOpenChat?: (_worker: WorkerResponse) => void;
  onWake: (_name: string) => void;
  onSleep: (_name: string) => void;
  onEnsureReady: (_name: string) => void;
  onUpgradeToQwenPaw?: (_worker: WorkerResponse) => void;
  onDelete: (_name: string) => void;
  isActionPending: boolean;
  deletingWorkerNames: Set<string>;
  /** Compact mode omits the team column. */
  compact?: boolean;
}) {
  return (
    <Card className="glass-card overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-10"></TableHead>
            <TableHead>{$t('components.dashboard.sections.workers.worker-table.WorkerTable.1')}</TableHead>
            <TableHead>{$t('components.dashboard.sections.workers.worker-table.WorkerTable.2')}</TableHead>
            <TableHead>{$t('components.dashboard.sections.workers.worker-table.WorkerTable.3')}</TableHead>
            {!compact && <TableHead>{$t('components.dashboard.sections.workers.worker-table.WorkerTable.4')}</TableHead>}
            <TableHead className="text-right">{$t('components.dashboard.sections.workers.worker-table.WorkerTable.5')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {workers.map((worker) => {
            const isDeleting = deletingWorkerNames.has(worker.name);
            return (
              <TableRow
                key={worker.name}
                className={selectedWorkers.has(worker.name) ? 'bg-accent' : ''}
              >
              <TableCell>
                <button
                  onClick={() => onToggleSelect(worker.name)}
                  title={selectedWorkers.has(worker.name) ? $t('components.dashboard.sections.workers.worker-table.WorkerTable.6') : $t('components.dashboard.sections.workers.worker-table.WorkerTable.7')}
                  aria-label={selectedWorkers.has(worker.name) ? $t('components.dashboard.sections.workers.worker-table.WorkerTable.8') : $t('components.dashboard.sections.workers.worker-table.WorkerTable.9')}
                  aria-pressed={selectedWorkers.has(worker.name)}
                  disabled={isDeleting}
                >
                  {selectedWorkers.has(worker.name) ? (
                    <CheckSquare className="w-4 h-4 text-emerald-500" aria-hidden="true" />
                  ) : (
                    <Square
                      className="w-4 h-4 text-muted-foreground/50 hover:text-muted-foreground"
                      aria-hidden="true"
                    />
                  )}
                </button>
              </TableCell>
              <TableCell>
                <div className="flex items-center gap-2">
                  <StatusDot phase={worker.phase} />
                  <AccountAvatar kind="agent" name={worker.name} className="size-6" />
                  <WorkerSessionName worker={worker} className="max-w-[180px]" />
                </div>
              </TableCell>
              <TableCell>
                <PhaseBadge kind="worker" phase={worker.phase} />
                {isDeleting && <span role="status" className="ml-2 text-xs text-amber-600">{$t('components.dashboard.sections.workers.worker-table.WorkerTable.10')}</span>}
              </TableCell>
              <TableCell>
                <RuntimeBadge runtime={worker.runtime} withTooltip />
              </TableCell>
              {!compact && (
                <TableCell>
                  <span className="text-xs truncate max-w-[100px] block">{worker.team || '-'}</span>
                </TableCell>
              )}
              <TableCell>
                <div className="flex items-center justify-end gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0"
                    onClick={() => onView(worker)}
                    title={$t('components.dashboard.sections.workers.worker-table.WorkerTable.11')}
                    aria-label={$t('components.dashboard.sections.workers.worker-table.WorkerTable.12', worker.name)}
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  </Button>

                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0"
                    onClick={() => onOpenChat?.(worker)}
                    title={$t('components.dashboard.sections.workers.worker-table.WorkerTable.13')}
                    aria-label={$t('components.dashboard.sections.workers.worker-table.WorkerTable.14', worker.name)}
                    disabled={isDeleting || !worker.roomID || !onOpenChat}
                  >
                    <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                  </Button>
                  <ResourceListMenu label={$t('components.dashboard.sections.workers.worker-table.WorkerTable.15', worker.name)} disabled={isDeleting} items={[
                    { label: $t('components.dashboard.sections.workers.worker-table.WorkerTable.16'), onSelect: () => onEdit(worker) },
                    ...(worker.state === 'Sleeping' ? [{ label: $t('components.dashboard.sections.workers.worker-table.WorkerTable.17'), onSelect: () => onWake(worker.name), disabled: isActionPending }] : []),
                    ...(worker.state === 'Running' ? [{ label: $t('components.dashboard.sections.workers.worker-table.WorkerTable.18'), onSelect: () => onSleep(worker.name), disabled: isActionPending }] : []),
                    ...(['Pending', 'Stopped'].includes(worker.phase) ? [{ label: $t('components.dashboard.sections.workers.worker-table.WorkerTable.21'), onSelect: () => onEnsureReady(worker.name), disabled: isActionPending }] : []),
                    ...(isLegacyCopaw(worker.runtime) && onUpgradeToQwenPaw ? [{ label: $t('components.dashboard.sections.workers.worker-table.WorkerTable.19'), onSelect: () => onUpgradeToQwenPaw(worker), disabled: isActionPending }] : []),
                    { label: $t('components.dashboard.sections.workers.worker-table.WorkerTable.20'), onSelect: () => onDelete(worker.name), disabled: isActionPending, destructive: true },
                  ]} />
                </div>
              </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Card>
  );
}
