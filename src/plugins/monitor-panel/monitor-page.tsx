'use client';

import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { SectionHeader } from '@/components/dashboard/section-header';
import { OverflowText } from '@/components/dashboard/overflow-text';
import { ListPagination } from '@/components/dashboard/list-pagination';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatMemory, runtimeSourceMessage, type RuntimeTarget } from '@/lib/runtime-monitoring';
import { formatAgoZh } from '@/lib/worker-activity';
import { useNowTick } from '@/hooks/use-now-tick';
import type { PluginDashboardServices } from '@/lib/plugins/types';
import { useObservabilityTarget } from '@/hooks/use-observability-target';
import type { MonitoringTarget } from '@/lib/observability-links';
import { $t, getLocale } from '@/lib/i18n';

const kinds = { worker: 'Worker', manager: 'Manager', get component() { return $t('plugins.monitor-panel.monitor-page.kinds.1'); } };
const states: Record<string, string> = { get running() { return $t('plugins.monitor-panel.monitor-page.states.1'); }, get exited() { return $t('plugins.monitor-panel.monitor-page.states.2'); }, get stopped() { return $t('plugins.monitor-panel.monitor-page.states.3'); }, get created() { return $t('plugins.monitor-panel.monitor-page.states.4'); }, get restarting() { return $t('plugins.monitor-panel.monitor-page.states.5'); }, get paused() { return $t('plugins.monitor-panel.monitor-page.states.6'); }, get dead() { return $t('plugins.monitor-panel.monitor-page.states.7'); } };
const activities: Record<string, string> = { get idle() { return $t('plugins.monitor-panel.monitor-page.activities.1'); }, get running() { return $t('plugins.monitor-panel.monitor-page.activities.2'); }, get busy() { return $t('plugins.monitor-panel.monitor-page.activities.3'); }, get waiting() { return $t('plugins.monitor-panel.monitor-page.activities.4'); } };
const dateTime = (value?: string | null) => value ? new Date(value).toLocaleString(getLocale(), { hour12: false }) : '—';

export function MonitorPage({ dashboard }: { dashboard: PluginDashboardServices }) {
  const target = useObservabilityTarget();
  const initial = target?.section === 'monitoring' ? target : null;
  return <MonitorView key={JSON.stringify(initial)} dashboard={dashboard} initial={initial} />;
}

function MonitorView({ dashboard, initial }: { dashboard: PluginDashboardServices; initial: MonitoringTarget | null }) {
  const now = useNowTick(30_000);
  const [search, setSearch] = useState(initial?.name ?? '');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<RuntimeTarget | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const linkedLog = !dismissed && initial?.view === 'logs' && initial.kind && initial.name ? { kind: initial.kind, name: initial.name } : null;
  const logTarget = selected ?? linkedLog;
  const snapshot = useQuery({
    queryKey: ['runtime-monitoring', page, search],
    queryFn: () => dashboard.getMonitoring({ page, limit: 12, search }),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const data = snapshot.data;
  return <div className="space-y-4">
    <SectionHeader title={$t('plugins.monitor-panel.monitor-page.MonitorView.1')} onRefresh={() => void snapshot.refetch()} isRefreshing={snapshot.isFetching}
      meta={<Input aria-label={$t('plugins.monitor-panel.monitor-page.MonitorView.2')} placeholder={$t('plugins.monitor-panel.monitor-page.MonitorView.3')} value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} className="h-9 w-72 max-w-full" />}
      actions={<span className="text-xs text-muted-foreground">{$t('plugins.monitor-panel.monitor-page.MonitorView.4', data ? dateTime(data.sampledAt) : '—')}</span>} />
    {snapshot.isError && <div role="alert" className="rounded-lg border border-destructive/30 p-4 text-sm text-destructive">{$t('plugins.monitor-panel.monitor-page.MonitorView.5')}<span className="mt-1 block text-xs">{snapshot.error.message}</span></div>}
    {snapshot.isPending ? <div role="status" aria-label={$t('plugins.monitor-panel.monitor-page.MonitorView.6')} className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map(item => <Skeleton key={item} className="h-72 rounded-xl" />)}</div> : data && <>
      {!data.items.length ? <div className="rounded-xl border py-16 text-center text-sm text-muted-foreground">{search ? $t('plugins.monitor-panel.monitor-page.MonitorView.7') : $t('plugins.monitor-panel.monitor-page.MonitorView.8')}</div> :
        <div aria-label={$t('plugins.monitor-panel.monitor-page.MonitorView.9')} aria-busy={snapshot.isFetching} className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.items.map(target => <RuntimeCard key={`${target.kind}/${target.name}`} target={target} now={now} highlighted={target.kind === initial?.kind && target.name === initial?.name} onLogs={() => setSelected(target)} />)}
        </div>}
      <ListPagination page={data.page} totalPages={data.totalPages} totalItems={data.total} label={$t('plugins.monitor-panel.monitor-page.MonitorView.10')} onChange={setPage} />
    </>}
    <RuntimeLogSheet key={logTarget ? `${logTarget.kind}/${logTarget.name}` : 'closed'} target={logTarget} initial={linkedLog ? initial : null} dashboard={dashboard} onClose={() => { setSelected(null); setDismissed(true); }} />
  </div>;
}

