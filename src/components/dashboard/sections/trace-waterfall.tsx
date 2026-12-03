'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CircleAlert, Cpu, Minus, Wrench } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CopyButton } from '@/components/dashboard/copy-button';
import { apiUrl } from '@/lib/api-base';
import { traceReasoning } from '@/lib/task-tracing';
import { traceRows, type TraceObservation, type TraceSummary } from '@/lib/tracing-types';
import { $t } from '@/lib/i18n';
function SpanDetail({ observation }: { observation: TraceObservation }) {
  const reasoning = traceReasoning(observation.output);
  return <div className="space-y-3 px-2 pb-3 text-xs">
    {observation.statusMessage && <p className="break-words rounded bg-amber-500/10 p-3">{observation.statusMessage}</p>}
    {reasoning && <div><h4 className="mb-1 font-medium">{$t('components.dashboard.sections.trace-waterfall.SpanDetail.1')}</h4><pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-3">{reasoning}</pre></div>}
    <div className="grid gap-3 md:grid-cols-2">{(['input', 'output'] as const).map(key => <div key={key}><h4 className="mb-1 font-medium">{key === 'input' ? $t('components.dashboard.sections.trace-waterfall.SpanDetail.2') : $t('components.dashboard.sections.trace-waterfall.SpanDetail.3')}</h4><pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-3">{observation[key] == null ? $t('components.dashboard.sections.trace-waterfall.SpanDetail.4') : JSON.stringify(observation[key], null, 2)}</pre></div>)}</div>
    <details><summary className="cursor-pointer">{$t('components.dashboard.sections.trace-waterfall.SpanDetail.5')}</summary><pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words">{JSON.stringify({ metadata: observation.metadata, usage: observation.usageDetails ?? observation.usage }, null, 2)}</pre></details>
  </div>;
}

function Pager({ page, total, onChange }: { page: number; total: number; onChange: (_next: number) => void }) {
  return <nav aria-label={$t('components.dashboard.sections.trace-waterfall.Pager.1')} className="flex items-center justify-between gap-3 text-xs">
    <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>{$t('components.dashboard.sections.trace-waterfall.Pager.2')}</Button>
    <span>{$t('components.dashboard.sections.trace-waterfall.Pager.3', page, Math.max(1, total))}</span>
    <Button variant="outline" size="sm" disabled={page >= total} onClick={() => onChange(page + 1)}>{$t('components.dashboard.sections.trace-waterfall.Pager.4')}</Button>
  </nav>;
}

const stepStyles = {
  model: { get label() { return $t('components.dashboard.sections.trace-waterfall.stepStyles.1'); }, Icon: Cpu, tone: 'text-sky-800 dark:text-sky-300', bar: 'bg-sky-700 dark:bg-sky-500' },
  tool: { get label() { return $t('components.dashboard.sections.trace-waterfall.stepStyles.2'); }, Icon: Wrench, tone: 'text-teal-800 dark:text-teal-300', bar: 'bg-teal-700 dark:bg-teal-500' },
  other: { get label() { return $t('components.dashboard.sections.trace-waterfall.stepStyles.3'); }, Icon: Minus, tone: 'text-muted-foreground', bar: 'bg-neutral-400 dark:bg-neutral-500' },
};

interface TracePage { trace: TraceSummary; page: { page: number; total_pages: number; steps: Pick<TraceObservation, 'id' | 'name' | 'type' | 'startTime' | 'endTime' | 'parentObservationId' | 'level' | 'model'>[] }; as_of: string }

async function fetchTrace<T>(trace: string, params: Record<string, string>, signal: AbortSignal): Promise<T> {
  const response = await fetch(apiUrl(`/api/agentteams/traces/${encodeURIComponent(trace)}?${new URLSearchParams(params)}`), { signal });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? $t('components.dashboard.sections.trace-waterfall.fetchTrace.1'));
  return data as T;
}

export function TraceWaterfall({ trace, initialSpan, onTrace, onSession, onExport, exporting, exportError }: {
  trace: string; initialSpan: string; onTrace: (_id: string) => void; onSession: (_id: string) => void;
  onExport: (_id: string) => void; exporting: boolean; exportError: string;
}) {
  const [page, setPage] = useState(1);
  const [snapshot, setSnapshot] = useState('');
  const [span, setSpan] = useState(initialSpan);
  const steps = useQuery({
    queryKey: ['trace-waterfall', trace, page, snapshot],
    queryFn: ({ signal }) => fetchTrace<TracePage>(trace, { view: 'timeline', page: String(page), infrastructure: 'true', ...(snapshot ? { as_of: snapshot } : {}) }, signal),
    retry: false,
  });
  const detail = useQuery({
    queryKey: ['trace-span', trace, span],
    queryFn: ({ signal }) => fetchTrace<TraceObservation>(trace, { view: 'span', span_id: span }, signal),
    enabled: !!span, retry: false,
  });
  const header = steps.data?.trace;
  const rows = traceRows((steps.data?.page.steps ?? []).map(o => ({
    ...o, parentObservationId: o.parentObservationId ?? null, endTime: o.endTime ?? null, level: o.level ?? 'DEFAULT',
  })));
  return <section className="min-w-0 space-y-3 rounded-lg border bg-card p-4" aria-label={$t('components.dashboard.sections.trace-waterfall.TraceWaterfall.1')}>
    <div className="flex flex-wrap items-center gap-2"><h2 className="text-sm font-semibold">{header?.userId || $t('components.dashboard.sections.trace-waterfall.TraceWaterfall.2')}</h2><span className="break-all font-mono text-xs">{trace}</span><CopyButton text={trace} label={$t('components.dashboard.sections.trace-waterfall.TraceWaterfall.3')} /></div>
    {header?.sessionId && <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => onSession(header.sessionId!)}>{$t('components.dashboard.sections.trace-waterfall.TraceWaterfall.4')}</Button><Button size="sm" variant="ghost" disabled={exporting} onClick={() => onExport(header.sessionId!)}>{exporting ? $t('components.dashboard.sections.trace-waterfall.TraceWaterfall.5') : $t('components.dashboard.sections.trace-waterfall.TraceWaterfall.6')}</Button></div>}
    {exportError && <p role="alert">{exportError}</p>}
    {header?.upstreamTraceId && /^[a-f0-9]{32}$/i.test(header.upstreamTraceId) && <Button size="sm" variant="outline" onClick={() => onTrace(header.upstreamTraceId!)}>{$t('components.dashboard.sections.trace-waterfall.TraceWaterfall.7')}</Button>}
    {steps.isFetching && <p role="status" className="text-sm text-muted-foreground">{$t('components.dashboard.sections.trace-waterfall.TraceWaterfall.8')}</p>}
    {steps.error && <p role="alert" className="text-sm text-destructive">{steps.error.message}</p>}
    {steps.data && <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <ul aria-label={$t('components.dashboard.sections.trace-waterfall.TraceWaterfall.9')} className="flex flex-wrap gap-2 text-xs">
          {Object.values(stepStyles).map(({ label, bar }) => <li key={label} className="inline-flex items-center gap-1.5 px-1.5 py-1 text-muted-foreground"><span className={`h-1.5 w-3 rounded-sm ${bar}`} aria-hidden="true" />{label}</li>)}
          <li className="inline-flex items-center gap-1.5 px-1.5 py-1 text-destructive"><CircleAlert className="size-3" aria-hidden="true" />{$t('components.dashboard.sections.trace-waterfall.TraceWaterfall.10')}</li>
        </ul>
        <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.trace-waterfall.TraceWaterfall.11')}</p>
      </div>
      {rows.length > 0 && <div className="overflow-x-auto rounded-lg border">
        <div className="grid min-w-[30rem] grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_6rem] gap-3 border-b bg-muted/45 px-3 py-2 text-xs text-muted-foreground"><span>{$t('components.dashboard.sections.trace-waterfall.TraceWaterfall.12')}</span><span>{$t('components.dashboard.sections.trace-waterfall.TraceWaterfall.13')}</span><span className="text-right">{$t('components.dashboard.sections.trace-waterfall.TraceWaterfall.14')}</span></div>
        <ul className="min-w-[30rem] divide-y">{rows.map(({ observation, depth, duration, left, width }) => {
          const kind = observation.type === 'GENERATION' ? 'model' : observation.type === 'TOOL' ? 'tool' : 'other';
          const { Icon, tone, bar, label } = stepStyles[kind];
          const failed = observation.level === 'ERROR';
          return <li key={observation.id}>
            <button type="button" data-step-kind={kind} aria-pressed={span === observation.id} onClick={() => setSpan(observation.id)} className={`grid w-full grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_6rem] items-center gap-3 px-3 py-2 text-left text-xs hover:bg-muted/70 aria-pressed:bg-muted ${failed ? 'bg-destructive/5' : ''}`}>
              <span className="flex min-w-0 items-center gap-2" style={{ paddingLeft: Math.min(6, depth) * 9 }}>
                <span className={`inline-flex size-5 shrink-0 items-center justify-center ${tone}`} title={label}><Icon className="size-3.5" aria-hidden="true" /></span>
                <span className="min-w-0"><span className="block truncate font-medium" title={observation.name || observation.type}>{observation.name || observation.type}</span>
                  <small className="block truncate text-xs text-muted-foreground">{observation.type}{observation.model ? ` · ${observation.model}` : ''}</small></span>
              </span>
              <span className="relative h-4 overflow-hidden rounded bg-muted/65" style={{ backgroundImage: 'linear-gradient(to right, var(--border) 1px, transparent 1px)', backgroundSize: '25% 100%' }}><span className={`absolute top-0.5 h-3 min-w-1 rounded-sm ${failed ? 'bg-destructive' : bar}`} style={{ left: `${left}%`, width: `${width}%` }} /></span>
              <span className="flex justify-end gap-1 whitespace-nowrap text-right tabular-nums">{failed && <span title={$t('components.dashboard.sections.trace-waterfall.TraceWaterfall.15')} className="text-destructive"><CircleAlert className="size-3.5" aria-hidden="true" /><span className="sr-only">{$t('components.dashboard.sections.trace-waterfall.TraceWaterfall.16')}</span></span>}{!observation.endTime ? $t('components.dashboard.sections.trace-waterfall.TraceWaterfall.17') : duration >= 1000 ? `${(duration / 1000).toFixed(2)} s` : `${duration} ms`}</span>
            </button>
          </li>;
        })}</ul>
      </div>}
      {!rows.length && <p className="text-sm text-muted-foreground">{$t('components.dashboard.sections.trace-waterfall.TraceWaterfall.18')}</p>}
      <Pager page={page} total={steps.data.page.total_pages} onChange={next => { setSnapshot(steps.data!.as_of); setPage(next); setSpan(''); }} />
    </>}
    {detail.isFetching && <p role="status" className="text-sm text-muted-foreground">{$t('components.dashboard.sections.trace-waterfall.TraceWaterfall.19')}</p>}
    {detail.error && <p role="alert" className="text-sm text-destructive">{detail.error.message}</p>}
    {detail.data && <div className="border-t pt-3"><h3 className="px-4 pb-2 text-sm font-medium">{detail.data.name || $t('components.dashboard.sections.trace-waterfall.TraceWaterfall.20')}</h3><SpanDetail observation={detail.data} /></div>}
  </section>;
}
