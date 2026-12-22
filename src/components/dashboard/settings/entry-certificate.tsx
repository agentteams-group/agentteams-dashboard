'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { BookOpen, ChevronRight, Copy, Download, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { QRCodeSVG } from 'qrcode.react';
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
  rootCertificate?: string;
  rootFingerprint?: string;
}

const endpoint = apiUrl('/api/agentteams/admin/entry-tls');

export function NetworkGuide() {
  return <nav aria-label="网络配置指南" className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
    <span className="flex items-center gap-2"><BookOpen className="size-4" />配置指南</span>
    {[['lan', '局域网'], ['tunnel', '公网访问'], ['kubernetes', 'Kubernetes']].map(([id, label]) =>
      <a key={id} href={'https://agentteams.cloud/docs/network/#' + id} target="_blank" rel="noopener noreferrer"
        className="text-emerald-700 dark:text-emerald-400 underline-offset-4 hover:underline">{label}<span aria-hidden="true"> ↗</span></a>)}
  </nav>;
}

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
  const [editing, setEditing] = useState(false);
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
        if (response.status === 404) { setActive({ port: '' }); return; }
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
    const reminder = selfSign && active?.rootCertificate
      ? '已信任本机根证书的设备只需更新连接地址。' : '请在各设备上重新核对地址和证书。';
    if (!target || busy || (active?.ip && !window.confirm(`为 ${target} 替换当前证书？${reminder}`))) return;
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
      setGenerate(!current.ip || !!current.generated);
      setEditing(false);
    } catch {
      setError('更新结果未确认，请重新打开设置核对证书指纹。');
    } finally {
      form.querySelectorAll<HTMLInputElement>('input[type=file]').forEach(input => { input.value = ''; });
      setBusy(false);
    }
  }

  if (!active) return error ? <p role="alert">{error}</p> : null;
  if (!active.port) return null;
  const hostIP = active.ip && literalIP(active.ip);
  const entry = hostIP && 'https://' + (hostIP.includes(':') ? '[' + hostIP + ']' : hostIP)
    + (active.port === '443' ? '' : ':' + active.port);
  const root = active.generated && window.isSecureContext && active.rootFingerprint;
  const qrValue = root && /^[0-9A-F]{64}$/.test(root) ? entry + '#at-ca-sha256=' + root : entry || '';
  const valid = !!entry && !!active.expires && Date.parse(active.expires) > Date.now();
  const expanded = editing || !valid;
  const trustedRoot = active.generated && window.isSecureContext && active.rootCertificate;
  function toggleEditor() {
    setEditing(!editing);
    setIP(accessIP || active?.ip || '');
    setGenerate(!active?.ip || !!active.generated);
    setError('');
  }

  return <form onSubmit={save} className="space-y-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <h2 className="text-xl font-semibold">局域网连接</h2>
        {valid ? <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500/10 px-2 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
          <span className="size-2 rounded-full bg-emerald-500" />已启用
        </span> : entry && <span className="text-destructive">证书已过期或有效期未知</span>}
      </div>
      {valid && window.isSecureContext && <Button type="button" variant="outline" disabled={busy}
        aria-expanded={editing} onClick={toggleEditor}>
        {!editing && <Pencil className="size-4" />}{editing ? '取消修改' : '修改配置'}
      </Button>}
    </div>
    <p className="text-sm leading-relaxed text-muted-foreground">同一局域网内，Web 和 App 可通过部署主机的 IP 连接 AgentTeams。</p>
    {entry && <div className="flex flex-col gap-5 rounded-xl border bg-card p-5 sm:flex-row sm:items-center sm:p-6">
      <div className="min-w-0 flex-1">
        <p className="text-muted-foreground">访问地址</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-2">
          <p className="select-all break-all font-mono text-base font-semibold sm:text-xl">{entry}</p>
          <Button type="button" variant="ghost" size="sm" className="bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 hover:text-emerald-800 dark:text-emerald-400"
            onClick={async () => {
              try { await navigator.clipboard.writeText(entry); toast.success('已复制访问地址'); }
              catch { toast.error('无法复制，请手动选中访问地址复制'); }
            }}><Copy className="size-4" />复制地址</Button>
        </div>
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
          <dt className="text-muted-foreground">证书类型</dt><dd>{active.generated ? '本地自签' : '上传证书'}</dd>
          <dt className="text-muted-foreground">有效期至</dt><dd>{active.expires ? new Date(active.expires).toLocaleDateString('zh-CN', {dateStyle:'long'}) : '未知'}</dd>
        </dl>
        <div className="mt-5 flex flex-wrap items-start gap-x-6 gap-y-2">
          {trustedRoot && <a className="inline-flex items-center gap-2 font-medium text-emerald-700 dark:text-emerald-400 hover:underline" download="AgentTeams-Root-CA.crt"
            href={'data:application/x-pem-file;charset=utf-8,' + encodeURIComponent(trustedRoot)}><Download className="size-4" />下载根证书</a>}
          <details className="group/cert min-w-0 open:basis-full">
            <summary className="flex w-fit cursor-pointer list-none items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400 [&::-webkit-details-marker]:hidden">证书详情<ChevronRight className="size-4 group-open/cert:rotate-90" /></summary>
            <div className="mt-2 space-y-2 break-all text-xs leading-relaxed">
              <p>SHA-256 指纹 {active.fingerprint}</p>
              {active.certificate && <a className="underline" download={active.ip + '.crt'}
                href={'data:application/x-pem-file;charset=utf-8,' + encodeURIComponent(active.certificate)}>下载公开证书</a>}
              {trustedRoot && <>
                <p>核对根证书指纹 · SHA-256 {active.rootFingerprint}</p>
                <p>仅在可信设备上安装。请先与部署主机核对指纹，信任根证书会影响设备上的其他连接。</p>
              </>}
            </div>
          </details>
        </div>
      </div>
      {valid && <figure className="flex flex-col items-center border-t pt-4 text-center sm:w-1/3 sm:border-t-0 sm:border-l sm:pt-0">
        <QRCodeSVG value={qrValue} role="img" aria-label={'扫码填入 ' + entry} size={160} marginSize={4} level="M" />
        <figcaption className="mt-1 text-muted-foreground">{qrValue === entry ? 'App 扫码填入地址' : 'App 扫码核对证书'}</figcaption>
      </figure>}
    </div>}
    {active.ip && <div className="space-y-1 text-xs" aria-live="polite">
      {target && (covered ? expanded && <p>当前证书已覆盖 {target}</p> :
        <p className="text-amber-700 dark:text-amber-400">当前证书未覆盖 {target}。{active.generated ? '请重新自签。' : '请上传新证书。'}</p>)}
    </div>}
    {window.isSecureContext ? expanded && <fieldset disabled={busy} className="max-w-xl space-y-4 rounded-xl border p-5 [&_input]:accent-emerald-600">
      <div>
        <div className="flex items-center justify-between">
          <label htmlFor="lan-entry-ip">本机局域网 IP</label>
          <span className="text-xs text-muted-foreground">HTTPS 端口 {active.port}</span>
        </div>
        <Input id="lan-entry-ip" required placeholder="请输入部署主机的局域网 IP" value={ip} onChange={event => setIP(event.target.value)} />
      </div>
      {ip && !target && <p role="alert">请填写单个 IP 地址，不含端口或网段。</p>}
      {!uploadOnly && <div className="flex gap-4">
        <label><input type="radio" name="source" checked={generate} onChange={() => setGenerate(true)} /> 本地自签</label>
        <label><input type="radio" name="source" checked={!generate} onChange={() => setGenerate(false)} /> 上传证书</label>
      </div>}
      {selfSign ? <p className="text-xs text-muted-foreground">服务器证书有效期 3 个月。设备首次信任本机根证书后，换 IP 重新签发只需更新地址。</p> :
        <>
          <label className="block">完整证书链（PEM，须包含该 IP）<Input required type="file" name="certificate" /></label>
          <label className="block">未加密的私钥（PEM）<Input required type="file" name="key" /></label>
        </>}
      <Button type="submit" disabled={!target}>{busy ? '正在保存…' : selfSign
        ? (active.generated ? '重新自签并启用' : '生成并启用证书') : '上传并启用证书'}</Button>
    </fieldset> : <p className="break-all">
      此 HTTP 页面只读。请在部署主机上打开 http://127.0.0.1{window.location.port && ':' + window.location.port}{apiUrl('/')}，
      或使用可信 HTTPS 入口，进入「设置 → 连接」，填写部署主机的局域网 IP，
      {active.generated ? '点击「修改配置」后重新自签并启用。' : '在此管理证书。'}
    </p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </form>;
}
