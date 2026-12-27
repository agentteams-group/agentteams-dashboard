'use client';

import { subscriptionLink, type Subscription } from '@/lib/native-subscriptions';
import { useEffect, useEffectEvent, useState } from 'react';
import { Button } from '@/components/ui/button';
import { apiUrl } from '@/lib/api-base';

export function NativeActions({ id, token, adapter, disabled, onAuthenticated }: { onAuthenticated: (_value: boolean) => void; adapter: Subscription; disabled: boolean; id: string; token: string }) {
  const [busy, setBusy] = useState(false);
  const [deviceCode, setDeviceCode] = useState('');
  const [link, setLink] = useState('');
  const [message, setMessage] = useState('');
  const checkOnReturn = useEffectEvent(() => {
    if (document.visibilityState === 'visible' && deviceCode) void perform('status');
  });
  useEffect(() => {
    if (!deviceCode) return;
    document.addEventListener('visibilitychange', checkOnReturn);
    const timer = window.setTimeout(() => {
      setDeviceCode('');
      setLink('');
      setMessage('设备码已过期，请检查登录状态或重新申请。');
    }, 600_000);
    return () => {
      document.removeEventListener('visibilitychange', checkOnReturn);
      window.clearTimeout(timer);
    };
  }, [deviceCode]);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(deviceCode);
      setMessage('已复制，请在 OpenAI 授权页粘贴。');
    } catch {
      setMessage('请长按或选中设备码，手动复制。');
    }
  }

  async function perform(action: 'start' | 'status' | 'logout') {
    if (busy || disabled) return;
    if (action === 'logout' && !window.confirm('退出当前成员的 ' + adapter.account + ' 账号？该成员将暂停处理任务。')) return;
    setBusy(true);
    setMessage('');
    if (action !== 'status') { setLink(''); setDeviceCode(''); }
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
        if (adapter.deviceLogin) {
          if (typeof result.deviceCode !== 'string' || !/^[A-Z0-9]{4}-[A-Z0-9]{4,5}$/.test(result.deviceCode)) throw new Error();
          setDeviceCode(result.deviceCode);
        }
        setLink(href);
      } else if (action === 'logout') {
        if (result.authenticated !== false) throw new Error();
        onAuthenticated(false);
        setMessage('已退出，成员已暂停。');
      } else {
        if (typeof result.authenticated !== 'boolean') throw new Error();
        if (adapter.deviceLogin && (result.authenticated || result.reason !== 'pending')) {
          setLink('');
          setDeviceCode('');
        }
        onAuthenticated(result.authenticated && (adapter.deviceLogin || !link));
        if (adapter.deviceLogin && result.reason === 'pending') {
          setMessage('等待授权，请在 OpenAI 页面输入设备码后再检查。');
          return;
        }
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
    {adapter.deviceLogin && <strong className="basis-full text-sm">设备码授权</strong>}
    {deviceCode && <div className="basis-full space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="select-all font-mono text-lg tracking-wider">{deviceCode}</strong>
        <Button type="button" size="sm" variant="outline" disabled={busy || disabled} onClick={() => void copyCode()}>复制设备码</Button>
      </div>
      <p>仅在 OpenAI 官方页面输入，请勿转发。授权后返回此页，会自动检查状态。</p>
    </div>}
    {link ? <Button size="sm" asChild><a href={link} target="_blank" rel="noopener noreferrer">前往 {adapter.account} 授权 ↗</a></Button>
      : <Button size="sm" type="button" disabled={busy || disabled} onClick={() => void perform('start')}>{adapter.deviceLogin ? '获取设备码' : '获取登录链接'}</Button>}
    <Button size="sm" variant="ghost" type="button" disabled={busy || disabled} onClick={() => void perform('status')}>检查状态</Button>
    <Button size="sm" variant="ghost" className="text-destructive sm:ml-auto" type="button" disabled={busy || disabled} onClick={() => void perform('logout')}>退出账号</Button>
    <span role="status" className={message === '已登录' ? 'basis-full pt-1 font-medium text-emerald-700 dark:text-emerald-400' : 'basis-full text-muted-foreground empty:hidden'}>{busy ? '连接中…' : message}</span>
  </div>;
}
