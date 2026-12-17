'use client';

import { useState } from 'react';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { Loader2, RefreshCw, X } from 'lucide-react';
import { AccountAvatar } from '@/components/dashboard/account-avatar';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { apiUrl } from '@/lib/api-base';
import { ContextWand } from './context-wand';

type Agent = { id: string; name: string; label: string; turn?: string };
type Usage = {
  status: 'ready' | 'busy' | 'queued' | 'compacting' | 'unavailable' | 'unsupported' | 'failed';
  used_tokens?: number;
  window_tokens?: number;
  read_only?: boolean;
};

const colors = { green: '#32835e', yellow: '#d5ad05', orange: '#e77c17', red: '#d33d3d' };
export function usageTone(percent: number) {
  return percent < 50 ? 'green' : percent < 65 ? 'yellow' : percent < 80 ? 'orange' : 'red';
}

function percentage(data?: Usage) {
  if (!data || data.status === 'unsupported') return null;
  const { used_tokens: used, window_tokens: limit } = data;
  if (typeof used !== 'number' || !Number.isSafeInteger(used) || used < 0 ||
      typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit <= 0) return null;
  return used * 100 / limit;
}

function compactTokens(tokens: number) {
  if (tokens >= 1_000_000) return (tokens / 1_000_000).toLocaleString('en-US', { maximumFractionDigits: 2 }) + 'M';
  if (tokens >= 1_000) return (tokens / 1_000).toLocaleString('en-US', { maximumFractionDigits: 1 }) + 'K';
  return String(tokens);
}

function Ring({ value, group, small, active }: { value: number | null; group?: boolean; small?: boolean; active?: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={small ? 'size-3.5' : 'size-4'} fill="none"
      strokeWidth={small ? 3 : 2.25} style={{ color: value == null ? undefined : colors[usageTone(value)] }}>
      <circle cx="12" cy="12" r="10.45" className="stroke-border" />
      {(active || !!value) && <g className={active ? 'origin-center motion-safe:animate-spin' : undefined}>
        <circle cx="12" cy="12" r="10.45" transform="rotate(-90 12 12)" stroke="currentColor" strokeLinecap="round"
          pathLength="100" strokeDasharray={String(active ? 68 : Math.min(value ?? 0, 100)) + ' 100'} />
      </g>}
      {group ? <g fill="currentColor">
        <circle cx="9.7" cy="9.9" r="2.25" /><circle cx="15.3" cy="10.1" r="1.85" />
        <path d="M5.7 16.15c0-2.13 1.72-3.25 4-3.25s4 1.12 4 3.25c0 .42-.26.65-.67.65H6.36c-.41 0-.66-.23-.66-.65Zm8.05-3.05c.5-.2 1.04-.29 1.61-.29 1.9 0 3.33 1.09 3.33 2.93 0 .45-.26.71-.72.71h-3.29c.09-1.34-.2-2.47-.93-3.35Z" />
      </g> : value == null && <path d="M9 12h6" stroke="currentColor" strokeWidth="1.5" />}
    </svg>
  );
}

const iconButton = 'grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50';

