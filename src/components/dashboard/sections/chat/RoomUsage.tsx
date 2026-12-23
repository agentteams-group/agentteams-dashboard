'use client';

import { useQuery } from '@tanstack/react-query';
import { ChartNoAxesColumnIncreasing, Clock3 } from 'lucide-react';
import { useMatrixStore } from '@/lib/matrix-store';
import { apiUrl } from '@/lib/api-base';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

interface Usage { input: number; output: number; cached: number; turns: number; updated: number; workers?: Record<string, number> }

function WorkerPie({ workers, total }: { workers?: Usage['workers']; total: number }) {
  const entries = Object.entries(workers ?? {}).sort(([a], [b]) => a.localeCompare(b));
  if (!total || !entries.length) return null;
  const colors = ['#6366f1', '#0d9488', '#f59e0b', '#e45278', '#469be1', '#a855f7'];
  const used = entries.reduce((sum, [,tokens]) => sum + tokens, 0);
  const slices = entries.map(([name, tokens], i) => {
    return { name, tokens, color: colors[i] ?? `hsl(${i * 137.5} 65% 48%)` };
  });
  if (used > total || slices.some(s => !Number.isSafeInteger(s.tokens) || s.tokens <= 0)) return null;
  if (used < total) slices.push({ name: '未归属', tokens: total - used, color: '#94a3b8' });
  let end = 0;
  const gradient: string[] = [];
  for (const s of slices.sort((a,b) => b.tokens - a.tokens)) {
    const start = end;
    end += 100 * s.tokens / total;
    gradient.push(`${s.color} ${start}% ${end}%`);
  }
  return (
    <section className="space-y-2 border-t pt-3" aria-label="Worker Token 占比">
      <div className="flex items-center gap-3">
        <div aria-hidden className="size-24 shrink-0 rounded-full" style={{ background: `conic-gradient(${gradient.join(',')})` }} />
        <ul className="min-w-0 flex-1 space-y-2 text-xs">
          {slices.map(s => <li key={s.name} className="grid grid-cols-[auto_1fr_auto] items-center gap-x-1.5">
            <span aria-hidden className="size-2 rounded-full" style={{ background: s.color }} />
            <span className="break-all">{s.name}</span>
            <strong>{(100 * s.tokens / total).toFixed(1)}%</strong>
            <span className="col-span-2 col-start-2 text-muted-foreground">{number.format(s.tokens)}</span>
          </li>)}
        </ul>
      </div>
    </section>
  );
}

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const number = new Intl.NumberFormat('zh-CN');
const cutoff = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

export function RoomUsage({ room }: { room?: string }) {
  const { accessToken, userId, homeserver, syncGeneration } = useMatrixStore();
  const { data, refetch, failureCount, isError, isFetching } = useQuery<Usage | null>({
    queryKey: ['room-usage', homeserver, userId, syncGeneration, room],
    enabled: query => !!room && !!userId && !!accessToken
      && query.state.status !== 'error' && query.state.data !== null,
    staleTime: 10_000,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    // The retryer owns both delayed attempts. Never start a second polling loop.
    refetchInterval: query => query.state.fetchFailureCount ? false : 10_000,
    refetchIntervalInBackground: false,
    retry: 2,
    retryDelay: 30_000,
    gcTime: 0,
    queryFn: async ({ signal }): Promise<Usage | null> => {
      const r = await fetch(apiUrl('/api/agentteams/chat/usage?' + new URLSearchParams({ room_id: room! })), {
        signal, headers: { Authorization: 'Bearer ' + accessToken }, cache: 'no-store',
      });
      if (r.status === 401 || r.status === 403) return null;
      if (!r.ok) throw new Error('用量刷新失败');
      const u: Usage = await r.json();
      if (!u || ![u.input, u.output, u.cached, u.turns, u.updated].every(n => Number.isSafeInteger(n) && n >= 0)
        || u.cached > u.input || u.updated <= 0 || u.updated > 8.64e12) throw new Error('用量数据无效');
      return u;
    },
  });
  if (!accessToken || !data) return null;
  const total = data.input + data.output;
  // Use the last reported usage event, even when a later poll succeeds.
  const reported = new Date(data.updated * 1000);
  return (
    <Popover onOpenChange={open => { if (open && !failureCount && !isError) void refetch({ cancelRefetch: false }); }}>
      <PopoverTrigger
        aria-label={`查看 Token 用量，累计 ${number.format(total)}`}
        title="查看 Token 用量"
        className="inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-indigo-50 px-2.5 text-sm font-semibold tabular-nums text-indigo-700 transition-colors hover:bg-indigo-100 focus-visible:outline-2 focus-visible:outline-ring data-[state=open]:bg-indigo-100 dark:bg-indigo-400/15 dark:text-indigo-200 dark:hover:bg-indigo-400/25 dark:data-[state=open]:bg-indigo-400/25"
      >
        <ChartNoAxesColumnIncreasing className="size-4" aria-hidden />
        {compact.format(total)}
      </PopoverTrigger>
      <PopoverContent aria-label="Token 用量" collisionPadding={12} sideOffset={8}
        className="max-h-[80vh] w-96 max-w-[calc(100vw-24px)] space-y-3 overflow-auto rounded-xl text-sm tabular-nums shadow-lg">
        <div className="flex items-center justify-between">
          <span className="font-medium">会话 Token 用量</span>
          <span className="text-xs text-muted-foreground">{number.format(data.turns)} 轮</span>
        </div>
        <div className="text-2xl font-semibold leading-none">{number.format(total)}</div>
        <dl className="grid grid-cols-[1fr_auto] items-center gap-y-1.5 [&_dd]:text-right">
          <dt>输入</dt><dd>{number.format(data.input)}</dd>
          <dt>输出</dt><dd>{number.format(data.output)}</dd>
          <dt>缓存命中率</dt><dd>{data.input ? (100 * data.cached / data.input).toFixed(1) + '%' : '—'}</dd>
        </dl>
        <WorkerPie workers={data.workers} total={total} />
        <div className="space-y-1 border-t pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <Clock3 className="size-3.5 text-muted-foreground" aria-hidden />
            统计截至 <time dateTime={reported.toISOString()}>{cutoff.format(reported)}</time>
          </div>
          {isError && !isFetching ? (
            <div role="status" className="flex items-center justify-between gap-2 pt-1">
              <span>连续刷新失败，已暂停更新。</span>
              <button type="button" className="font-medium text-indigo-700 dark:text-indigo-200"
                onClick={() => void refetch()}>重新加载</button>
            </div>
          ) : failureCount > 0 && <p role="status">刷新失败，30 秒后重试。</p>}
        </div>
      </PopoverContent>
    </Popover>
  );
}
