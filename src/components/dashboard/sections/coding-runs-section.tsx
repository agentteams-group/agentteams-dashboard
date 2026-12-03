'use client';

// Coding run records (#146 gap 2): read-only view of one-off coding CLI execution records and raw logs.
//
// Data plane: upstream read-only endpoints (agentteams-controller/internal/server/coding_runs.go) —
//   GET /api/v1/coding-runs                     → list items (v2 additive fields)
//   GET /api/v1/coding-runs/{taskID}/runs/{run} → raw log (text/plain byte passthrough)
//   …?format=json                               → structured envelope {meta, input, output}
//
// v2 contract @ agentscope-ai/AgentTeams#1381 (merged 2026-10-15):
//   · the list adds cli / worker / status / exit_code / started_at / ended_at /
//     log_bytes, from each task's runs.jsonl index; omitted upstream for old runs without records
//     (degrades to v1 task/run/team).
//   · started_at comes only from runs.jsonl (UTC); upstream explicitly does not derive it from filenames (local time),
//     so without a record this page's time column is unknown, using the filename only as a labeled fallback display, not claiming UTC.
//   · detail ?format=json provides meta / input.prompt / output.transcript;
//     prompt_available=false when the prompt isn't mirrored. Old Controllers ignore format and still return
//     text/plain; this page degrades to rendering the raw log.
//
// Not the same data plane as the QwenPaw chat context in the chat area (WorkerChatsPanel): these are records of
// coding execution (coding CLI), not Agent context.

