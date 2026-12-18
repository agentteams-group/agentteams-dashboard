'use client';

import { createContext, useId, useState } from 'react';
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

// Runtimes can include progress before the reference and welcome copy after it.
export function secureInputMessage(text: string) {
  const lines = text.trim().split(/\r?\n/);
  const indices = lines.flatMap((line, index) => line === line.trim() && secureInputId(line) ? [index] : []);
  if (indices.length !== 1) return;
  const index = indices[0];
  const before = lines.slice(0, index).join('\n').trim();
  if (index > 0 && (lines[index - 1].trim() || lines[index + 1]?.trim() ||
      before.startsWith('>') || /^\s*(?:```|~~~)/m.test(before))) return;
  return { id: secureInputId(lines[index])!, before, after: lines.slice(index + 1).join('\n').trim() };
}

type Card = {
  id: string; recipient: string; name: string; target?: string; endpoint: string; publicKey?: string; provider?: string;
  credentialType?: 'bearer' | 'api-key' | 'basic';
  display?: {
    title?: string; description?: string; label?: string; placeholder?: string; submitLabel?: string;
  };
  status: 'pending' | 'processing' | 'saved' | 'failed' | 'conflict' | 'cancelled';
};

const results = {
  saved: '已保存，待验证', cancelled: '已取消', processing: '正在保存…',
  failed: '未完成，请检查处理结果', conflict: '同名资源已存在，未覆盖',
};

const defaultPurpose = new Map([
  ['github', '用于授权 GitHub 连接。'],
  ['openai', '用于配置模型连接。'],
  ['bailian', '用于配置模型连接。'],
  ['mcp', '用于更新此 MCP 连接的后端认证。'],
]);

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
  const privacyNoteId = useId();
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
    if (data.id !== id || data.recipient !== user || !data.endpoint || !data.name) {
      throw new Error('当前账号无权填写。');
    }
    return data;
  }
  const { data, error, refetch } = useQuery({
    queryKey, queryFn: () => request(), enabled: !!token && !!user, retry: false, gcTime: 0,
    refetchInterval: query => ['pending', 'processing'].includes(query.state.data?.status ?? '') && !query.state.error ? 5000 : false,
  });

  async function finish(action: 'submit' | 'cancel', secret = '') {
    if (!data || busy) return;
    setBusy(true);
    setNotice('');
    try {
      let body = '{}';
      if (action === 'submit') {
        if (!data.publicKey || !globalThis.crypto?.subtle) return;
        body = JSON.stringify(await seal(id, data.publicKey, secret));
      }
      const result = await request('/' + action, body);
      client.setQueryData(queryKey, result);
      const conflict = result.provider === 'mcp' ? '连接已变化，请重新发起。' : '同名连接已存在。';
      const receipt = '安全输入 · ' + result.name + ' · ' +
        (result.status === 'saved' ? '已保存，请验证连接。' : result.status === 'cancelled' ? '已取消。' :
          result.status === 'conflict' ? conflict + '凭证未保存。' : '未完成，请检查配置。');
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
  const display = data.display;
  const label = display?.label || '凭证';
  const isMCPUpdate = data.provider === 'mcp';
  const isPassword = isMCPUpdate && data.credentialType === 'basic';
  const purpose = display?.description?.trim() || defaultPurpose.get(data.provider ?? '') || '用于授权此连接。';
  return <section className="w-fit max-w-full rounded-xl border bg-background px-3 py-2 text-sm wrap-anywhere">
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
      <span className="flex min-w-0 items-center gap-1.5">
        <LockKeyhole className="size-4 shrink-0" aria-hidden />
        <bdi>{display?.title || '安全输入'}</bdi>
      </span>
      {data.status !== 'pending' && <span role="status" className="text-xs text-muted-foreground">
        {isMCPUpdate && data.status === 'conflict' ? '连接已变化，请重新发起。' : results[data.status]}
      </span>}
    </div>
    {data.status === 'pending' && <form className="mt-2 w-80 max-w-full space-y-2"
      onSubmit={event => {
        event.preventDefault();
        const form = event.currentTarget;
        const value = String(new FormData(form).get('credential') ?? '');
        const secret = isPassword ? value : value.trim();
        form.reset();
        if (secret) void finish('submit', secret);
      }}>
      <p><bdi>{purpose}</bdi></p>
      <div className="text-xs text-muted-foreground">
        <div>目标 · <bdi>{data.target || data.name}</bdi></div>
        <div dir="ltr" className="break-all">{data.endpoint}</div>
      </div>
      {globalThis.crypto?.subtle && data.publicKey ?
        <>
          <label className="flex flex-col gap-1 text-xs">
            <bdi>{label}</bdi>
            <Input type="password" name="credential" placeholder={display?.placeholder || '请输入凭证'} autoComplete="off"
              aria-describedby={privacyNoteId} required maxLength={4096} disabled={busy} className="h-8" />
          </label>
          <p id={privacyNoteId} className="text-xs text-muted-foreground">凭证加密提交，不会发到聊天，也不会作为模型输入。</p>
        </> : <>
          {!globalThis.crypto?.subtle && <p role="alert">{globalThis.isSecureContext === false
            ? '当前连接不是安全上下文，请使用 HTTPS 或本机地址打开。'
            : '当前浏览器不支持凭证加密，请使用支持 Web Crypto 的浏览器。'}</p>}
          {!data.publicKey && <p role="alert">申请缺少加密公钥，请让平台助手重新发起。</p>}
        </>}
      <div className="flex items-center justify-end gap-2">
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void finish('cancel')}>取消</Button>
        <Button size="sm" type="submit" disabled={busy || !globalThis.crypto?.subtle || !data.publicKey}
          className="h-auto max-w-[45%] whitespace-normal py-1.5 sm:min-h-8">
          <bdi>{display?.submitLabel || '确认提交'}</bdi>
        </Button>
      </div>
    </form>}
    {notice && <p role="status" className="mt-1 text-xs">{notice}</p>}
  </section>;
}
