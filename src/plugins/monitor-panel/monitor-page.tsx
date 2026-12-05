'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale } from '@/lib/dashboard-locale';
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

const kinds = { worker: 'Worker', manager: 'Manager', get component() { return tr('基础组件'); } };
const states: Record<string, string> = { get running() { return tr('运行中'); }, get exited() { return tr('已停止'); }, get stopped() { return tr('已停止'); }, get created() { return tr('待启动'); }, get restarting() { return tr('重启中'); }, get paused() { return tr('已暂停'); }, get dead() { return tr('异常'); } };
const activities: Record<string, string> = { get idle() { return tr('空闲'); }, get running() { return tr('执行中'); }, get busy() { return tr('忙碌'); }, get waiting() { return tr('等待中'); } };
const dateTime = (value?: string | null) => value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—';

export function MonitorPage({ dashboard }: { dashboard: PluginDashboardServices }) {
  const target = useObservabilityTarget();
  const initial = target?.section === 'monitoring' ? target : null;
  return <MonitorView key={JSON.stringify(initial)} dashboard={dashboard} initial={initial} />;
}

function MonitorView({ dashboard, initial }: { dashboard: PluginDashboardServices; initial: MonitoringTarget | null }) {
  const { t: translate } = useDashboardLocale();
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
    <SectionHeader title={translate('运行监控')} onRefresh={() => void snapshot.refetch()} isRefreshing={snapshot.isFetching}
      meta={<Input aria-label={translate('搜索运行资源')} placeholder={translate('搜索名称、运行时或状态…')} value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} className="h-9 w-72 max-w-full" />}
      actions={<span className="text-xs text-muted-foreground">{translate('更新于')} {data ? dateTime(data.sampledAt) : '—'}</span>} />
    {snapshot.isError && <div role="alert" className="rounded-lg border border-destructive/30 p-4 text-sm text-destructive">{translate('监控数据加载失败，请确认 Controller 已支持监控接口后刷新重试。')}<span className="mt-1 block text-xs">{snapshot.error.message}</span></div>}
    {snapshot.isPending ? <div role="status" aria-label={translate('加载运行监控')} className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map(item => <Skeleton key={item} className="h-72 rounded-xl" />)}</div> : data && <>
      {!data.items.length ? <div className="rounded-xl border py-16 text-center text-sm text-muted-foreground">{search ? translate('没有匹配的运行资源') : translate('暂无运行资源')}</div> :
        <div aria-label={translate('运行资源卡片')} aria-busy={snapshot.isFetching} className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.items.map(target => <RuntimeCard key={`${target.kind}/${target.name}`} target={target} now={now} highlighted={target.kind === initial?.kind && target.name === initial?.name} onLogs={() => setSelected(target)} />)}
        </div>}
      <ListPagination page={data.page} totalPages={data.totalPages} totalItems={data.total} label={translate('资源')} onChange={setPage} />
    </>}
    <RuntimeLogSheet key={logTarget ? `${logTarget.kind}/${logTarget.name}` : 'closed'} target={logTarget} initial={linkedLog ? initial : null} dashboard={dashboard} onClose={() => { setSelected(null); setDismissed(true); }} />
  </div>;
}

