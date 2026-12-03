'use client';

import { Crown, Eye, Pencil, Trash2, CheckCircle2, XCircle } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { StatusDot } from '@/components/dashboard/status-dot';
import { PhaseBadge } from '@/components/dashboard/phase-badge';
import { TruncatedId } from '@/components/dashboard/truncated-id';
import { RUNTIME_LABELS } from '@/lib/phase-colors';
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from '@/components/ui/table';
import type { ManagerResponse } from '@/lib/agentteams-api';
import { isLegacyCopaw } from '@/lib/runtime-options';
import { $t } from '@/lib/i18n';

export function ManagerTable({
  managers,
  onView,
  onEdit,
  onUpgradeToQwenPaw,
  onDelete,
}: {
  managers: ManagerResponse[];
  onView: (_manager: ManagerResponse) => void;
  onEdit: (_manager: ManagerResponse) => void;
  onUpgradeToQwenPaw?: (_manager: ManagerResponse) => void;
  onDelete: (_name: string) => void;
}) {
  return (
    <Card className="glass-card overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{$t('components.dashboard.sections.managers.manager-table.ManagerTable.1')}</TableHead>
            <TableHead>{$t('components.dashboard.sections.managers.manager-table.ManagerTable.2')}</TableHead>
            <TableHead>{$t('components.dashboard.sections.managers.manager-table.ManagerTable.3')}</TableHead>
            <TableHead>{$t('components.dashboard.sections.managers.manager-table.ManagerTable.4')}</TableHead>
            <TableHead>{$t('components.dashboard.sections.managers.manager-table.ManagerTable.5')}</TableHead>
            <TableHead>Matrix ID</TableHead>
            <TableHead className="text-right">{$t('components.dashboard.sections.managers.manager-table.ManagerTable.6')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {managers.map((manager) => (
            // Clicking a whole row opens the Manager detail drawer (right Sheet); the actions column stops bubbling itself.
            <TableRow
              key={manager.name}
              className="cursor-pointer"
              data-testid={`manager-row-${manager.name}`}
              onClick={() => onView(manager)}
            >
              <TableCell>
                <div className="flex items-center gap-2">
                  <StatusDot phase={manager.phase} />
                  <Crown className="w-4 h-4 text-violet-500 shrink-0" aria-hidden="true" />
                  <button
                    type="button"
                    className="font-medium truncate max-w-[180px] text-left hover:underline"
                    onClick={(event) => {
                      event.stopPropagation();
                      onView(manager);
                    }}
                  >
                    {manager.name}
                  </button>
                </div>
              </TableCell>
              <TableCell>
                <PhaseBadge kind="manager" phase={manager.phase} />
              </TableCell>
              <TableCell>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="font-mono text-xs truncate max-w-[150px] block cursor-help">
                      {manager.model || '-'}
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>{$t('components.dashboard.sections.managers.manager-table.ManagerTable.8', manager.model || $t('components.dashboard.sections.managers.manager-table.ManagerTable.7'))}</TooltipContent>
                </Tooltip>
              </TableCell>
              <TableCell>
                <Badge variant="outline" className="text-xs">
                  {RUNTIME_LABELS[manager.runtime] || manager.runtime || '-'}
                </Badge>
              </TableCell>
              <TableCell>
                {manager.welcomeSent ? (
                  <div className="flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-green-500" aria-hidden="true" />
                    <span className="text-xs text-green-600 dark:text-green-400">{$t('components.dashboard.sections.managers.manager-table.ManagerTable.9')}</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-1">
                    <XCircle className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
                    <span className="text-xs text-muted-foreground">{$t('components.dashboard.sections.managers.manager-table.ManagerTable.10')}</span>
                  </div>
                )}
              </TableCell>
              <TableCell>
                {manager.matrixUserID ? (
                  <TruncatedId value={manager.matrixUserID} label={$t('components.dashboard.sections.managers.manager-table.ManagerTable.11')} />
                ) : (
                  <span className="text-xs text-muted-foreground">-</span>
                )}
              </TableCell>
              <TableCell>
                <div
                  className="flex items-center justify-end gap-1"
                  onClick={(event) => event.stopPropagation()}
                >
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0"
                    onClick={() => onView(manager)}
                    title={$t('components.dashboard.sections.managers.manager-table.ManagerTable.12')}
                    aria-label={$t('components.dashboard.sections.managers.manager-table.ManagerTable.13', manager.name)}
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  </Button>
                  {isLegacyCopaw(manager.runtime) && onUpgradeToQwenPaw && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => onUpgradeToQwenPaw(manager)}
                      title={$t('components.dashboard.sections.managers.manager-table.ManagerTable.14')}
                      aria-label={$t('components.dashboard.sections.managers.manager-table.ManagerTable.15', manager.name)}
                    >
                      {$t('components.dashboard.sections.managers.manager-table.ManagerTable.16')}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0"
                    onClick={() => onEdit(manager)}
                    title={$t('components.dashboard.sections.managers.manager-table.ManagerTable.17')}
                    aria-label={$t('components.dashboard.sections.managers.manager-table.ManagerTable.18', manager.name)}
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0 text-destructive hover:text-destructive"
                    onClick={() => onDelete(manager.name)}
                    title={$t('components.dashboard.sections.managers.manager-table.ManagerTable.19')}
                    aria-label={$t('components.dashboard.sections.managers.manager-table.ManagerTable.20', manager.name)}
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}
