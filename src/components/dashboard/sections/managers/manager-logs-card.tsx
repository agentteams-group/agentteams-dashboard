'use client';

// Collapsible card for Manager container logs (dashboard version of plugin ManagerLogsCard):
// collapsed by default, dials only on click (no polling), manual refresh; loading / empty / failed / no endpoint / no permission
// are each readable; failure doesn't blank the screen.

import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, RefreshCw, Terminal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { agentteamsApi } from '@/lib/agentteams-api';
import {
  classifyManagerLogError,
  formatManagerLogLines,
  type ManagerLogErrorKind,
} from '@/lib/manager-logs';
import { shortErrorMessage } from '@/lib/api-error';
import { $t } from '@/lib/i18n';

export type ManagerLogState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ok'; lines: string[] }
  | { kind: 'missing' }
  | { kind: 'forbidden' }
  | { kind: 'error'; message: string };

/** Fetch container logs (never rejects; failure is a state). */
export async function loadManagerLogs(managerName: string): Promise<ManagerLogState> {
  try {
    const lines = formatManagerLogLines(await agentteamsApi.getManagerLogs(managerName));
    return { kind: 'ok', lines };
  } catch (err) {
    const kind: ManagerLogErrorKind = classifyManagerLogError(err);
    if (kind === 'missing') return { kind: 'missing' };
    if (kind === 'forbidden') return { kind: 'forbidden' };
    return { kind: 'error', message: shortErrorMessage(err) };
  }
}

export function ManagerLogsCard({
  managerName,
  enabled = true,
}: {
  managerName: string;
  /** The log endpoint needs admin permission ('manage'); false = the whole card is hidden. */
  enabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [tick, setTick] = useState(0);
  const [state, setState] = useState<ManagerLogState>({ kind: 'idle' });

  useEffect(() => {
    if (!open || !enabled) return;
    let alive = true;
    setState({ kind: 'loading' });
    void loadManagerLogs(managerName).then((next) => {
      if (alive) setState(next);
    });
    return () => {
      alive = false;
    };
  }, [open, enabled, managerName, tick]);

  const reload = useCallback(() => {
    setOpen(true);
    setTick((value) => value + 1);
  }, []);

  if (!enabled) return null;

  const subtitle =
    state.kind === 'loading'
      ? $t('components.dashboard.sections.managers.manager-logs-card.ManagerLogsCard.1')
      : state.kind === 'missing'
        ? $t('components.dashboard.sections.managers.manager-logs-card.ManagerLogsCard.2')
        : state.kind === 'forbidden'
          ? $t('components.dashboard.sections.managers.manager-logs-card.ManagerLogsCard.3')
          : state.kind === 'error'
            ? $t('components.dashboard.sections.managers.manager-logs-card.ManagerLogsCard.4')
            : state.kind === 'ok'
              ? $t('components.dashboard.sections.managers.manager-logs-card.ManagerLogsCard.5', state.lines.length)
              : $t('components.dashboard.sections.managers.manager-logs-card.ManagerLogsCard.6');

  return (
    <section className="min-w-0 rounded-lg border" aria-label={$t('components.dashboard.sections.managers.manager-logs-card.ManagerLogsCard.7')}>
      <div className="flex min-w-0 items-center gap-1 pr-1.5">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 p-2.5 text-left hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <Terminal className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-semibold">{$t('components.dashboard.sections.managers.manager-logs-card.ManagerLogsCard.8')}</span>
            <span className="block truncate text-xs text-muted-foreground">{subtitle}</span>
          </span>
          {open ? (
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          )}
        </button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-11 w-11 shrink-0 p-0"
          aria-label={$t('components.dashboard.sections.managers.manager-logs-card.ManagerLogsCard.9')}
          title={$t('components.dashboard.sections.managers.manager-logs-card.ManagerLogsCard.10')}
          onClick={reload}
        >
          <RefreshCw className="size-3.5" aria-hidden="true" />
        </Button>
      </div>

      {open ? (
        <div className="min-w-0 border-t p-2.5">
          {state.kind === 'loading' || state.kind === 'idle' ? (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              {$t('components.dashboard.sections.managers.manager-logs-card.ManagerLogsCard.11')}
            </p>
          ) : state.kind === 'missing' ? (
            <p className="text-xs text-muted-foreground">
              {$t('components.dashboard.sections.managers.manager-logs-card.ManagerLogsCard.12')}
            </p>
          ) : state.kind === 'forbidden' ? (
            <p className="text-xs text-destructive">{$t('components.dashboard.sections.managers.manager-logs-card.ManagerLogsCard.13')}</p>
          ) : state.kind === 'error' ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" className="h-9 text-xs" onClick={reload}>
                {$t('components.dashboard.sections.managers.manager-logs-card.ManagerLogsCard.14')}
              </Button>
              <span className="text-xs text-muted-foreground">{state.message}</span>
            </div>
          ) : state.lines.length === 0 ? (
            <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.managers.manager-logs-card.ManagerLogsCard.15')}</p>
          ) : (
            <pre className="max-h-80 min-w-0 overflow-auto rounded-md border bg-muted/40 p-2 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all">
              {state.lines.join('\n')}
            </pre>
          )}
        </div>
      ) : null}
    </section>
  );
}