function RuntimeCard({ target, now, onLogs, highlighted }: { target: RuntimeTarget; now: number; onLogs: () => void; highlighted?: boolean }) {
  const m = target.metrics;
  const message = runtimeSourceMessage(target);
  const state = m?.state;
  const stateLabel = state ? states[state] || state : ({ unsupported: $t('plugins.monitor-panel.monitor-page.RuntimeCard.1'), missing: $t('plugins.monitor-panel.monitor-page.RuntimeCard.2'), error: $t('plugins.monitor-panel.monitor-page.RuntimeCard.3'), available: $t('plugins.monitor-panel.monitor-page.RuntimeCard.4') }[target.availability]);
  const title = target.kind === 'component' ? target.name === 'controller' ? 'Controller' : 'Dashboard' : target.name;
  return <Card data-linked-resource={highlighted || undefined} className={`min-w-0 gap-0 rounded-xl p-4 shadow-none ${highlighted ? 'border-primary ring-1 ring-primary/20' : ''}`}>
    <div className="flex min-w-0 items-center gap-3">
      <div className="min-w-0 flex-1"><h2 className="min-w-0 text-sm font-semibold"><OverflowText text={title} /></h2><p className="mt-1 truncate text-xs text-muted-foreground">{kinds[target.kind]}{target.runtime ? ` · ${target.runtime}` : ''}</p></div>
      <Badge variant="outline" className="shrink-0 gap-1.5 text-xs"><span aria-hidden="true" className={`size-1.5 rounded-full ${state === 'running' ? 'bg-emerald-500' : 'bg-muted-foreground'}`} />{stateLabel}</Badge>
    </div>
    <div className="mt-3 flex h-5 min-w-0 gap-2 text-xs"><span className="shrink-0 text-muted-foreground">{target.kind === 'component' ? $t('plugins.monitor-panel.monitor-page.RuntimeCard.5') : $t('plugins.monitor-panel.monitor-page.RuntimeCard.6')}</span><OverflowText text={target.kind === 'component' ? target.name === 'controller' ? $t('plugins.monitor-panel.monitor-page.RuntimeCard.7') : $t('plugins.monitor-panel.monitor-page.RuntimeCard.8') : target.model || '—'} /></div>
    <div className="my-4 grid grid-cols-2 gap-4 border-y py-4">
      <div><p className="text-xs text-muted-foreground">CPU</p><p className="mt-1 text-xl font-semibold tabular-nums">{m?.cpuPercent == null ? '—' : `${m.cpuPercent.toFixed(2)}%`}</p><p className="mt-1 text-xs text-muted-foreground">{$t('plugins.monitor-panel.monitor-page.RuntimeCard.9')}</p></div>
      <div><p className="text-xs text-muted-foreground">{$t('plugins.monitor-panel.monitor-page.RuntimeCard.10')}</p><p className="mt-1 whitespace-nowrap text-xl font-semibold tabular-nums">{formatMemory(m?.memoryUsageBytes)}</p><p className="mt-1 text-xs text-muted-foreground">{m ? m.memoryLimitBytes == null ? $t('plugins.monitor-panel.monitor-page.RuntimeCard.11') : $t('plugins.monitor-panel.monitor-page.RuntimeCard.12', formatMemory(m.memoryLimitBytes)) : $t('plugins.monitor-panel.monitor-page.RuntimeCard.13')}</p></div>
    </div>
    <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
      <span className="text-muted-foreground">{$t('plugins.monitor-panel.monitor-page.RuntimeCard.14')}<span className="ml-1 text-foreground">{$t('plugins.monitor-panel.monitor-page.RuntimeCard.15', m?.restartCount ?? '—', m?.oomKilled ? ' · OOM' : '')}</span></span>
      <span className="truncate text-right text-muted-foreground" title={dateTime(m?.startedAt)}>{$t('plugins.monitor-panel.monitor-page.RuntimeCard.16')}<span className="ml-1 text-foreground">{m?.startedAt ? formatAgoZh(m.startedAt, now) : '—'}</span></span>
    </div>
    <div className="mt-2 h-5 min-w-0 text-xs text-muted-foreground">
      <OverflowText text={message || (target.kind === 'worker' ? $t('plugins.monitor-panel.monitor-page.RuntimeCard.18', target.lastActiveAt ? formatAgoZh(target.lastActiveAt, now) : '—', target.agentStatus ? ` · ${activities[target.agentStatus] || target.agentStatus}` : '', target.runningTaskCount == null ? '' : $t('plugins.monitor-panel.monitor-page.RuntimeCard.17', target.runningTaskCount)) : $t('plugins.monitor-panel.monitor-page.RuntimeCard.19', dateTime(m?.sampledAt)))} />
    </div>
    <div className="mt-3 flex justify-end"><Button variant="outline" size="sm" className="h-8 px-3" disabled={target.availability === 'unsupported' || target.availability === 'missing'} onClick={onLogs} aria-label={$t('plugins.monitor-panel.monitor-page.RuntimeCard.20', target.name)}>{$t('plugins.monitor-panel.monitor-page.RuntimeCard.21')}</Button></div>
  </Card>;
}

