'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { apiUrl } from '@/lib/api-base';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface Certificate {
  port: string;
  ip?: string;
  generated?: boolean;
  ips?: string[];
  expires?: string;
  certificate?: string;
  fingerprint?: string;
}

const endpoint = apiUrl('/api/agentteams/admin/entry-tls');

function literalIP(value: string) {
  const ip = value.trim().replace(/^\[(.*)\]$/, '$1');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip) && ip.split('.').every(n => String(Number(n)) === n && Number(n) < 256)) return ip;
  if (ip.includes(':') && /^[a-f\d:.]+$/i.test(ip)) {
    try { return new URL(`http://[${ip}]`).hostname.slice(1, -1); } catch { return ''; }
  }
  return '';
}

export function EntryCertificate() {
  const [active, setActive] = useState<Certificate>();
  const [ip, setIP] = useState('');
  const [generate, setGenerate] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const host = typeof window === 'undefined' ? '' : literalIP(window.location.hostname);
  const accessIP = host === '::1' || host.startsWith('127.') ? '' : host;
  const target = literalIP(ip);
  const covered = active?.ips?.includes(target);
  const uploadOnly = !!active?.ip && !active.generated && !covered;
  const selfSign = generate && !uploadOnly;

  useEffect(() => {
    const controller = new AbortController();
    fetch(endpoint, { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        if (response.status === 404) return;
        if (!response.ok) throw new Error();
        const current: Certificate = await response.json();
        setActive(current);
        setIP(accessIP || current.ip || '');
        setGenerate(!current.ip || !!current.generated);
      }).catch(() => {
        if (!controller.signal.aborted) setError('无法读取 HTTPS 入口配置');
      });
    return () => controller.abort();
  }, [accessIP]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!target || busy || (active?.ip && !window.confirm(`为 ${target} 替换当前证书？请在各设备上重新核对证书信任。地址变更时，请同步更新浏览器书签和客户端地址。`))) return;
    const form = event.currentTarget;
    const files = new FormData(form);
    setError('');
    setBusy(true);
    try {
      const config = { ip: target, generate: selfSign };
      let body;
      if (selfSign) {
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
        setError(response.status === 400 ? '请检查 IP、有效期、PEM 证书链和匹配的私钥。' : '未能更新证书，请核对服务状态。');
        return;
      }
      const current: Certificate = await response.json();
      setActive(current);
      setIP(current.ip ?? '');
    } catch {
      setError('更新结果未确认，请重新打开设置核对证书指纹。');
    } finally {
      form.querySelectorAll<HTMLInputElement>('input[type=file]').forEach(input => { input.value = ''; });
      setBusy(false);
    }
  }

  if (!active) return error ? <p role="alert">{error}</p> : null;
  return <form onSubmit={save} className="space-y-3 rounded-lg border p-4 text-sm">
    <h3 className="font-medium">局域网连接</h3>
    <p className="text-xs text-muted-foreground">“本机”指部署 AgentTeams 的主机。请填写它的局域网 IP，不含协议和端口。HTTPS 端口为 {active.port}，原 HTTP 入口继续保留。</p>
    {active.ip && active.expires && <div role="status" className="space-y-1 break-all rounded-md bg-muted p-3 text-xs">
      <p>当前入口 https://{active.ip.includes(':') ? `[${active.ip}]` : active.ip}{active.port === '443' ? '' : `:${active.port}`}</p>
      <p>证书来源 {active.generated ? '本地自签' : '上传证书'}</p>
      <p>到期日期 {new Date(active.expires).toLocaleDateString()}</p>
      <p>SHA-256 指纹 {active.fingerprint}</p>
      {active.certificate && <a className="underline" download={active.ip + '.crt'}
        href={'data:application/x-pem-file;charset=utf-8,' + encodeURIComponent(active.certificate)}>下载公开证书</a>}
    </div>}
    {active.ip && <div className="space-y-1 text-xs" aria-live="polite">
      <p>{accessIP ? `地址栏中的入口 IP 为 ${accessIP}` : '当前使用回环地址或域名，请核对部署主机的局域网 IP。'}</p>
      {target && (covered ? <p>当前证书已覆盖 {target}</p> :
        <p className="text-amber-700 dark:text-amber-400">当前证书未覆盖 {target}。{active.generated ? '请重新自签并核对新证书指纹。' : '请上传包含该 IP 的新证书。'}</p>)}
    </div>}
    {window.isSecureContext ? <fieldset disabled={busy} className="space-y-3">
      <label className="block">本机局域网 IP<Input required placeholder="192.168.1.20" value={ip} onChange={event => setIP(event.target.value)} /></label>
      {ip && !target && <p role="alert">请填写单个 IP 地址，不含端口或网段。</p>}
      {!uploadOnly && <div className="flex gap-4">
        <label><input type="radio" name="source" checked={generate} onChange={() => setGenerate(true)} /> 本地自签</label>
        <label><input type="radio" name="source" checked={!generate} onChange={() => setGenerate(false)} /> 上传证书</label>
      </div>}
      {selfSign ? <p className="text-xs text-muted-foreground">自签证书有效期三个月。请在每台设备上确认浏览器或客户端信任此证书。Android 客户端仅信任系统根证书。无法信任时，建议改用受信任的域名入口。</p> :
        <>
          <label className="block">完整证书链（PEM，须包含该 IP）<Input required type="file" name="certificate" /></label>
          <label className="block">未加密的私钥（PEM）<Input required type="file" name="key" /></label>
        </>}
      <Button type="submit" disabled={!target}>{busy ? '正在保存…' : selfSign
        ? (active.generated ? '重新自签并启用' : '生成并启用证书') : '上传并启用证书'}</Button>
    </fieldset> : <p>请在部署主机上通过回环地址打开设置，或使用受信任的 HTTPS 入口管理证书。</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </form>;
}
