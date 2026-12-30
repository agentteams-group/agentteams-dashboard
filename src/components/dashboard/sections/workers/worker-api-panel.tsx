'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, Code2, Copy, KeyRound, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { apiUrl, extractErrorDetail } from '@/lib/api-base';

type Publication = { enabled: boolean; available?: boolean; pendingKey?: boolean; domain: string; revision: string; keys: string[]; apiKey?: string };
const confirmations = {
  disable: '关闭 API 并吊销所有调用密钥？重新开启时需使用新密钥。',
  retire: '确认所有调用方已切换至新密钥？旧密钥将失效。',
  replace: '立即替换全部密钥？使用原密钥的调用方将无法继续访问。',
};

function CopyButton({ text, title }: { text: string; title: string }) {
  const [message, setMessage] = useState('');
  return <Button variant="outline" size="sm" onClick={async () => {
    try { await navigator.clipboard.writeText(text); setMessage('已复制'); }
    catch { setMessage('请手动复制'); }
  }}><Copy className="size-3.5" />{message || title}</Button>;
}

export function WorkerApiPanel({ name }: { name: string }) {
  const [state, setState] = useState<Publication>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [python, setPython] = useState(false);
  const request = useCallback(async (action?: string, revision?: string, signal?: AbortSignal) => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(apiUrl(`/api/agentteams/workers/${encodeURIComponent(name)}/publication`), {
        cache: 'no-store', signal, ...(action && {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, revision }),
        }),
      });
      if (!res.ok) throw new Error(await extractErrorDetail(res, '无法读取 API 发布状态，请检查 Controller 版本'));
      const next = await res.json() as Publication;
      if (!signal?.aborted) setState(next);
    } catch (e) {
      if (!signal?.aborted) {
        setError(e instanceof Error ? e.message : '操作失败，请刷新');
        setState(undefined);
      }
    } finally { if (!signal?.aborted) setBusy(false); }
  }, [name]);

  useEffect(() => {
    const controller = new AbortController();
    void request(undefined, undefined, controller.signal);
    return () => controller.abort();
  }, [request]);

  function change(action: string) {
    const warning = state?.pendingKey && action === 'replace' ? undefined : confirmations[action as keyof typeof confirmations];
    if (!busy && (!warning || window.confirm(warning))) void request(action, state?.revision);
  }

  const local = state?.domain.endsWith('.localhost');
  const port = local && window.location.port ? ':' + window.location.port : '';
  const base = state ? `${local ? 'http:' : 'https:'}//${state.domain}${port}/v1` : '';
  const sample = python ? `import os
from openai import OpenAI

client = OpenAI(base_url="${base}", api_key=os.environ["WORKER_API_KEY"])
reply = client.chat.completions.create(
    model="${name}",
    messages=[{"role": "user", "content": "你好"}]
)
print(reply.choices[0].message.content)` : `curl ${local ? '--noproxy "*" ' : ''}"${base}/chat/completions" \\
  -H "Authorization: Bearer $WORKER_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"${name}","messages":[{"role":"user","content":"你好"}]}'`;

  const endpoint = base + '/chat/completions';
  const summary = 'flex cursor-pointer list-none items-center gap-2 py-3 font-medium [&::-webkit-details-marker]:hidden';
  const arrow = <ChevronDown className="size-4 text-muted-foreground group-open:rotate-180" />;

  return <section className="space-y-3 text-sm" aria-label="API 发布" aria-busy={busy}>
    <div className="flex items-center gap-2">
      <h3 className="font-semibold">API 发布</h3>
      {state && <span className={state.enabled ? 'text-emerald-600' : 'text-muted-foreground'}>
        {state.enabled ? '已开启' : '未开启'}</span>}
      <Button className="ml-auto" variant="ghost" size="sm" title="刷新" disabled={busy || !!state?.apiKey} onClick={() => request()}>
        <RefreshCw className={busy ? 'size-4 animate-spin' : 'size-4'} /><span className="sr-only">刷新</span>
      </Button>
      {state && <Button size="sm" variant={state.enabled ? 'outline' : 'default'} disabled={busy || (!state.enabled && state.available === false)}
        onClick={() => change(state.enabled ? 'disable' : 'enable')}>{state.enabled ? '关闭 API' : '开启 API'}</Button>}
    </div>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {state?.available === false && <p role="status">内部接口未就绪，请检查 Worker 和适配器。</p>}
    {state && <>
      {!state.enabled && state.available !== false && <p className="text-muted-foreground">开启后暂停自动休眠，调用消耗模型额度。</p>}
      <div className="space-y-2 rounded-lg bg-muted p-3">
        <div className="flex items-center gap-2">
          <span className="font-medium">调用地址</span>
          <span className="text-xs text-muted-foreground">{local ? '本机域名' : '自定义域名'}</span>
          <div className="ml-auto"><CopyButton key={endpoint} text={endpoint} title="复制地址" /></div>
        </div>
        <div className="flex items-baseline gap-2">
          <code className="text-xs font-semibold text-emerald-600">POST</code>
          <code className="min-w-0 select-all break-all">{endpoint}</code>
        </div>
      </div>
      {state.enabled && state.pendingKey && <div className="flex items-center justify-between gap-2 rounded-lg border p-3">
        <span>尚未生成调用密钥</span>
        <Button size="sm" disabled={busy} onClick={() => change('replace')}>生成密钥</Button>
      </div>}
      {state.enabled && state.apiKey && <div className="space-y-2 rounded-lg border p-3">
        <p className="font-medium">新密钥仅显示一次，请立即保存</p>
        <code className="block break-all select-all">{state.apiKey}</code>
        <div className="flex flex-wrap gap-2">
          <CopyButton key={state.apiKey} text={state.apiKey} title="复制密钥" />
          <Button size="sm" variant="outline" onClick={() => setState({ ...state, apiKey: undefined })}>已保存，隐藏</Button>
        </div>
      </div>}
      <div className="divide-y rounded-lg border px-3">
        {state.enabled && !state.pendingKey && <details className="group">
          <summary className={summary}>
            <KeyRound className="size-4" />密钥管理
            <span className="ml-auto text-xs font-normal text-muted-foreground">{state.keys.length === 2 ? '新旧密钥均有效' : '1 把有效'}</span>{arrow}
          </summary>
          <div className="space-y-2 pb-3">
            {state.keys.map((id, i) => <div className="flex flex-wrap gap-2" key={id}>
              <span className="text-muted-foreground">{i ? '旧密钥 ID' : '当前密钥 ID'}</span><code className="break-all">{id}</code>
            </div>)}
            <p className="text-muted-foreground">{state.keys.length === 2
              ? '请在客户端切换后吊销旧密钥。' : '轮换时保留旧密钥，直至手动吊销。'}</p>
            <div className="flex flex-wrap gap-2">
              {state.keys.length === 2
                ? <Button disabled={busy || !!state.apiKey} size="sm" variant="outline" onClick={() => change('retire')}>吊销旧密钥</Button>
                : <Button disabled={busy || !!state.apiKey} size="sm" variant="outline" onClick={() => change('rotate')}>轮换密钥</Button>}
              <Button disabled={busy} variant="ghost" size="sm" className="text-destructive" onClick={() => change('replace')}>紧急替换全部密钥</Button>
            </div>
          </div>
        </details>}
        <details className="group">
          <summary className={summary}>
            <Code2 className="size-4" />调用示例
            <span className="ml-auto text-xs font-normal text-muted-foreground">cURL / Python</span>{arrow}
          </summary>
          <div className="space-y-2 pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant={python ? 'ghost' : 'secondary'} onClick={() => setPython(false)}>cURL</Button>
              <Button size="sm" variant={python ? 'secondary' : 'ghost'} onClick={() => setPython(true)}>Python</Button>
              <CopyButton key={sample} text={sample} title="复制示例" />
            </div>
            <p className="text-xs text-muted-foreground">密钥放入 WORKER_API_KEY。仅支持独立文本会话。</p>
            <pre className="whitespace-pre-wrap break-all rounded-lg bg-muted p-3 text-xs">{sample}</pre>
          </div>
        </details>
      </div>
    </>}
  </section>;
}
