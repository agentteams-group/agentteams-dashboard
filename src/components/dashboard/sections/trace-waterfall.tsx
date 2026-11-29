'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { CopyButton } from '@/components/dashboard/copy-button';
import { apiUrl } from '@/lib/api-base';
import { traceReasoning } from '@/lib/task-tracing';
import { traceRows, type TraceObservation, type TraceSummary } from '@/lib/tracing-types';
function SpanDetail({ observation }: { observation: TraceObservation }) {
  const reasoning = traceReasoning(observation.output);
  return <div className="space-y-3 px-2 pb-3 text-xs">
    {observation.statusMessage && <p className="break-words rounded bg-amber-500/10 p-3">{observation.statusMessage}</p>}
    {reasoning && <div><h4 className="mb-1 font-medium">模型推理</h4><pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-3">{reasoning}</pre></div>}
    <div className="grid gap-3 md:grid-cols-2">{(['input', 'output'] as const).map(key => <div key={key}><h4 className="mb-1 font-medium">{key === 'input' ? '输入' : '输出'}</h4><pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-3">{observation[key] == null ? '未采集' : JSON.stringify(observation[key], null, 2)}</pre></div>)}</div>
    <details><summary className="cursor-pointer">元数据与用量</summary><pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words">{JSON.stringify({ metadata: observation.metadata, usage: observation.usageDetails ?? observation.usage }, null, 2)}</pre></details>
  </div>;
}

function Pager({ page, total, onChange }: { page: number; total: number; onChange: (_next: number) => void }) {
  return <nav aria-label="步骤" className="flex items-center justify-between gap-3 text-xs">
    <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>上一页</Button>
    <span>步骤 {page} / {Math.max(1, total)}</span>
    <Button variant="outline" size="sm" disabled={page >= total} onClick={() => onChange(page + 1)}>下一页</Button>
  </nav>;
}

interface TracePage { trace: TraceSummary; page: { page: number; total_pages: number; steps: Pick<TraceObservation, 'id' | 'name' | 'type' | 'startTime' | 'endTime' | 'parentObservationId' | 'level' | 'model'>[] }; as_of: string }

async function fetchTrace<T>(trace: string, params: Record<string, string>, signal: AbortSignal): Promise<T> {
  const response = await fetch(apiUrl(`/api/agentteams/traces/${encodeURIComponent(trace)}?${new URLSearchParams(params)}`), { signal });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? '读取 Trace 失败');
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
  return <section className="min-w-0 space-y-3 rounded-lg border bg-card p-4" aria-label="Trace 执行瀑布">
    <div className="flex flex-wrap items-center gap-2"><h2 className="text-sm font-semibold">{header?.userId || '执行瀑布'}</h2><span className="break-all font-mono text-xs">{trace}</span><CopyButton text={trace} label="复制 Trace ID" /></div>
    {header?.sessionId && <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => onSession(header.sessionId!)}>查看整个会话</Button><Button size="sm" variant="ghost" disabled={exporting} onClick={() => onExport(header.sessionId!)}>{exporting ? '正在导出…' : '导出会话 JSON'}</Button></div>}
    {exportError && <p role="alert">{exportError}</p>}
    {header?.upstreamTraceId && /^[a-f0-9]{32}$/i.test(header.upstreamTraceId) && <Button size="sm" variant="outline" onClick={() => onTrace(header.upstreamTraceId!)}>查看上游 Worker Trace</Button>}
    {steps.isFetching && <p role="status" className="text-sm text-muted-foreground">正在读取步骤页…</p>}
    {steps.error && <p role="alert" className="text-sm text-destructive">{steps.error.message}</p>}
    {steps.data && <><p className="text-xs text-muted-foreground">按当前页展示步骤与相对耗时，跨页步骤独立查看。</p>
      <ul className="divide-y">{rows.map(({ observation, depth, duration, left, width }) => <li key={observation.id}>
        <button type="button" aria-pressed={span === observation.id} onClick={() => setSpan(observation.id)} className="grid w-full grid-cols-[minmax(0,1fr)_minmax(60px,1fr)_5rem] items-center gap-2 py-2 text-left text-xs hover:bg-muted">
          <span className="break-words" style={{ paddingLeft: Math.min(6, depth) * 10 }}>{observation.name || observation.type}<small className="block text-muted-foreground">{observation.type}{observation.model ? ` · ${observation.model}` : ''}{observation.level === 'ERROR' ? ' · 失败' : ''}</small></span>
          <span className="relative h-3 rounded bg-muted"><span className={`absolute h-3 min-w-1 rounded ${observation.level === 'ERROR' ? 'bg-destructive' : 'bg-sky-500'}`} style={{left: `${left}%`, width: `${width}%`}} /></span>
          <span className="text-right">{observation.endTime ? `${duration} ms` : '—'}</span>
        </button></li>)}</ul>
      {!rows.length && <p className="text-sm text-muted-foreground">当前页没有步骤。</p>}
      <Pager page={page} total={steps.data.page.total_pages} onChange={next => { setSnapshot(steps.data!.as_of); setPage(next); setSpan(''); }} />
    </>}
    {detail.isFetching && <p role="status" className="text-sm text-muted-foreground">正在读取步骤详情…</p>}
    {detail.error && <p role="alert" className="text-sm text-destructive">{detail.error.message}</p>}
    {detail.data && <div className="border-t pt-3"><h3 className="px-4 pb-2 text-sm font-medium">{detail.data.name || '步骤详情'}</h3><SpanDetail observation={detail.data} /></div>}
  </section>;
}
