'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { apiUrl } from '@/lib/api-base';

export function NativeActions({ id, token }: { id: string; token: string }) {
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState('');
  const [message, setMessage] = useState('');
  async function perform(action: 'start' | 'status' | 'logout') {
    if (busy) return;
    if (action === 'logout' && !window.confirm('退出当前成员的 Google 账号？该成员将暂停处理任务。')) return;
    setBusy(true);
    setMessage('');
    setLink('');
    try {
      const response = await fetch(apiUrl('/api/agentteams/secure-inputs/' + id + '/' + action), {
        method: 'POST', headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', redirect: 'error',
      });
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (action === 'start') {
        const url = new URL(result.url);
        if (url.origin !== 'https://accounts.google.com' || url.username || url.password ||
            !url.pathname.startsWith('/o/oauth2/')) throw new Error();
        setLink(url.href);
      } else if (action === 'logout') {
        if (result.authenticated !== false) throw new Error();
        setMessage('已退出，成员已暂停。');
      } else {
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
  return <div className="mt-2 flex flex-wrap items-center gap-2">
    {link ? <a className="underline" href={link} target="_blank" rel="noopener noreferrer">前往 Google 授权 ↗</a>
      : <Button size="sm" type="button" disabled={busy} onClick={() => void perform('start')}>获取登录链接</Button>}
    <button type="button" disabled={busy} onClick={() => void perform('status')}>检查状态</button>
    <button type="button" disabled={busy} onClick={() => void perform('logout')}>退出账号</button>
    <span role="status">{busy ? '连接中…' : message}</span>
  </div>;
}
