'use client';

// Millforge injection history — GET /millforge/injections (keeps 50, newest first): time/team/
// build/overall success/per-item counts of SOUL·new creations/core skill status; empty state and retry on failure.

import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { MillforgeInjectEntry } from '@/lib/agentteams-api';
import type { MillforgeCore } from './use-millforge-core';
import { $t, getLocale } from '@/lib/i18n';

function formatTime(value: string): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString(getLocale());
}

function countOk(entries: MillforgeInjectEntry[] | undefined): string {
  const list = entries ?? [];
  return `${list.filter((entry) => entry.status === 'ok').length}/${list.length}`;
}

const CORE_LABELS: Record<string, string> = {
  get ok() { return $t('components.dashboard.sections.teams.millforge.millforge-history.CORE_LABELS.1'); },
  get skipped() { return $t('components.dashboard.sections.teams.millforge.millforge-history.CORE_LABELS.2'); },
  get partial() { return $t('components.dashboard.sections.teams.millforge.millforge-history.CORE_LABELS.3'); },
  get error() { return $t('components.dashboard.sections.teams.millforge.millforge-history.CORE_LABELS.4'); },
};

export function MillforgeHistory({ core }: { core: MillforgeCore }) {
  const { injections, injLoading, injError, loadInjections } = core;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-muted-foreground">{$t('components.dashboard.sections.teams.millforge.millforge-history.MillforgeHistory.1')}</span>
        <Button
          variant="outline"
          size="sm"
          className="h-7 text-xs"
          data-testid="millforge-history-refresh"
          disabled={injLoading}
          onClick={() => void loadInjections()}
        >
          {injLoading ? (
            <Loader2 className="size-3 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="size-3" aria-hidden="true" />
          )}
          {$t('components.dashboard.sections.teams.millforge.millforge-history.MillforgeHistory.2')}
        </Button>
      </div>

      {injError ? (
        <Alert variant="destructive" className="py-2">
          <AlertCircle className="size-4" aria-hidden="true" />
          <AlertDescription className="flex flex-wrap items-center gap-2 text-xs">
            <span className="break-all">{$t('components.dashboard.sections.teams.millforge.millforge-history.MillforgeHistory.3', injError)}</span>
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => void loadInjections()}>
              {$t('components.dashboard.sections.teams.millforge.millforge-history.MillforgeHistory.4')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {!injError ? (
        <div className="max-h-[52vh] overflow-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="h-8 text-xs">{$t('components.dashboard.sections.teams.millforge.millforge-history.MillforgeHistory.5')}</TableHead>
                <TableHead className="h-8 text-xs">{$t('components.dashboard.sections.teams.millforge.millforge-history.MillforgeHistory.6')}</TableHead>
                <TableHead className="h-8 text-xs">build</TableHead>
                <TableHead className="h-8 text-xs">{$t('components.dashboard.sections.teams.millforge.millforge-history.MillforgeHistory.7')}</TableHead>
                <TableHead className="h-8 text-xs">SOUL</TableHead>
                <TableHead className="h-8 text-xs">{$t('components.dashboard.sections.teams.millforge.millforge-history.MillforgeHistory.8')}</TableHead>
                <TableHead className="h-8 text-xs">{$t('components.dashboard.sections.teams.millforge.millforge-history.MillforgeHistory.9')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {injections.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-xs text-muted-foreground">
                    {injLoading ? $t('components.dashboard.sections.teams.millforge.millforge-history.MillforgeHistory.10') : $t('components.dashboard.sections.teams.millforge.millforge-history.MillforgeHistory.11')}
                  </TableCell>
                </TableRow>
              ) : (
                injections.map((record) => (
                  <TableRow key={record.id || `${record.at}:${record.build_id}`}>
                    <TableCell className="py-1 text-xs text-muted-foreground">
                      {formatTime(record.at)}
                    </TableCell>
                    <TableCell className="max-w-32 truncate py-1 text-xs">{record.team || '—'}</TableCell>
                    <TableCell className="py-1 font-mono text-xs">
                      {String(record.build_id || '').slice(0, 10)}…
                    </TableCell>
                    <TableCell className="py-1">
                      {record.partial ? (
                        <Badge variant="outline" className="text-xs text-amber-600 dark:text-amber-400">
                          {$t('components.dashboard.sections.teams.millforge.millforge-history.MillforgeHistory.12')}
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-xs text-emerald-600 dark:text-emerald-400">
                          {$t('components.dashboard.sections.teams.millforge.millforge-history.MillforgeHistory.13')}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="py-1 font-mono text-xs">{countOk(record.souls)}</TableCell>
                    <TableCell className="py-1 font-mono text-xs">
                      {record.created?.length ? countOk(record.created) : '—'}
                    </TableCell>
                    <TableCell className="py-1 text-xs">
                      {CORE_LABELS[record.core_skill?.status] ?? record.core_skill?.status ?? '—'}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      ) : null}
    </div>
  );
}