import { useCallback, useState } from 'react';
import { AlertCircle, FileText, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { SectionHeader } from '@/components/dashboard/section-header';
import { SectionEmptyState } from '@/components/dashboard/section-empty-state';
import {
  agentteamsApi,
  type CodingRun,
  type CodingRunDetail,
} from '@/lib/agentteams-api';
import { ApiError } from '@/lib/api-error';
import { useCodingRuns } from '@/hooks/use-coding-runs';
import {
  CODING_RUN_STATUS_META,
  formatBytes,
  formatCodingRunInstant,
  parseCodingRunTime,
} from '@/lib/coding-runs';
import { $t } from '@/lib/i18n';

export function CodingRunsSection() {
  const { data: runs, isLoading, isFetching, error, refetch } = useCodingRuns();
  const [selected, setSelected] = useState<CodingRun | null>(null);
  const [detail, setDetail] = useState<CodingRunDetail | null>(null);
  const [rawLog, setRawLog] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  const openRun = useCallback(async (run: CodingRun) => {
    setSelected(run);
    setDetail(null);
    setRawLog(null);
    setDetailError('');
    setDetailLoading(true);
    try {
      const { detail: d, text } = await agentteamsApi.getCodingRunView(
        run.task_id,
        run.run,
        run.team,
      );
      setDetail(d);
      setRawLog(text);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : $t('components.dashboard.sections.coding-runs-section.CodingRunsSection.1'));
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const notDeployed = error instanceof ApiError && error.status === 404;

  return (
    <div className="space-y-4">
      <SectionHeader
        title={$t('components.dashboard.sections.coding-runs-section.CodingRunsSection.2')}
        onRefresh={() => void refetch()}
        isRefreshing={isFetching}
      />

      {isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          {$t('components.dashboard.sections.coding-runs-section.CodingRunsSection.3')}
        </div>
      ) : notDeployed ? (
        <div className="flex items-center gap-2 rounded-md border border-border/60 p-4 text-sm text-muted-foreground">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {$t('components.dashboard.sections.coding-runs-section.CodingRunsSection.4')}
        </div>
      ) : error ? (
        <div className="flex items-center gap-2 rounded-md border border-red-200 p-4 text-sm text-red-600 dark:border-red-900 dark:text-red-400">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {error instanceof Error ? error.message : $t('components.dashboard.sections.coding-runs-section.CodingRunsSection.5')}
        </div>
      ) : !runs || runs.length === 0 ? (
        <SectionEmptyState icon={FileText} title={$t('components.dashboard.sections.coding-runs-section.CodingRunsSection.6')} />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{$t('components.dashboard.sections.coding-runs-section.CodingRunsSection.7')}</TableHead>
                <TableHead>{$t('components.dashboard.sections.coding-runs-section.CodingRunsSection.8')}</TableHead>
                <TableHead>{$t('components.dashboard.sections.coding-runs-section.CodingRunsSection.9')}</TableHead>
                <TableHead>CLI</TableHead>
                <TableHead>{$t('components.dashboard.sections.coding-runs-section.CodingRunsSection.21')}</TableHead>
                <TableHead>{$t('components.dashboard.sections.coding-runs-section.CodingRunsSection.10')}</TableHead>
                <TableHead>{$t('components.dashboard.sections.coding-runs-section.CodingRunsSection.11')}</TableHead>
                <TableHead>{$t('components.dashboard.sections.coding-runs-section.CodingRunsSection.12')}</TableHead>
                <TableHead>{$t('components.dashboard.sections.coding-runs-section.CodingRunsSection.13')}</TableHead>
                <TableHead className="text-right">{$t('components.dashboard.sections.coding-runs-section.CodingRunsSection.14')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {runs.map((run) => (
                <TableRow key={`${run.task_id}/${run.run}`}>
                  <TableCell
                    className="font-mono text-xs"
                    title={
                      run.started_at
                        ? undefined
                        : $t('components.dashboard.sections.coding-runs-section.CodingRunsSection.15')
                    }
                  >
                    {runTime(run)}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{run.task_id}</TableCell>
                  <TableCell>
                    {run.team ? (
                      <Badge variant="secondary">{run.team}</Badge>
                    ) : (
                      <span className="text-muted-foreground">-</span>
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{run.cli ?? '-'}</TableCell>
                  <TableCell className="font-mono text-xs">{run.worker ?? '-'}</TableCell>
                  <TableCell>{runStatus(run.status)}</TableCell>
                  <TableCell className="font-mono text-xs">
                    {run.exit_code !== undefined ? run.exit_code : '-'}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {run.log_bytes !== undefined ? formatBytes(run.log_bytes) : '-'}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{run.run}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs"
                      onClick={() => void openRun(run)}
                    >
                      <FileText className="mr-1 h-3 w-3" aria-hidden="true" />
                      {$t('components.dashboard.sections.coding-runs-section.CodingRunsSection.16')}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <DialogContent className="w-full max-w-[min(100%-2rem,56rem)] max-h-[85vh] overflow-hidden">
          <DialogHeader>
            <DialogTitle className="font-mono text-sm">{selected?.run}</DialogTitle>
            <DialogDescription className="font-mono text-xs">
              {selected?.task_id}
              {selected?.team ? ` · ${selected.team}` : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[65vh] space-y-4 overflow-auto">
            {detailLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                {$t('components.dashboard.sections.coding-runs-section.CodingRunsSection.17')}
              </div>
            ) : detailError ? (
              <p className="text-sm text-red-600 dark:text-red-400">{detailError}</p>
            ) : (
              <>
                {detail && <RunMetaBlock detail={detail} />}
                {detail?.input.prompt_available && detail.input.prompt && (
                  <section className="space-y-1">
                    <h3 className="text-xs font-medium text-muted-foreground">{$t('components.dashboard.sections.coding-runs-section.CodingRunsSection.18')}</h3>
                    <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-md border bg-muted/20 p-3 font-mono text-xs">
                      {detail.input.prompt}
                    </pre>
                  </section>
                )}
                <section className="space-y-1">
                  <h3 className="text-xs font-medium text-muted-foreground">
                    {detail ? $t('components.dashboard.sections.coding-runs-section.CodingRunsSection.19') : $t('components.dashboard.sections.coding-runs-section.CodingRunsSection.20')}
                  </h3>
                  <pre className="whitespace-pre-wrap break-all rounded-md border bg-muted/20 p-3 font-mono text-xs">
                    {rawLog ?? ''}
                  </pre>
                </section>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function runTime(run: CodingRun): string {
  if (run.started_at) return formatCodingRunInstant(run.started_at);
  return parseCodingRunTime(run.run);
}

function runStatus(status: CodingRun['status']) {
  if (!status) return <span className="text-muted-foreground">-</span>;
  const meta = CODING_RUN_STATUS_META[status];
  return (
    <Badge variant="outline" className={meta.className}>
      {meta.label}
    </Badge>
  );
}

function RunMetaBlock({ detail }: { detail: CodingRunDetail }) {
  const { meta, output } = detail;
  const rows: { label: string; value: string }[] = [];
  if (meta.cli) rows.push({ label: 'CLI', value: meta.cli });
  if (meta.worker) rows.push({ label: 'Worker', value: meta.worker });
  if (meta.runner) rows.push({ label: 'Runner', value: meta.runner });
  if (meta.status) rows.push({ label: $t('components.dashboard.sections.coding-runs-section.RunMetaBlock.1'), value: CODING_RUN_STATUS_META[meta.status].label });
  if (meta.exit_code !== undefined) rows.push({ label: $t('components.dashboard.sections.coding-runs-section.RunMetaBlock.2'), value: String(meta.exit_code) });
  if (meta.timeout_secs !== undefined) rows.push({ label: $t('components.dashboard.sections.coding-runs-section.RunMetaBlock.3'), value: `${meta.timeout_secs}s` });
  if (meta.started_at) rows.push({ label: $t('components.dashboard.sections.coding-runs-section.RunMetaBlock.4'), value: formatCodingRunInstant(meta.started_at) });
  if (meta.ended_at) rows.push({ label: $t('components.dashboard.sections.coding-runs-section.RunMetaBlock.5'), value: formatCodingRunInstant(meta.ended_at) });
  if (meta.log_bytes !== undefined) rows.push({ label: $t('components.dashboard.sections.coding-runs-section.RunMetaBlock.6'), value: formatBytes(meta.log_bytes) });
  if (output.status && !meta.status) {
    rows.push({ label: $t('components.dashboard.sections.coding-runs-section.RunMetaBlock.7'), value: CODING_RUN_STATUS_META[output.status].label });
  }
  if (rows.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        {$t('components.dashboard.sections.coding-runs-section.RunMetaBlock.8')}
      </p>
    );
  }
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
      {rows.map((row) => (
        <div key={row.label} className="flex gap-2">
          <dt className="text-muted-foreground">{row.label}</dt>
          <dd className="font-mono">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}
