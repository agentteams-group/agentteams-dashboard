'use client';

import { createContext, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LockKeyhole } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiUrl } from '@/lib/api-base';
import { useMatrixStore } from '@/lib/matrix-store';
import type { AnswerSendResult } from './confirmation-reply';

export const SecureInputSender = createContext<string | undefined>(undefined);
export function secureInputId(text: string) {
  return /^\[secure_input:([a-f0-9]{32})\]$/.exec(text.trim())?.[1];
}

type Card = {
  id: string; recipient: string; name: string; provider: 'github' | 'openai' | 'bailian';
  model?: string; endpoint: string; publicKey?: string;
  status: 'pending' | 'processing' | 'saved' | 'failed' | 'conflict' | 'cancelled';
};

const providers = { github: 'GitHub MCP', openai: 'OpenAI', bailian: '阿里云百炼' };
const results = {
  saved: '已保存，待验证', cancelled: '已取消', processing: '正在保存…',
  failed: '保存未完成，请先检查连接状态', conflict: '同名连接已存在，未覆盖',
};

function base64(bytes: ArrayBuffer | Uint8Array) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

async function seal(id: string, publicKey: string, secret: string) {
  const rsa = await crypto.subtle.importKey('spki', Uint8Array.from(atob(publicKey), c => c.charCodeAt(0)),
    { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['wrapKey']);
  const aes = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoder = new TextEncoder();
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(id) },
    aes, encoder.encode(secret));
  const wrappedKey = await crypto.subtle.wrapKey('raw', aes, rsa, 'RSA-OAEP');
  return { iv: base64(iv), ciphertext: base64(ciphertext), wrappedKey: base64(wrappedKey) };
}

export function SecureInputCard({ id, onReply }: { id: string; onReply: (_message: string) => AnswerSendResult }) {
  const token = useMatrixStore(state => state.accessToken);
  const user = useMatrixStore(state => state.userId);
  const client = useQueryClient();
  const queryKey = ['secure-input', user, id];
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  async function request(action = '', body?: string): Promise<Card> {
    const res = await fetch(apiUrl('/api/agentteams/secure-inputs/' + id + action), {
      method: action ? 'POST' : 'GET', cache: 'no-store', redirect: 'error',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body,
    });
    if (res.status === 410) throw new Error('申请已过期，请让平台助手重新发起。');
    if (res.status === 403) throw new Error('当前账号无权填写。');
    if (!res.ok) throw new Error('暂时无法读取安全申请，请检查登录和服务版本。');
    const data: Card = await res.json();
    if (data.id !== id || data.recipient !== user || !Object.hasOwn(providers, data.provider)) {
      throw new Error('当前账号无权填写。');
    }
    return data;
  }
  const { data, error, refetch } = useQuery({
    queryKey, queryFn: () => request(), enabled: !!token && !!user, retry: false, gcTime: 0,
    refetchInterval: query => ['pending', 'processing'].includes(query.state.data?.status ?? '') && !query.state.error ? 5000 : false,
  });

  async function finish(action: 'submit' | 'cancel', secret = '') {
    if (!data?.publicKey || busy) return;
    setBusy(true);
    setNotice('');
    try {
      const body = action === 'submit' ? JSON.stringify(await seal(id, data.publicKey, secret)) : '{}';
      const result = await request('/' + action, body);
      client.setQueryData(queryKey, result);
      const receipt = '安全输入 · ' + providers[result.provider] + ' · ' + result.name + ' · ' +
        (result.status === 'saved' ? '已保存，请验证连接。' : result.status === 'cancelled' ? '已取消。' : '未完成，请检查配置。');
      if (await Promise.resolve(onReply(receipt)).catch(() => false) !== true) {
        setNotice('未能通知平台助手，请在会话中告知处理结果。');
      }
    } catch {
      setNotice('未确认提交结果，已重新查询。请勿在聊天中粘贴密钥。');
      await refetch();
    } finally {
      setBusy(false);
    }
  }

  if (!token || !user) return <span>请先登录会话。</span>;
  if (error) return <div className="text-xs text-muted-foreground" role="status">{error.message}
    <button className="ml-2 underline" onClick={() => void refetch()}>刷新</button></div>;
  if (!data) return <span role="status">正在读取安全申请…</span>;
  const label = data.provider === 'github' ? 'GitHub Token' : 'API Key';
  return <section className="w-fit max-w-full rounded-xl border bg-background px-3 py-2 text-sm">
    <div className="flex flex-wrap items-center gap-2 font-medium">
      <LockKeyhole className="size-4" aria-hidden />{providers[data.provider]} · {data.name}
      {data.status !== 'pending' && <span role="status" className="text-xs text-muted-foreground">{results[data.status]}</span>}
    </div>
    {data.status === 'pending' && <form className="mt-2 w-[min(340px,100%)] space-y-2"
      onSubmit={event => {
        event.preventDefault();
        const form = event.currentTarget;
        const secret = String(new FormData(form).get('credential') ?? '').trim();
        form.reset();
        if (secret) void finish('submit', secret);
      }}>
      <div className="break-all text-xs text-muted-foreground">{data.endpoint}{data.model && <div>模型 · {data.model}</div>}</div>
      {globalThis.crypto?.subtle && data.publicKey ?
        <Input aria-label={label} type="password" name="credential" placeholder={label} autoComplete="off"
          required maxLength={4096} disabled={busy} className="h-8" /> :
        <p role="alert">请使用 HTTPS 或本机地址打开。</p>}
      <p className="text-xs text-muted-foreground">凭证将用于新建连接，不会发送到聊天。</p>
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void finish('cancel')}>取消</Button>
        <Button size="sm" type="submit" disabled={busy || !globalThis.crypto?.subtle || !data.publicKey}>保存连接</Button>
      </div>
    </form>}
    {notice && <p role="status" className="mt-1 text-xs">{notice}</p>}
  </section>;
}
