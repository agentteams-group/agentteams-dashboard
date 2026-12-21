'use client';

import { useState } from 'react';
import { Activity } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { agentteamsApi } from '@/lib/agentteams-api';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { formatMemory, runtimeSourceMessage, type RuntimeTarget } from '@/lib/runtime-monitoring';

function utc(value?: string | null) {
  return value && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString().slice(0, 19).replace('T', ' ') + ' UTC'
    : null;
}

function WorkerStatus({ target }: { target: RuntimeTarget }) {
  const m = target.metrics;
  const message = runtimeSourceMessage(target);
  if (!m || target.availability !== 'available') return <p>{message || '暂无运行数据'}</p>;
  const exit = m.lastExit;
  const sampled = utc(m.sampledAt);
  const usage = [
    m.cpuPercent != null && `CPU ${m.cpuPercent.toFixed(1)}%`,
    m.memoryUsageBytes != null && `内存 ${formatMemory(m.memoryUsageBytes)}`,
  ].filter(Boolean).join(' · ');
  return <>
    <p className="text-xs text-muted-foreground">以下记录来自 Worker {target.name}，可能与本次任务无关。</p>
    <div className="space-y-1 border-l-2 border-border pl-3">
      <h3 className="font-medium">最近一次退出</h3>
      {exit ? <>
        <p><span className={exit.reason === 'OOMKilled' ? 'font-semibold text-destructive' : ''}>
          {exit.reason === 'OOMKilled' ? 'OOMKilled（内存不足）' : exit.reason || '原因未记录'}
        </span> · 退出码 {exit.exitCode}</p>
        <p>{utc(exit.finishedAt) || '退出时间未记录'}</p>
        <p>退出时内存上限{exit.memoryLimitBytes != null ? ` ${formatMemory(exit.memoryLimitBytes)}` : '未记录'}</p>
      </> : <p>运行环境未保留退出记录</p>}
    </div>
    <div className="space-y-1 border-l-2 border-primary pl-3">
      <h3 className="font-medium">当前状态 · {m.state} · 重启 {m.restartCount} 次</h3>
      <p>当前内存上限 {formatMemory(m.memoryLimitBytes)}</p>
      {sampled && usage && <><p>{usage}</p><p className="text-xs text-muted-foreground">采样于 {sampled}</p></>}
      {message && <p>{message}</p>}
    </div>
  </>;
}

type Result = RuntimeTarget | 'loading' | 'unmatched' | 'error';

export function TaskWorkerDiagnostics({ worker }: { worker: string }) {
  const allowed = useAgentTeamsStore(s => s.userLevel >= 3);
  if (!allowed) return null;
  return <Diagnostics worker={worker} />;
}

function Diagnostics({ worker }: { worker: string }) {
  const [result, setResult] = useState<Result | null>(null);
  const loading = result === 'loading';
  async function load() {
    setResult('loading');
    try {
      const { items, total } = await agentteamsApi.getMonitoring({ page: 1, limit: 1, search: '', worker });
      const [row] = items;
      // Older Controllers ignore the worker filter and may return an unrelated first row.
      setResult(total === 1 && items.length === 1 && row.kind === 'worker' && row.matchedWorker === worker ? row : 'unmatched');
    } catch {
      setResult('error');
    }
  }
  return <section className="space-y-2 text-sm">
    <div className="flex items-center gap-2">
      <Button type="button" variant="outline" size="sm" aria-expanded={!!result} disabled={loading}
        onClick={() => result ? setResult(null) : void load()}>
        <Activity className="size-4" aria-hidden="true" />Worker 运行诊断
      </Button>
      {result && !loading && <Button type="button" size="sm" variant="ghost" onClick={load}>刷新</Button>}
    </div>
    {result && <div role="status" className="space-y-3 break-words rounded-lg border border-border bg-card p-3">
      {result === 'loading' ? '正在读取运行状态…'
        : result === 'error' ? '诊断暂不可用，请刷新重试。'
        : result === 'unmatched' ? '无法确认对应的 Worker，请检查任务分配和 Controller 版本。'
        : <WorkerStatus target={result} />}
    </div>}
  </section>;
}
