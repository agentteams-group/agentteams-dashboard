'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { apiUrl } from '@/lib/api-base';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface Certificate {
  port: string;
  domain?: string;
  expires?: string;
  certificate?: string;
  fingerprint?: string;
}

const endpoint = apiUrl('/api/agentteams/admin/entry-tls');

export function EntryCertificate() {
  const [active, setActive] = useState<Certificate>();
  const [domain, setDomain] = useState('');
  const [generate, setGenerate] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetch(endpoint, { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        if (response.status === 404) return;
        if (!response.ok) throw new Error();
        const current: Certificate = await response.json();
        setActive(current);
        setDomain(current.domain ?? '');
      }).catch(() => {
        if (!controller.signal.aborted) setError('无法读取 HTTPS 入口配置');
      });
    return () => controller.abort();
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (active?.domain && !window.confirm('立即替换当前证书？使用旧证书建立的信任可能失效。'))) return;
    const form = event.currentTarget;
    const files = new FormData(form);
    setError('');
    setBusy(true);
    try {
      const config = { domain: domain.trim().toLowerCase(), generate };
      let body;
      if (generate) {
        body = JSON.stringify(config);
      } else {
        const cert = files.get('certificate');
        const key = files.get('key');
        if (!(cert instanceof File) || !(key instanceof File) || cert.size + key.size > 100 * 1024) {
          setError('请选择证书链和私钥，文件合计不能超过 100 KB。');
          return;
        }
        body = JSON.stringify({ ...config, certificate: await cert.text(), privateKey: await key.text() });
      }
      const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      if (!response.ok) {
        setError(response.status === 400 ? '请检查域名、有效期、PEM 证书链和匹配的私钥。' : '未能更新证书，请核对服务状态。');
        return;
      }
      const current: Certificate = await response.json();
      setActive(current);
      setDomain(current.domain ?? '');
    } catch {
      setError('更新结果未确认，请重新打开设置核对证书指纹。');
    } finally {
      form.querySelectorAll<HTMLInputElement>('input[type=file]').forEach(input => { input.value = ''; });
      setBusy(false);
    }
  }

  if (!active) return error ? <p role="alert">{error}</p> : null;
  return <form onSubmit={save} className="space-y-3 rounded-lg border p-4 text-sm">
    <h3 className="font-medium">对外访问 · HTTPS</h3>
    <p className="text-xs text-muted-foreground">请将域名解析到本机，确认端口 {active.port} 可达。原 HTTP 入口继续保留。</p>
    {active.domain && active.expires && <div role="status" className="space-y-1 break-all rounded-md bg-muted p-3 text-xs">
      <p>当前入口 https://{active.domain}:{active.port}</p>
      <p>到期日期 {new Date(active.expires).toLocaleDateString()}</p>
      <p>SHA-256 指纹 {active.fingerprint}</p>
      {active.certificate && <a className="underline" download={active.domain + '.crt'}
        href={'data:application/x-pem-file;charset=utf-8,' + encodeURIComponent(active.certificate)}>下载公开证书</a>}
    </div>}
    {window.isSecureContext ? <fieldset disabled={busy} className="space-y-3">
      <label className="block">访问域名<Input required placeholder="teams.example.com" value={domain} onChange={event => setDomain(event.target.value)} /></label>
      <div className="flex gap-4">
        <label><input type="radio" name="source" checked={generate} onChange={() => setGenerate(true)} /> 本地自签</label>
        <label><input type="radio" name="source" checked={!generate} onChange={() => setGenerate(false)} /> 上传证书</label>
      </div>
      {generate ? <p className="text-xs text-muted-foreground">自签证书有效期三个月。客户端需单独信任，Android 客户端仅信任系统根证书。跨设备使用建议上传受信任的证书。</p> :
        <>
          <label className="block">完整证书链（PEM）<Input required type="file" name="certificate" /></label>
          <label className="block">未加密的私钥（PEM）<Input required type="file" name="key" /></label>
        </>}
      <Button type="submit">{busy ? '正在保存…' : generate ? '生成并启用证书' : '上传并启用证书'}</Button>
    </fieldset> : <p>请通过本机地址或 HTTPS 管理证书。</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </form>;
}