function RuntimeLogSheet({ target, initial, dashboard, onClose }: { target: Pick<RuntimeTarget, 'kind' | 'name'> | null; initial: MonitoringTarget | null; dashboard: PluginDashboardServices; onClose: () => void }) {
  const [range, setRange] = useState(initial?.since ? 'linked' : 'all');
  const tail = initial?.tail ?? 300;
  const [keyword, setKeyword] = useState('');
  const logs = useQuery({
    queryKey: ['runtime-logs', target?.kind, target?.name, range, initial?.since, tail],
    queryFn: () => dashboard.getMonitoringLogs(target!.kind, target!.name, { tail, ...(range === 'all' ? {} : { since: range === 'linked' ? initial!.since : new Date(Date.now() - Number(range) * 60_000).toISOString() }) }),
    enabled: !!target,
    retry: false,
    staleTime: 0,
  });
  const lines = logs.data?.text.split('\n').filter(line => line && line.toLowerCase().includes(keyword.toLowerCase())) ?? [];
  return <Sheet open={!!target} onOpenChange={open => { if (!open) onClose(); }}>
    <SheetContent className="flex w-full flex-col gap-4 overflow-hidden p-4 sm:max-w-3xl sm:p-6">
      <SheetHeader className="min-w-0 p-0 pr-6"><SheetTitle className="break-all">{target?.name}{$t('plugins.monitor-panel.monitor-page.RuntimeLogSheet.1')}</SheetTitle><SheetDescription>{$t('plugins.monitor-panel.monitor-page.RuntimeLogSheet.3', tail, range === 'linked' ? $t('plugins.monitor-panel.monitor-page.RuntimeLogSheet.2', dateTime(initial?.since)) : '')}</SheetDescription></SheetHeader>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={range} onValueChange={setRange}><SelectTrigger aria-label={$t('plugins.monitor-panel.monitor-page.RuntimeLogSheet.4')} className="w-40"><SelectValue /></SelectTrigger><SelectContent>{initial?.since ? <SelectItem value="linked">{$t('plugins.monitor-panel.monitor-page.RuntimeLogSheet.5')}</SelectItem> : null}<SelectItem value="all">{$t('plugins.monitor-panel.monitor-page.RuntimeLogSheet.6')}</SelectItem><SelectItem value="15">{$t('plugins.monitor-panel.monitor-page.RuntimeLogSheet.7')}</SelectItem><SelectItem value="60">{$t('plugins.monitor-panel.monitor-page.RuntimeLogSheet.8')}</SelectItem></SelectContent></Select>
        <Input aria-label={$t('plugins.monitor-panel.monitor-page.RuntimeLogSheet.9')} placeholder={$t('plugins.monitor-panel.monitor-page.RuntimeLogSheet.10')} value={keyword} onChange={event => setKeyword(event.target.value)} className="min-w-0 flex-1 basis-40" />
        <Button variant="outline" size="sm" className="h-9" disabled={logs.isFetching} onClick={() => void logs.refetch()}>{$t('plugins.monitor-panel.monitor-page.RuntimeLogSheet.11')}</Button>
      </div>
      {logs.isError ? <p role="alert" className="text-sm text-destructive">{$t('plugins.monitor-panel.monitor-page.RuntimeLogSheet.12', logs.error.message)}</p> : logs.isPending ? <Skeleton aria-label={$t('plugins.monitor-panel.monitor-page.RuntimeLogSheet.13')} className="h-64" /> : <>
        <p className="text-xs text-muted-foreground">{$t('plugins.monitor-panel.monitor-page.RuntimeLogSheet.15', lines.length, dateTime(logs.data.sampledAt), logs.data.truncated ? $t('plugins.monitor-panel.monitor-page.RuntimeLogSheet.14') : '')}</p>
        <pre aria-label={$t('plugins.monitor-panel.monitor-page.RuntimeLogSheet.16')} className="min-h-0 min-w-0 flex-1 overflow-auto rounded-lg border bg-muted/30 p-3 font-mono text-xs leading-6 whitespace-pre-wrap break-words">{lines.length ? lines.join('\n') : keyword ? $t('plugins.monitor-panel.monitor-page.RuntimeLogSheet.17') : $t('plugins.monitor-panel.monitor-page.RuntimeLogSheet.18')}</pre>
      </>}
    </SheetContent>
  </Sheet>;
}
