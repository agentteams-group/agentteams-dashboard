'use client';

import { createContext, useContext, useEffect, useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LockKeyhole } from 'lucide-react';
import { subscriptionLink, subscriptionProvider } from '@/lib/native-subscriptions';
import { NativeActions } from './native-actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiUrl } from '@/lib/api-base';
import { useMatrixStore } from '@/lib/matrix-store';
import type { MatrixEvent } from '@/lib/matrix-api';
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

type Receipt = { target: string; label: string; time: number };
export const SecureReceipts = createContext<ReadonlyMap<string,Receipt>>(new Map());

export function secureReceipts(events: MatrixEvent[], manager?: string, user?: string | null) {
  const receipts = new Map<string,Receipt>();
  const hidden = new Set<string>();
  if (!manager || !user || user === manager) return { receipts, hidden };
  const cards = new Map<string,string>();
  for (const event of events) {
    const c = event.content;
    if (event.sender !== manager || event.type !== 'm.room.message' || c.msgtype !== 'm.text' ||
        typeof c.body !== 'string' || c['org.agentteams.answer_preview'] || c['org.agentteams.progress_only'] ||
        c['org.agentteams.approval'] || c.formatted_body?.trimStart().startsWith('<mx-reply>') ||
        (c['m.relates_to'] as {rel_type?: string})?.rel_type === 'm.thread') continue;
    const card = secureInputMessage(c.body);
    if (card) cards.set(event.event_id,card.id);
  }
  if (!cards.size) return { receipts, hidden };
  const ids = new Set(cards.values());
  for (const event of events) {
    const c = event.content;
    if (event.sender !== user || event.type !== 'm.room.message' || c.msgtype !== 'm.text' || typeof c.body !== 'string') continue;
    const mentions = (c['m.mentions'] as { user_ids?: string[] })?.user_ids;
    if (mentions?.length !== 1 || mentions[0] !== manager) continue;
    const ref = c['m.relates_to'] as { rel_type?: string; event_id: string } | undefined;
    const id = ref ? ref.rel_type === 'm.reference' && cards.get(ref.event_id) :
      c['org.agentteams.secure_input_receipt'] ?? /^secure-input-([a-f0-9]{32})-receipt$/.exec(String(event.unsigned?.transaction_id))?.[1];
    if (typeof id !== 'string' || !ids.has(id)) continue;
    const body = c.body.replace(/^@[^\s]+\s+/, '');
    const match = /^安全输入 · ([A-Za-z0-9_.-]{1,128}(?: · [A-Za-z0-9_.-]{1,128})?) · (已保存，请验证连接。|已取消。|(?:目标已变化，请重新发起。|连接已变化，请重新发起。|同名连接已存在。)凭证未保存。)$/.exec(body);
    if (!match) continue;
    const label = match[2].startsWith('已保存') ? '你已提交' : match[2] === '已取消。' ? '你已取消' : '未保存';
    receipts.set(id,{ target:match[1], label, time:event.origin_server_ts });
    hidden.add(event.event_id);
  }
  return { receipts, hidden };
}

type Card = {
  id: string; recipient: string; name: string; target?: string; endpoint: string; publicKey?: string; provider?: string;
  field?: string; credentialType?: 'bearer' | 'api-key' | 'basic';
  display?: {
    title?: string; description?: string; label?: string; placeholder?: string; submitLabel?: string;
  };
  verificationURL?: string;
  status: 'verification_required' | 'pending' | 'processing' | 'saved' | 'failed' | 'region_unavailable' | 'conflict' | 'cancelled';
};

function validBinding(card: Card) {
  const { provider, field, name, endpoint, target } = card;
  if (subscriptionProvider(provider)) {
    return !field && name === target && endpoint === 'native://' + provider + '/' + name;
  }
  if (endpoint.startsWith('native://')) return false;
  if (!['agent-env', 'mcp-header', 'model-key'].includes(provider ?? '')) return true;
  if (!field || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(name) || target !== name + ' · ' + field) return false;
  if (provider === 'agent-env') return /^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(field) && endpoint === 'agent-env://' + name + '/' + field;
  if (provider === 'model-key') {
    if (field !== 'apiKey') return false;
    const prefix = 'model://' + name + '/';
    if (endpoint.startsWith(prefix)) return /^[A-Za-z0-9_.-]{1,128}$/.test(endpoint.slice(prefix.length));
  } else if (!/^[A-Za-z0-9_.-]{1,128}$/.test(field)) return false;
  try {
    const url = new URL(endpoint);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash;
  } catch { return false; }
}

class TemporaryCardError extends Error {}

