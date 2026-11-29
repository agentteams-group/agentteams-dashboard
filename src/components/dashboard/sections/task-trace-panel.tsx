'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { CopyButton } from '@/components/dashboard/copy-button';
import { apiUrl } from '@/lib/api-base';
import { traceDuration, traceReasoning, type TaskTraceOverview, type TaskTraceStep, type TaskTraceTimeline } from '@/lib/task-tracing';
import type { TraceObservation } from '@/lib/tracing-types';

const count = (value: number) => value.toLocaleString('zh-CN');
const clock = (value?: string) => value ? new Date(value).toLocaleTimeString('zh-CN', { hour12: false }) : '—';
const colors = ['bg-teal-500', 'bg-violet-500', 'bg-amber-500', 'bg-rose-500', 'bg-emerald-500'];

export async function readTaskTraceView<T>(task: string, team: string, params: Record<string, string>, signal: AbortSignal): Promise<T> {
  const query = new URLSearchParams({ team, ...params });
  const response = await fetch(apiUrl(`/api/agentteams/traces/tasks/${encodeURIComponent(task)}/view?${query}`), { signal });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? '读取任务 Tracing 失败');
  return data as T;
}

export function SpanDetail({ observation }: { observation: TraceObservation }) {
  const reasoning = traceReasoning(observation.output);
  return <div className="space-y-4 px-4 pb-6 text-xs">
    {observation.statusMessage && <p className="break-words rounded bg-amber-500/10 p-3">{observation.statusMessage}</p>}
    {observation.type === 'GENERATION' && <div><h4 className="mb-1 font-medium">模型推理</h4><pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-3">{reasoning || (observation.output == null ? '未采集' : '本次调用未返回推理正文')}</pre></div>}
    {(['input', 'output'] as const).map(key => <div key={key}><h4 className="mb-1 font-medium">{key === 'input' ? '输入' : '输出'}</h4><pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-3">{observation[key] == null ? '未采集' : JSON.stringify(observation[key], null, 2)}</pre></div>)}
    <details><summary className="cursor-pointer">元数据与用量</summary><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words">{JSON.stringify({ metadata: observation.metadata, usage: observation.usageDetails ?? observation.usage }, null, 2)}</pre></details>
  </div>;
}

export function Pager({ page, total, onChange, name }: { page: number; total: number; onChange: (_next: number) => void; name: string }) {
  return <div aria-label={name} className="flex items-center justify-between gap-3 text-xs">
    <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>上一页</Button>
    <span>{name} {page} / {Math.max(1, total)}</span>
    <Button variant="outline" size="sm" disabled={page >= total} onClick={() => onChange(page + 1)}>下一页</Button>
  </div>;
}

export function TaskTracePanel({ overview }: { overview: TaskTraceOverview }) {
  const { task_id: task, team_id: team, total, agents, metrics_available: measured } = overview;
  const [agent, setAgent] = useState('');
  const [page, setPage] = useState(1);
  const [tracePage, setTracePage] = useState(1);
  const [infrastructure, setInfrastructure] = useState(false);
  const [step, setStep] = useState<TaskTraceStep | null>(null);
  const enabled = agents.some(a => a.agent === agent);
  const timeline = useQuery({
    queryKey: ['task-trace-timeline', team, task, overview.as_of, agent, page, tracePage, infrastructure],
    queryFn: ({ signal }) => readTaskTraceView<TaskTraceTimeline>(task, team, {
      view: 'timeline', as_of: overview.as_of, agent, page: String(page), trace_page: String(tracePage), infrastructure: String(infrastructure),
    }, signal),
    enabled,
    retry: false,
  });
  const detail = useQuery({
    queryKey: ['task-trace-step', team, task, overview.as_of, step?.traceId, step?.id],
    queryFn: ({ signal }) => readTaskTraceView<TraceObservation>(task, team, {
      view: 'span', as_of: overview.as_of, trace_id: step!.traceId, span_id: step!.id,
    }, signal),
    enabled: enabled && !!step,
    retry: false,
  });
  const select = (name: string) => { setAgent(name); setPage(1); setTracePage(1); setStep(null); };

  return <div className="space-y-6" aria-label="任务 Trace 分析">
    <section className="rounded-2xl border bg-card p-5" aria-label="任务执行概要">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><span>{team}</span><span>/</span><span className="break-all font-mono">{task}</span><CopyButton text={task} label="复制任务 ID" /></div>
      <dl className="my-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">{[
        ['已上报 Token', measured && total.tokens > 0 ? count(total.tokens) : '—'],
        ['参与 Agent', count(agents.length)],
        ['模型记录', measured ? count(total.model_calls) : '—'],
        ['工具执行', measured ? count(total.tool_calls) : '—'],
        ['异常步骤', measured ? count(total.error_spans) : '—'],
      ].map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd></div>)}</dl>
      {total.first_trace_at && <p className="mb-3 text-xs text-muted-foreground">Trace 开始时间：{clock(total.first_trace_at)} 至 {clock(total.last_trace_at)}</p>}
      <p className="text-xs text-muted-foreground">{!measured ? '统计暂不可用，仍可打开 Agent 时间线。'
        : '仅汇总已采集的数据；未上报的 token 不计入。'}{overview.scope_partial ? ' 部分记录通过任务房间关联。' : ''}</p>
      <h3 className="mt-5 text-sm font-medium">按 Agent 查看</h3>
      <div className="mt-2 space-y-2">{agents.map((a, i) => <button type="button" key={a.agent} onClick={() => select(a.agent)} aria-label={`查看 ${a.agent} 的 Trace`}
        aria-pressed={a.agent === agent} className="flex w-full items-center gap-3 rounded-lg border border-border/60 px-3 py-2 text-left text-xs aria-pressed:bg-muted">
        <span className={`h-2 w-2 shrink-0 rounded-full ${colors[i % colors.length]}`} />
        <span className="min-w-0 flex-1"><span className="block truncate" title={a.agent}>{a.agent}</span>
          <span className="mt-0.5 block text-muted-foreground">{measured ? `${count(a.model_calls)} 次模型记录 · ${count(a.tool_calls)} 次工具 · ${count(a.failed_tools)} 次工具失败` : '统计暂不可用'}{a.first_trace_at ? ` · ${clock(a.first_trace_at)} 至 ${clock(a.last_trace_at)}` : ''}</span>
        </span>
        <span className="tabular-nums text-muted-foreground">{count(a.traces)} 条 Trace</span>
        {measured && a.tokens > 0 && <span className="tabular-nums">{count(a.tokens)} Token · {(a.tokens * 100 / total.tokens).toFixed(1)}%</span>}
      </button>)}{!agents.length && <p className="text-xs text-muted-foreground">尚未采集到此任务的 Trace。</p>}</div>
    </section>

    <section aria-label="Agent Trace 时间线" className="rounded-2xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-sm font-semibold">{enabled ? `${agent} · 时间线` : 'Agent 时间线'}</h3>
        {enabled && <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={infrastructure} onChange={event => { setInfrastructure(event.target.checked); setPage(1); setStep(null); }} />显示底层 HTTP 记录</label>}
      </div>
      {!enabled && <p className="mt-4 text-sm text-muted-foreground">点上面的 Agent 再加载它的时间线。</p>}
      {enabled && timeline.isFetching && <p role="status" className="my-4 text-sm text-muted-foreground">正在读取当前页…</p>}
      {enabled && timeline.error && <div role="alert" className="my-4 flex items-center gap-3 text-sm"><span>{timeline.error.message}</span><Button size="sm" variant="outline" onClick={() => void timeline.refetch()}>重试</Button></div>}
      {enabled && timeline.data && <div className="mt-4 space-y-4">
        {timeline.data.trace_pages > 1 && <Pager page={tracePage} total={timeline.data.trace_pages} name="Trace 批次" onChange={next => { setTracePage(next); setPage(1); setStep(null); }} />}
        {timeline.data.steps.length ? <ul className="divide-y rounded-lg border">{timeline.data.steps.map(entry => <li key={`${entry.traceId}/${entry.id}`}><button type="button"
          onClick={() => setStep(entry)} aria-label={`查看步骤 ${entry.name || entry.type}`} className="grid w-full grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 text-left text-xs hover:bg-muted">
          <time className="text-muted-foreground">{clock(entry.startTime)}</time>
          <span><span className="block break-all font-medium">{entry.name || entry.type}</span><span className="text-muted-foreground">{entry.type} · {entry.traceId.slice(0, 8)}{entry.tokens !== undefined ? ` · ${count(entry.tokens)} Token` : ''}</span></span>
          <span className={entry.level === 'ERROR' ? 'text-destructive' : 'text-muted-foreground'}>{entry.level === 'ERROR' ? '失败' : entry.endTime ? traceDuration(Math.max(0, Date.parse(entry.endTime) - Date.parse(entry.startTime))) : '未结束'}</span>
        </button></li>)}</ul> : <p className="text-sm text-muted-foreground">当前页暂无执行记录。</p>}
        <Pager page={page} total={timeline.data.total_pages} name="步骤" onChange={next => { setPage(next); setStep(null); }} />
      </div>}
    </section>
    <Sheet open={enabled && step !== null} onOpenChange={open => { if (!open) setStep(null); }}>
      <SheetContent className="overflow-y-auto sm:max-w-[580px]">
        <SheetHeader><SheetTitle className="break-all">{step?.name || '执行步骤'}</SheetTitle><SheetDescription>单独读取这一步的输入、输出和元数据</SheetDescription></SheetHeader>
        {detail.isFetching && <p role="status" className="px-4 text-sm text-muted-foreground">正在读取步骤详情…</p>}
        {detail.error && <div role="alert" className="flex items-center gap-3 px-4 text-sm"><span>{detail.error.message}</span><Button size="sm" variant="outline" onClick={() => void detail.refetch()}>重试</Button></div>}
        {detail.data && <SpanDetail observation={detail.data} />}
      </SheetContent>
    </Sheet>
  </div>;
}
