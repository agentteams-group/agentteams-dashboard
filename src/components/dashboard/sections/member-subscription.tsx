'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { authorizationStopped, useNativeStatusOptions } from '@/hooks/use-native-status';
import { SecureInputCard } from './chat/secure-input-card';
import { useMemberAuthorization } from './member-authorization';

export function MemberSubscription({ member, provider, promptIfDisconnected = false }: { member: { name: string; phase: string }; provider: string; promptIfDisconnected?: boolean }) {
  const [open, setOpen] = useState(false);
  const { name, phase } = member;
  const options = useNativeStatusOptions();
  const card = useMemberAuthorization(name, provider);
  const stopped = authorizationStopped(phase);
  const status = useQuery({
    ...options({ name, provider, phase }),
    enabled: !stopped && !open,
    refetchInterval: query => query.state.data === true ? 60000 : promptIfDisconnected ? 5000 : 10000,
  });
  // A subscription switch can restart the member. Wait for a live, explicit
  // negative status before opening once. A closed dialog stays closed.
  const prompted = useRef(false);
  function show() {
    prompted.current = true;
    setOpen(true);
    if (!card.id) void card.begin();
  }
  const showOnce = useEffectEvent(() => {
    if (!prompted.current) show();
  });
  useEffect(() => {
    if (promptIfDisconnected && !stopped && !open && !card.disabled &&
        status.isSuccess && !status.isFetching && status.data === false) showOnce();
  }, [promptIfDisconnected, stopped, open, card.disabled, status.isSuccess, status.isFetching, status.data]);
  if (stopped) return <span className="text-xs">授权服务未运行</span>;
  if (!open && status.isPending) return <span className="text-xs">检查授权中…</span>;
  if (!open && status.isError && !card.id) return <span className="text-xs">{status.error.message === '503' && phase !== 'Running' && phase !== 'Ready'
    ? '授权服务启动中' : '暂时无法查询授权'}</span>;
  return <span onClick={event => event.stopPropagation()}>
    <button type="button" className={status.data ? 'text-xs text-emerald-700 dark:text-emerald-400' : 'text-xs text-amber-700 dark:text-amber-400'}
      disabled={card.disabled} onClick={show}>
      {status.isError ? '查看授权' : status.data ? '已连接 · 管理授权' : '待授权'}
    </button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>{name} · 订阅授权</DialogTitle></DialogHeader>
        {card.error && <p role="alert">无法发起授权，请检查管理员身份和成员状态。</p>}
        {card.id && <SecureInputCard key={card.id} id={card.id} expected={{ provider, name }} onReply={() => true} />}
        <button type="button" disabled={card.disabled} onClick={() => void card.begin()}>
          {card.busy ? '申请中…' : '重新申请授权卡'}
        </button>
      </DialogContent>
    </Dialog>
  </span>;
}