export function ContextUsage({ room, user, token, group, agents }: {
  room: string; user: string; token: string; group: boolean; agents: Agent[];
}) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<string>();
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');

  async function request(id: string, action?: 'compact' | 'cancel', signal?: AbortSignal): Promise<Usage> {
    const ids = { room_id: room, agent_id: id };
    const url = '/api/agentteams/chat/context' + (action ? '/' + action : '?' + new URLSearchParams(ids));
    const response = await fetch(apiUrl(url), {
      method: action ? 'POST' : 'GET', cache: 'no-store', redirect: 'error', signal,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: action ? JSON.stringify(ids) : undefined,
    });
    if (!response.ok) throw new Error(response.status === 403 ? '没有权限操作当前会话' : '请求未确认，请刷新用量');
    return response.json();
  }

  // Each visible agent refreshes on its own completed reply, never on each streamed edit.
  const keys = agents.map(a => ['chat-context', user, room, a.id, a.turn]);
  const queries = useQueries({ queries: agents.map((a, i) => ({
    queryKey: keys[i], queryFn: ({ signal }: { signal: AbortSignal }) => request(a.id, undefined, signal),
    retry: false, gcTime: 0, refetchOnWindowFocus: false,
    refetchInterval: (query: { state: { data?: Usage; error: unknown; dataUpdateCount: number } }) => {
      const { data, error } = query.state;
      if (error) return false;
      // The reply can arrive just before the worker saves its usage snapshot.
      if (a.turn && data?.status === 'unavailable' && query.state.dataUpdateCount === 1) return 1000;
      return data?.status === 'compacting' ? 2000 : data?.status === 'queued' ? 5000 : false;
    },
  })) });
  const rows = agents.map((a, i) => {
    const query = queries[i];
    const data = query.isError ? undefined : query.data;
    const value = percentage(data);
    const percent = value === null ? '' : value > 0 && value < 0.1 ? '<0.1%' :
      value.toLocaleString('en-US', { maximumFractionDigits: 1 }) + '%';
    const summary = value !== null && data?.used_tokens !== undefined && data.window_tokens !== undefined ?
      compactTokens(data.used_tokens) + ' / ' + compactTokens(data.window_tokens) + ' · ' + percent : null;
    return { ...a, data, query, key: keys[i], value, summary };
  }).sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  const top = rows[0];
  if (!top) return null;
  const active = rows.some(row => row.data?.status === 'compacting');
  const queued = rows.some(row => row.data?.status === 'queued');
  const tip = active ? '正在优化上下文' : queued ? '优化已排队' :
    (group ? top.label + ' · ' : '') + '上下文用量 ' + (top.summary ?? '暂不可用');
  const selected = rows.find(row => row.id === target && row.data && !row.data.read_only &&
    ['ready', 'busy', 'failed'].includes(row.data.status));
  const busy = selected?.data?.status === 'busy';
  const estimate = '预计用时几秒到几十秒，长对话可能需要几分钟。';
  const title = selected ? (busy ? '排队优化上下文？' : '优化上下文？') : '上下文用量';
  const refreshing = rows.some(row => row.query.isFetching);

  async function submit(row: typeof top, action: 'compact' | 'cancel') {
    if (sending) return;
    setSending(true);
    setNotice('');
    try {
      await client.cancelQueries({ queryKey: row.key });
      const result = await request(row.id, action);
      client.setQueryData(row.key, result);
      // If the assistant finished replying during POST, the active turn key has changed.
      void client.invalidateQueries({
        queryKey: row.key.slice(0, -1), predicate: query => query.queryKey.at(-1) !== row.turn,
      });
      if (action === 'cancel' && (result.status === 'ready' || result.status === 'busy')) setNotice('已取消排队');
      else if (result.status === 'ready') setNotice(row.label + ' 上下文已优化');
    } catch (error) {
      setNotice(error instanceof Error && error.name === 'Error' ? error.message : '请求未确认，请刷新用量');
      void row.query.refetch();
    } finally {
      setSending(false);
      setTarget(undefined);
    }
  }

  return (
    <Popover open={open} onOpenChange={next => { setOpen(next); setTarget(undefined); setNotice(''); }}>
      <Tooltip delayDuration={0} disableHoverableContent>
        <TooltipTrigger asChild onFocus={event => {
          // Restoring focus after a pointer dismissal should not reopen the hint.
          if (!event.currentTarget.matches(':focus-visible')) event.preventDefault();
        }}>
          <PopoverTrigger asChild>
            <button type="button" className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted data-[state=open]:bg-muted"
              aria-label={tip}><Ring group={group} value={top.value} active={active} /></button>
          </PopoverTrigger>
        </TooltipTrigger>
        {!open && <TooltipContent sideOffset={6} hideArrow className="bg-foreground text-background duration-75">{tip}</TooltipContent>}
      </Tooltip>
      <PopoverContent align="start" side="top" collisionPadding={8} aria-label={title} className="w-[268px] max-w-[calc(100vw-16px)] rounded-xl p-2 text-xs shadow-lg">
        <div className="flex items-center text-muted-foreground">
          <div className="mr-auto space-y-0.5 py-1 pl-1.5">
            <div className="font-medium text-foreground">{title}</div>
            {!selected && <div>已用 / 总量 · 占用率</div>}
          </div>
          {!selected && <button type="button" className={iconButton} aria-label="刷新用量" disabled={sending || refreshing}
            onClick={() => { setNotice(''); rows.forEach(row => void row.query.refetch()); }}>
            <RefreshCw className={'size-3.5 ' + (refreshing ? 'motion-safe:animate-spin' : '')} />
          </button>}
          <button type="button" className={iconButton} aria-label="关闭" onClick={() => setOpen(false)}><X className="size-4" /></button>
        </div>
        {selected ? <div className="space-y-2 px-1.5 pb-1">
          <div className="truncate font-medium" title={selected.id}>{selected.label}</div>
          <p className="leading-5 text-muted-foreground">较早的对话将整理为摘要。摘要可能省略细节，原始聊天记录会保留。</p>
          <p className="leading-5">{busy && '本轮结束后开始。'}{estimate}</p>
          <div className="flex items-center justify-end gap-3">
            <button type="button" disabled={sending} onClick={() => setTarget(undefined)}>取消</button>
            <Button type="button" size="sm" disabled={sending} className="h-7 gap-1 text-xs"
              onClick={() => void submit(selected, 'compact')}><ContextWand />{busy ? '确认排队' : '确认优化'}</Button>
          </div>
        </div> : <div className="max-h-64 overflow-y-auto">
          {rows.map(row => {
            const status = row.data?.status;
            const label = status === 'failed' ? '重试优化' : status === 'busy' ? '排队优化' : '优化上下文';
            return <div key={row.id} className="flex min-h-10 items-center gap-2 rounded-md px-1 py-1 hover:bg-muted/50">
              <AccountAvatar kind="agent" name={row.name} label={row.label} className="size-5 shrink-0 rounded-md" />
              <div className="min-w-0 flex-1">
                <div className="truncate" title={row.id}>{row.label}</div>
                {row.summary && <div className="flex items-center gap-1 text-muted-foreground tabular-nums">
                  <span className="shrink-0"><Ring value={row.value} small /></span>{row.summary}
                </div>}
              </div>
              {status === 'failed' && <span className="shrink-0 text-destructive">优化失败</span>}
              {status === 'busy' && <span className="shrink-0 text-muted-foreground">执行中</span>}
              {status === 'unsupported' ? <span className="text-muted-foreground">不支持优化</span>
                : status === 'compacting' ? <span className="flex items-center gap-1"><Loader2 className="size-3 motion-safe:animate-spin" />优化中</span>
                : status === 'unavailable' && row.summary === null ? <span className="text-muted-foreground">暂无用量</span>
                : row.data?.read_only ? <span className="text-muted-foreground">只读</span>
                : status === 'queued' ? <button type="button" disabled={sending} onClick={() => void submit(row, 'cancel')}>取消排队</button>
                : row.query.isPending ? <Loader2 className="size-4 motion-safe:animate-spin" />
                : status === 'unavailable' ? null
                : !status ? <button type="button" disabled={row.query.isFetching} onClick={() => void row.query.refetch()}>暂不可用 · 重试</button>
                : <button type="button" className="flex h-7 shrink-0 items-center gap-1 rounded-md px-1 text-muted-foreground hover:bg-muted"
                  title={label} aria-label={row.label + ' · ' + label}
                  disabled={sending} onClick={() => { setTarget(row.id); setNotice(''); }}><ContextWand />优化</button>}
            </div>;
          })}
        </div>}
        {!selected && (active || queued) && <p role="status" className="px-1.5 pt-1 leading-5 text-muted-foreground">
          {!active && '本轮结束后开始。'}{estimate}
        </p>}
        {notice && <p role="status" className="px-1.5 pt-2 text-muted-foreground">{notice}</p>}
      </PopoverContent>
    </Popover>
  );
}
