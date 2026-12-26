'use client';

import { subscriptionLink, type Subscription } from '@/lib/native-subscriptions';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { apiUrl } from '@/lib/api-base';

export function NativeActions({ id, token, adapter, disabled, onAuthenticated }: { onAuthenticated: (_value: boolean) => void; adapter: Subscription; disabled: boolean; id: string; token: string }) {
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState('');
  const [message, setMessage] = useState('');
  async function perform(action: 'start' | 'status' | 'logout') {
    if (busy || disabled) return;
    if (action === 'logout' && !window.confirm('退出当前成员的 ' + adapter.account + ' 账号？该成员将暂停处理任务。')) return;
    setBusy(true);
    setMessage('');
    if (action !== 'status') setLink('');
    try {
      const response = await fetch(apiUrl('/api/agentteams/secure-inputs/' + id + '/' + action), {
        method: 'POST', headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', redirect: 'error',
      });
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (action === 'start') {
        const href = subscriptionLink(adapter, 'login', result.url);
        if (!href) throw new Error();
        onAuthenticated(false);
        setLink(href);
      } else if (action === 'logout') {
        if (result.authenticated !== false) throw new Error();
        onAuthenticated(false);
        setMessage('已退出，成员已暂停。');
      } else {
        if (typeof result.authenticated !== 'boolean') throw new Error();
        onAuthenticated(result.authenticated && !link);
        setMessage(result.authenticated ? '已登录' : '未登录或已暂停。请重新授权以恢复使用。');
      }
    } catch {
      setMessage(action === 'logout'
        ? '未能确认退出。请检查成员容器并重试退出，再移除成员。'
        : '无法连接授权服务。请确认成员容器已启动，并关闭其他登录请求。');
    } finally {
      setBusy(false);
    }
  }
  return <div className="mt-3 flex flex-wrap items-center gap-1 text-foreground [&>button]:px-2">
    {link ? <Button size="sm" asChild><a href={link} target="_blank" rel="noopener noreferrer">前往 {adapter.account} 授权 ↗</a></Button>
      : <Button size="sm" type="button" disabled={busy || disabled} onClick={() => void perform('start')}>获取登录链接</Button>}
    <Button size="sm" variant="ghost" type="button" disabled={busy || disabled} onClick={() => void perform('status')}>检查状态</Button>
    <Button size="sm" variant="ghost" className="text-destructive sm:ml-auto" type="button" disabled={busy || disabled} onClick={() => void perform('logout')}>退出账号</Button>
    <span role="status" className={message === '已登录' ? 'basis-full pt-1 font-medium text-emerald-700 dark:text-emerald-400' : 'basis-full text-muted-foreground empty:hidden'}>{busy ? '连接中…' : message}</span>
  </div>;
}
