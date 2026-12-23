'use client';

import { useQuery } from '@tanstack/react-query';
import { ChartNoAxesColumnIncreasing, Clock3 } from 'lucide-react';
import { useMatrixStore } from '@/lib/matrix-store';
import { apiUrl } from '@/lib/api-base';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

interface Usage { input: number; output: number; cached: number; turns: number; updated: number }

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
        className="inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-indigo-50 px-2.5 text-[13px] font-semibold tabular-nums text-indigo-700 transition-colors hover:bg-indigo-100 focus-visible:outline-2 focus-visible:outline-ring data-[state=open]:bg-indigo-100 dark:bg-indigo-400/15 dark:text-indigo-200 dark:hover:bg-indigo-400/25 dark:data-[state=open]:bg-indigo-400/25"
      >
        <ChartNoAxesColumnIncreasing className="size-4" aria-hidden />
        {compact.format(total)}
      </PopoverTrigger>
      <PopoverContent aria-label="Token 用量" collisionPadding={12} sideOffset={8}
        className="w-72 max-w-[calc(100vw-24px)] space-y-3 rounded-xl text-sm tabular-nums shadow-lg">
        <div className="flex items-center justify-between">
          <span className="font-medium">会话 Token 用量</span>
          <span className="text-xs text-muted-foreground">{number.format(data.turns)} 轮</span>
        </div>
        <div className="text-2xl font-semibold leading-none">{number.format(total)}</div>
        <dl className="grid grid-cols-[1fr_auto] items-center gap-y-1.5 [&_dd]:text-right">
          <dt>输入</dt><dd>{number.format(data.input)}</dd>
          <dt className="pl-3 text-xs text-muted-foreground">其中缓存命中</dt>
          <dd className="text-xs text-muted-foreground">{number.format(data.cached)}</dd>
          <dt>输出</dt><dd>{number.format(data.output)}</dd>
        </dl>
        <div className="space-y-1 border-t pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <Clock3 className="size-3.5 text-muted-foreground" aria-hidden />
            统计截至 <time dateTime={reported.toISOString()}>{cutoff.format(reported)}</time>
          </div>
          <p className="text-muted-foreground">仅统计已上报的用量，数据可能有延迟。</p>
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