function RuntimeCard({ target, now, onLogs, highlighted }: { target: RuntimeTarget; now: number; onLogs: () => void; highlighted?: boolean }) {
  const { t: translate } = useDashboardLocale();
  const m = target.metrics;
  const message = runtimeSourceMessage(target);
  const state = m?.state;
  const stateLabel = state ? states[state] || state : ({ unsupported: tr('未接入'), missing: tr('无容器'), error: tr('暂不可用'), available: tr('未知') }[target.availability]);
  const title = target.kind === 'component' ? target.name === 'controller' ? 'Controller' : 'Dashboard' : target.name;
  return <Card data-linked-resource={highlighted || undefined} className={`min-w-0 gap-0 rounded-xl p-4 shadow-none ${highlighted ? 'border-primary ring-1 ring-primary/20' : ''}`}>
    <div className="flex min-w-0 items-center gap-3">
      <div className="min-w-0 flex-1"><h2 className="min-w-0 text-sm font-semibold"><OverflowText text={title} /></h2><p className="mt-1 truncate text-xs text-muted-foreground">{kinds[target.kind]}{target.runtime ? ` · ${target.runtime}` : ''}</p></div>
      <Badge variant="outline" className="shrink-0 gap-1.5 text-xs"><span aria-hidden="true" className={`size-1.5 rounded-full ${state === 'running' ? 'bg-emerald-500' : 'bg-muted-foreground'}`} />{stateLabel}</Badge>
    </div>
    <div className="mt-3 flex h-5 min-w-0 gap-2 text-xs"><span className="shrink-0 text-muted-foreground">{target.kind === 'component' ? translate('范围') : translate('模型')}</span><OverflowText text={target.kind === 'component' ? target.name === 'controller' ? translate('Controller 与内置基础服务') : translate('Dashboard 服务') : target.model || '—'} /></div>
    <div className="my-4 grid grid-cols-2 gap-4 border-y py-4">
      <div><p className="text-xs text-muted-foreground">CPU</p><p className="mt-1 text-xl font-semibold tabular-nums">{m?.cpuPercent == null ? '—' : `${m.cpuPercent.toFixed(2)}%`}</p><p className="mt-1 text-xs text-muted-foreground">{translate('100% 对应一个核')}</p></div>
      <div><p className="text-xs text-muted-foreground">{translate('内存')}</p><p className="mt-1 whitespace-nowrap text-xl font-semibold tabular-nums">{formatMemory(m?.memoryUsageBytes)}</p><p className="mt-1 text-xs text-muted-foreground">{m ? m.memoryLimitBytes == null ? translate('配额未限制') : translate('配额 {1}', { 1: String(formatMemory(m.memoryLimitBytes)) }) : translate('配额 —')}</p></div>
    </div>
    <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
      <span className="text-muted-foreground">{translate('重启')} <span className="ml-1 text-foreground">{m?.restartCount ?? '—'} {translate('次')}{m?.oomKilled ? ' · OOM' : ''}</span></span>
      <span className="truncate text-right text-muted-foreground" title={dateTime(m?.startedAt)}>{translate('启动')} <span className="ml-1 text-foreground">{m?.startedAt ? formatAgoZh(m.startedAt, now) : '—'}</span></span>
    </div>
    <div className="mt-2 h-5 min-w-0 text-xs text-muted-foreground">
      <OverflowText text={message || (target.kind === 'worker' ? translate('最近活动 {1}{2}{3}', { 1: String(target.lastActiveAt ? formatAgoZh(target.lastActiveAt, now) : '—'), 2: String(target.agentStatus ? ` · ${activities[target.agentStatus] || target.agentStatus}` : ''), 3: String(target.runningTaskCount == null ? '' : ` · ${target.runningTaskCount} 个任务`) }) : translate('采样时间 {1}', { 1: String(dateTime(m?.sampledAt)) }))} />
    </div>
    <div className="mt-3 flex justify-end"><Button variant="outline" size="sm" className="h-8 px-3" disabled={target.availability === 'unsupported' || target.availability === 'missing'} onClick={onLogs} aria-label={translate('查看 {1} 日志', { 1: String(target.name) })}>{translate('日志')}</Button></div>
  </Card>;
}

function RuntimeLogSheet({ target, initial, dashboard, onClose }: { target: Pick<RuntimeTarget, 'kind' | 'name'> | null; initial: MonitoringTarget | null; dashboard: PluginDashboardServices; onClose: () => void }) {
  const { t: translate } = useDashboardLocale();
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
      <SheetHeader className="min-w-0 p-0 pr-6"><SheetTitle className="break-all">{target?.name} {translate('· 日志')}</SheetTitle><SheetDescription>{translate('最多')} {tail} {translate('行容器输出。常见凭据字段已遮盖。')}{range === 'linked' ? translate(' 从 {1} 起，刷新可读取后续日志。', { 1: String(dateTime(initial?.since)) }) : ''}</SheetDescription></SheetHeader>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={range} onValueChange={setRange}><SelectTrigger aria-label={translate('日志时间范围')} className="w-40"><SelectValue /></SelectTrigger><SelectContent>{initial?.since ? <SelectItem value="linked">{translate('对话查询时间')}</SelectItem> : null}<SelectItem value="all">{translate('最近日志')}</SelectItem><SelectItem value="15">{translate('最近 15 分钟')}</SelectItem><SelectItem value="60">{translate('最近 1 小时')}</SelectItem></SelectContent></Select>
        <Input aria-label={translate('筛选已加载日志')} placeholder={translate('筛选已加载日志…')} value={keyword} onChange={event => setKeyword(event.target.value)} className="min-w-0 flex-1 basis-40" />
        <Button variant="outline" size="sm" className="h-9" disabled={logs.isFetching} onClick={() => void logs.refetch()}>{translate('刷新日志')}</Button>
      </div>
      {logs.isError ? <p role="alert" className="text-sm text-destructive">{translate('日志加载失败：')}{logs.error.message}</p> : logs.isPending ? <Skeleton aria-label={translate('加载日志')} className="h-64" /> : <>
        <p className="text-xs text-muted-foreground">{translate('已显示')} {lines.length} {translate('行 · 更新于')} {dateTime(logs.data.sampledAt)}{logs.data.truncated ? translate(' · 日志较大，内容已截断，请缩小时间范围') : ''}</p>
        <pre aria-label={translate('容器日志内容')} className="min-h-0 min-w-0 flex-1 overflow-auto rounded-lg border bg-muted/30 p-3 font-mono text-xs leading-6 whitespace-pre-wrap break-words">{lines.length ? lines.join('\n') : keyword ? translate('没有匹配的日志') : translate('所选时间范围暂无日志')}</pre>
      </>}
    </SheetContent>
  </Sheet>;
}
