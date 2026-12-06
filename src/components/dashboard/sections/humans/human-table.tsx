'use client';

import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ResourceListMenu } from '@/components/dashboard/resource-list-menu';
import { Badge } from '@/components/ui/badge';
import { PhaseBadge } from '@/components/dashboard/phase-badge';
import { OverflowText } from '@/components/dashboard/overflow-text';
import { AccountAvatar } from '@/components/dashboard/account-avatar';
import { PERMISSION_BADGE_CLASSES, PERMISSION_LABELS } from './human-types';
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from '@/components/ui/table';
import type { HumanResponse } from '@/lib/agentteams-api';
import { $t } from '@/lib/i18n';

function permissionLabel(level: number): string {
  return PERMISSION_LABELS[level] || `L${level}`;
}

export function HumanTable({
  humans,
  onView,
  onEdit,
  onDelete,
  onResetPassword,
}: {
  humans: HumanResponse[];
  onView: (_human: HumanResponse) => void;
  onEdit: (_human: HumanResponse) => void;
  onDelete: (_name: string) => void;
  onResetPassword?: (_human: HumanResponse) => void;
}) {
  return (
    <Card className="gap-0 overflow-hidden rounded-lg py-0 shadow-none">
      <Table className="min-w-[640px] table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead className="w-[40%]">{$t('components.dashboard.sections.humans.human-table.HumanTable.1')}</TableHead>
            <TableHead>{$t('components.dashboard.sections.humans.human-table.HumanTable.2')}</TableHead>
            <TableHead>{$t('components.dashboard.sections.humans.human-table.HumanTable.3')}</TableHead>
            <TableHead className="text-right">{$t('components.dashboard.sections.humans.human-table.HumanTable.4')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {humans.map((human) => {
            // When the CR level is missing, display as 2 (team member), consistent with controller/plugin default
            const level = human.permissionLevel ?? 2;
            return (
              <TableRow
                key={human.name}
                className="cursor-pointer"
                onClick={() => onView(human)}
              >
                <TableCell>
                  <div className="flex min-w-0 items-center gap-2">
                    <AccountAvatar kind="human" name={human.name} label={human.displayName || human.name} className="size-6" />
                    <button
                      type="button"
                      className="max-w-[180px] truncate text-left font-medium hover:underline"
                      title={human.displayName || human.name}
                      onClick={(event) => {
                        event.stopPropagation();
                        onView(human);
                      }}
                    >
                      {human.displayName || human.name}
                    </button>
                    {human.displayName && human.displayName !== human.name && (
                      <OverflowText text={human.name} className="text-xs text-muted-foreground" />
                    )}
                  </div>
                </TableCell>
                <TableCell>
                  <PhaseBadge kind="human" phase={human.phase} />
                </TableCell>
                <TableCell>
                  <Badge
                    variant="outline"
                    className={`text-xs ${PERMISSION_BADGE_CLASSES[level] || ''}`}
                  >
                    {permissionLabel(level)}
                  </Badge>
                </TableCell>
                <TableCell onClick={(event) => event.stopPropagation()}>
                  <div className="flex items-center justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onView(human)}
                      title={$t('components.dashboard.sections.humans.human-table.HumanTable.5')}
                      aria-label={$t('components.dashboard.sections.humans.human-table.HumanTable.6', human.name)}
                    >
                      {$t('components.dashboard.sections.humans.human-table.HumanTable.7')}
                    </Button>
                    <ResourceListMenu label={$t('components.dashboard.sections.humans.human-table.HumanTable.8', human.name)} items={[
                      { label: $t('components.dashboard.sections.humans.human-table.HumanTable.9'), onSelect: () => onEdit(human) },
                      ...(onResetPassword && human.passwordResetAvailable
                        ? [{ label: $t('components.dashboard.sections.humans.human-table.HumanTable.10'), onSelect: () => onResetPassword(human) }]
                        : []),
                      { label: $t('components.dashboard.sections.humans.human-table.HumanTable.11'), onSelect: () => onDelete(human.name), destructive: true },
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
