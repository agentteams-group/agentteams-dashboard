'use client';

import { subscriptionLink, type Subscription } from '@/lib/native-subscriptions';
import { useEffect, useEffectEvent, useLayoutEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { apiUrl } from '@/lib/api-base';

export function NativeActions({ id, token, adapter, disabled, onBusy, onAuthenticated, sealCallback }: { sealCallback?: (_value: string) => Promise<unknown>; onBusy?: (_value: boolean) => void; onAuthenticated: (_value: boolean) => void; adapter: Subscription; disabled: boolean; id: string; token: string }) {
  const [busy, setBusy] = useState(false);
  const [deviceCode, setDeviceCode] = useState('');
  const [link, setLink] = useState('');
  const [message, setMessage] = useState('');
  const checkOnReturn = useEffectEvent(() => {
    if (document.visibilityState === 'visible' && (deviceCode || (adapter.linkLogin && link))) void perform('status');
  });
  useLayoutEffect(() => {
    if (!adapter.linkLogin || !link) return;
    document.addEventListener('visibilitychange', checkOnReturn);
    const timer = window.setInterval(checkOnReturn, 4000);
    return () => {
      document.removeEventListener('visibilitychange', checkOnReturn);
      window.clearInterval(timer);
    };
  }, [adapter.linkLogin, link]);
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

  const finishLogin = useEffectEvent(async (value: string) => {
    if (busy || disabled || !sealCallback || !link || !adapter.browserLogin) return;
    setBusy(true);
    onBusy?.(true);
    try {
      const body = JSON.stringify(await sealCallback(value));
      const res = await fetch(apiUrl('/api/agentteams/secure-inputs/' + id + '/complete'), {
        method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        cache: 'no-store', redirect: 'error', body,
      });
      if (!res.ok || (await res.json()).authenticated !== true) throw new Error();
      onAuthenticated(true);
      setMessage('已登录');
    } catch {
      setMessage('未确认授权，请检查状态或重新登录。');
    } finally {
      setLink('');
      setBusy(false);
      onBusy?.(false);
    }
  });
  useEffect(() => {
    if (!adapter.browserLogin || !link) return;
    const state = new URL(link).searchParams.get('state');
    const channel = new BroadcastChannel('agentteams-openai-' + state);
    channel.onmessage = event => {
      if (event.origin !== location.origin || typeof event.data !== 'string' || event.data.length > 4096) return;
      if (new URLSearchParams(event.data).get('state') !== state) return;
      channel.close();
      void finishLogin(event.data);
    };
    const timer = window.setTimeout(() => { setLink(''); setMessage('登录链接已过期，请重新申请。'); }, 600000);
    return () => { channel.close(); window.clearTimeout(timer); };
  }, [link, adapter.browserLogin]);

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
    if (action === 'logout' && !window.confirm('退出当前成员的 ' + adapter.account + ' 账号？正在使用此账号的任务可能会中断。')) return;
    setBusy(true);
    onBusy?.(true);
    setMessage('');
    if (action !== 'status') { setLink(''); setDeviceCode(''); }
    try {
      let query = '';
      if (action === 'start' && adapter.browserLogin) {
        if (location.hostname !== '127.0.0.1' || location.protocol !== 'http:' || !sealCallback || !globalThis.BroadcastChannel) {
          setMessage('请在本机浏览器通过 http://127.0.0.1 和 Dashboard 端口打开此卡片。');
          return;
        }
        query = '?port=' + encodeURIComponent((location.port || '80') + (process.env.NEXT_PUBLIC_BASE_PATH || ''));
      }
      const response = await fetch(apiUrl('/api/agentteams/secure-inputs/' + id + '/' + action + query), {
        method: 'POST', headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', redirect: 'error',
      });
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (action === 'start') {
        const href = subscriptionLink(adapter, 'login', result.url);
        if (!href) throw new Error();
        if (adapter.browserLogin && new URL(href).searchParams.get('redirect_uri') !==
          location.origin + (process.env.NEXT_PUBLIC_BASE_PATH || '') + '/subscription-callback.html') throw new Error();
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
        if ((adapter.deviceLogin || adapter.linkLogin || adapter.browserLogin) && (result.authenticated || result.reason !== 'pending')) {
          setLink('');
          setDeviceCode('');
        }
        onAuthenticated(result.authenticated && (adapter.deviceLogin || adapter.linkLogin || adapter.browserLogin || !link));
        if (adapter.linkLogin && result.reason === 'pending') {
          setMessage('等待 Qoder 授权，完成后会自动检查。');
          return;
        }
        if (adapter.browserLogin && result.reason === 'pending') {
          setMessage('等待 OpenAI 登录，请保持此卡片打开。');
          return;
        }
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
      onBusy?.(false);
    }
  }
  return <div className="mt-3 flex flex-wrap items-center gap-1 text-foreground [&>button]:px-2">
    {adapter.linkLogin && link && <p className="basis-full text-sm">在 Qoder 官网登录后返回此页。链接仅供本人使用，请勿转发。</p>}
    {adapter.deviceLogin && <strong className="basis-full text-sm">设备码授权</strong>}
    {deviceCode && <div className="basis-full space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="select-all font-mono text-lg tracking-wider">{deviceCode}</strong>
        <Button type="button" size="sm" variant="outline" disabled={busy || disabled} onClick={() => void copyCode()}>复制设备码</Button>
      </div>
      <p>仅在 OpenAI 官方页面输入，请勿转发。授权后返回此页，会自动检查状态。</p>
    </div>}
    {(!(adapter.browserLogin || adapter.linkLogin) || message !== '已登录') && (link ? <Button size="sm" asChild><a href={link} target="_blank" rel="noopener noreferrer">前往 {adapter.account} 授权 ↗</a></Button>
      : <Button size="sm" type="button" disabled={busy || disabled} onClick={() => void perform('start')}>{adapter.deviceLogin ? '获取设备码' : '获取登录链接'}</Button>)}
    {adapter.linkLogin && link && <Button size="sm" variant="outline" type="button" disabled={busy || disabled} onClick={() => void perform('start')}>重新获取登录链接</Button>}
    <Button size="sm" variant="ghost" type="button" disabled={busy || disabled} onClick={() => void perform('status')}>检查状态</Button>
    <Button size="sm" variant="ghost" className="text-destructive sm:ml-auto" type="button" disabled={busy || disabled} onClick={() => void perform('logout')}>退出账号</Button>
    <span role="status" className={message === '已登录' ? 'basis-full pt-1 font-medium text-emerald-700 dark:text-emerald-400' : 'basis-full text-muted-foreground empty:hidden'}>{busy ? '连接中…' : message}</span>
  </div>;
}
