'use client';

import { useQuery } from '@tanstack/react-query';
import { useMatrixStore } from '@/lib/matrix-store';
import { apiUrl } from '@/lib/api-base';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

interface Usage { input: number; output: number; cached: number; turns: number; updated: number }
export function RoomUsage({ room }: { room?: string }) {
  const { accessToken, userId, homeserver, syncGeneration } = useMatrixStore();
  const { data } = useQuery({
    queryKey: ['room-usage', homeserver, userId, syncGeneration, room],
    enabled: !!room && !!userId && !!accessToken,
    refetchInterval: 60000, retry: false, gcTime: 0,
    queryFn: async ({ signal }): Promise<Usage | null> => {
      const r = await fetch(apiUrl('/api/agentteams/chat/usage?' + new URLSearchParams({room_id:room!})), {
        signal, headers: { Authorization:'Bearer ' + accessToken }, cache:'no-store',
      });
      if (!r.ok) return null;
      const u: Usage = await r.json();
      return [u.input,u.output,u.cached,u.turns,u.updated].every(n => Number.isSafeInteger(n) && n >= 0) ? u : null;
    },
  });
  if (!accessToken || !data) return null;
  const total = data.input + data.output;
  return <Popover>
    <PopoverTrigger className="whitespace-nowrap text-xs tabular-nums text-muted-foreground hover:text-foreground">
      {total.toLocaleString('en-US',{notation:'compact',maximumFractionDigits:1})} tokens
    </PopoverTrigger>
    <PopoverContent className="space-y-2 text-sm tabular-nums">
      <strong>会话用量 · {data.turns} 轮</strong>
      <div>总计 {total.toLocaleString()}</div>
      <div>输入 {data.input.toLocaleString()}（含缓存 {data.cached.toLocaleString()}）</div>
      <div>输出 {data.output.toLocaleString()}</div>
      <div className="text-xs text-muted-foreground">仅统计已上报的轮次 · {new Date(data.updated * 1000).toLocaleString()}</div>
    </PopoverContent>
  </Popover>;
}