const results = {
  saved: '已保存，待验证', cancelled: '已取消', processing: '正在保存…',
  verification_required: '要求验证账号。请完成验证后重新申请登录。如链接失效，请重新申请。',
  region_unavailable: '当前地区无法使用此服务。',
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

export function SecureInputCard({ id, onReply, expected }: { expected?: { provider: string; name: string }; id: string; onReply: (_message: string) => AnswerSendResult }) {
  const token = useMatrixStore(state => state.accessToken);
  const user = useMatrixStore(state => state.userId);
  const client = useQueryClient();
  const receipt = useContext(SecureReceipts).get(id);
  const summary = receipt && <div className="text-xs text-muted-foreground">
    <bdi>{receipt.target}</bdi> · {receipt.label} {new Date(receipt.time).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})}
  </div>;
  const privacyNoteId = useId();
  const queryKey = ['secure-input', user, id, expected?.provider, expected?.name];
  const [nativeBusy, setNativeBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [challenge, setChallenge] = useState<{ id: string; user: string; href: string }>();
  const [notice, setNotice] = useState('');
  async function request(action = '', body?: string): Promise<Card> {
    const res = await fetch(apiUrl('/api/agentteams/secure-inputs/' + id + action), {
      method: action ? 'POST' : 'GET', cache: 'no-store', redirect: 'error',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body,
    });
    if (res.status === 410) throw new Error('申请已过期，请让平台助手重新发起。');
    if (res.status === 403) throw new Error('当前账号无权填写。');
    if (res.status >= 500) throw new TemporaryCardError('暂时无法读取安全申请，稍后自动重试。');
    if (!res.ok) throw new Error('暂时无法读取安全申请，请检查登录和服务版本。');
    const data: Card = await res.json();
    if (data.id !== id || data.recipient !== user || !data.endpoint || !data.name || !validBinding(data) ||
        (expected && (data.provider !== expected.provider || data.name !== expected.name))) {
      throw new Error('当前账号无权填写。');
    }
    return data;
  }
  const { data, error, refetch } = useQuery({
    queryKey, queryFn: () => request(), enabled: !!token && !!user, retry: false, gcTime: 0,
    refetchOnWindowFocus: query => !subscriptionProvider(query.state.data?.provider)?.deviceLogin,
    refetchInterval: query => {
      const { data, error } = query.state;
      if (!data || !['pending', 'processing'].includes(data.status)) return false;
      if (!error) return 5000;
      return subscriptionProvider(data.provider)?.deviceLogin && (error instanceof TemporaryCardError || error instanceof TypeError) ? 5000 : false;
    },
  });

  const waitingForDevice = !!token && !!user && data?.status === 'pending' && subscriptionProvider(data.provider)?.deviceLogin &&
    (!error || error instanceof TemporaryCardError || error instanceof TypeError);
  useEffect(() => {
    if (!waitingForDevice) return;
    // The controller settles the original card even if this page was closed.
    // The regular five-second query continues while the login is pending.
    const refresh = () => {
      if (document.visibilityState === 'visible') void refetch({ cancelRefetch: false });
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [waitingForDevice, refetch]);

  async function finish(action: 'submit' | 'cancel', secret = '') {
    if (!data || busy || nativeBusy) return;
    setBusy(true);
    setNotice('');
    try {
      let body = '{}';
      if (action === 'submit') {
        if (!data.publicKey || !globalThis.crypto?.subtle) return;
        body = JSON.stringify(await seal(id, data.publicKey, secret));
      }
      const { verificationURL, ...result } = await request('/' + action, body);
      const adapter = subscriptionProvider(result.provider);
      if (result.status === 'verification_required' && adapter && user) {
        const href = subscriptionLink(adapter, 'verification', verificationURL);
        if (href) setChallenge({ id, user, href });
      }
      client.setQueryData(queryKey, result);
      const conflict = result.field ? '目标已变化，请重新发起。' : result.provider === 'mcp' ? '连接已变化，请重新发起。' : '同名连接已存在。';
      const receipt = '安全输入 · ' + (result.field ? result.target : result.name) + ' · ' +
        (result.status === 'saved' ? '已保存，请验证连接。' : result.status === 'cancelled' ? '已取消。' :
          result.status === 'verification_required' ? '需要本人完成 ' + (adapter?.account || '账号') + ' 验证。' :
          result.status === 'conflict' ? conflict + '凭证未保存。' : '未完成，请检查配置。');
      if (await Promise.resolve(onReply(receipt)).catch(() => false) !== true) {
        setNotice('未能通知平台助手，请在会话中告知处理结果。');
      }
    } catch {
      setNotice(action === 'cancel' ? '未确认取消，请检查登录状态后重试。' : '未确认提交结果，已重新查询。请勿在聊天中粘贴密钥。');
      await refetch();
    } finally {
      setBusy(false);
    }
  }

  if (!token || !user) return <span>请先登录会话。</span>;
  if (error && receipt && error.message.startsWith('申请已过期')) return <div role="status">安全输入{summary}</div>;
  if (error) return <div className="text-xs text-muted-foreground" role="status">{error.message}
    <button className="ml-2 underline" onClick={() => void refetch()}>刷新</button></div>;
  if (!data) return <span role="status">正在读取安全申请…</span>;
  const display = data.display;
  const native = subscriptionProvider(data.provider);
  const label = display?.label || '凭证';
  const isMCPUpdate = data.provider === 'mcp';
  const preserveValue = (isMCPUpdate && data.credentialType === 'basic') || data.provider === 'agent-env' || data.provider === 'mcp-header';
  const purpose = display?.description?.trim() || defaultPurpose.get(data.provider ?? '') || '用于授权此连接。';
  return <section className={native ? 'w-full max-w-lg space-y-3 rounded-xl border bg-background p-4 text-sm wrap-anywhere' : 'w-fit max-w-full rounded-xl border bg-background px-3 py-2 text-sm wrap-anywhere'}>
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
      <span className="flex min-w-0 items-center gap-1.5">
        <LockKeyhole className="size-4 shrink-0" aria-hidden />
        <bdi>{display?.title || '安全输入'}</bdi>
      </span>
      {data.status !== 'pending' && <span role="status" className="text-xs text-muted-foreground">
        {native?.deviceLogin && data.status === 'saved' ? <><bdi>{data.name}</bdi> · 已完成授权</> :
          data.field && data.status === 'conflict' ? '目标已变化，请重新发起。' : isMCPUpdate && data.status === 'conflict' ? '连接已变化，请重新发起。' :
          native && data.status === 'verification_required' ? native.account + ' ' + results[data.status] :
          native?.regionNotice && data.status === 'region_unavailable' ? native.regionNotice : results[data.status]}
      </span>}
    </div>
    {native && data.status === 'verification_required' && challenge?.id === id && challenge.user === user &&
      <a className="block text-sm underline" href={challenge.href} target="_blank" rel="noopener noreferrer">前往 {native.account} 验证账号 ↗</a>}
    {data.status !== 'pending' && summary}
    {data.status === 'pending' && <form className={native ? 'space-y-3' : 'mt-2 w-80 max-w-full space-y-2'}
      onSubmit={event => {
        event.preventDefault();
        const form = event.currentTarget;
        const value = String(new FormData(form).get('credential') ?? '');
        const secret = preserveValue ? value : value.trim();
        form.reset();
        if (secret) void finish('submit', secret);
      }}>
      {(!native || !signedIn) && <p><bdi>{purpose}</bdi></p>}
      <div className="text-xs text-muted-foreground">
        <div>目标 · <bdi>{data.target || data.name}</bdi></div>
        {!native && data.provider !== 'agent-env' && <div dir="ltr" className="break-all">{data.endpoint}</div>}
        {native && <NativeActions key={id} sealCallback={data.publicKey ? value => seal(id, data.publicKey!, value) : undefined} onBusy={setNativeBusy} onAuthenticated={authenticated => {
          setSignedIn(authenticated);
          if (native.deviceLogin && authenticated) void refetch();
          void client.invalidateQueries({ queryKey: ['native-status', user, data.provider, data.name] });
        }} adapter={native} disabled={busy} id={id} token={token} />}
      </div>
      {(native?.deviceLogin || native?.linkLogin || native?.browserLogin) && !signedIn && <Button type="button" variant="outline" disabled={busy || nativeBusy} onClick={() => void finish('cancel')}>取消</Button>}
      {!native?.deviceLogin && !native?.linkLogin && !native?.browserLogin && (!native || !signedIn) && <>
      {globalThis.crypto?.subtle && data.publicKey ?
        <>
          <label className="flex flex-col gap-1 text-xs">
            <bdi>{label}</bdi>
            <Input type="password" name="credential" placeholder={display?.placeholder || (native ? '粘贴一次性授权码' : '请输入凭证')} autoComplete="off"
              aria-describedby={privacyNoteId} required maxLength={4096} disabled={busy || nativeBusy} className="h-8" />
          </label>
          <p id={privacyNoteId} className="text-xs text-muted-foreground">凭证加密提交，不会发到聊天，也不会作为模型输入。</p>
        </> : <>
          {!globalThis.crypto?.subtle && <p role="alert">{globalThis.isSecureContext === false
            ? '当前连接不是安全上下文，请使用 HTTPS 或本机地址打开。'
            : '当前浏览器不支持凭证加密，请使用支持 Web Crypto 的浏览器。'}</p>}
          {!data.publicKey && <p role="alert">申请缺少加密公钥，请让平台助手重新发起。</p>}
        </>}
      <div className="flex items-center justify-end gap-2">
        <Button type="button" size="sm" variant="outline" disabled={busy || nativeBusy} onClick={() => void finish('cancel')}>取消</Button>
        <Button size="sm" type="submit" disabled={busy || nativeBusy || !globalThis.crypto?.subtle || !data.publicKey}
          className="h-auto max-w-[45%] whitespace-normal py-1.5 sm:min-h-8">
          <bdi>{display?.submitLabel || '确认提交'}</bdi>
        </Button>
      </div>
      </>}
    </form>}
    {notice && <p role="status" className="mt-1 text-xs">{notice}</p>}
  </section>;
}
