'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiUrl } from '@/lib/api-base';
import { useMatrixStore } from '@/lib/matrix-store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { ConfirmationCard } from './sections/chat/confirmation-card';

type Pending = {
  id: string; worker: string; field: string; host: string;
  method: string; path: string; expiresAt: number;
};
type Policy = { version: string; hosts: Record<string, string[]> };
type Decision = 'once' | 'always' | 'deny';
const endpoint = '/api/agentteams/credential-approvals';

async function request<T>(token: string, query = '', body?: object): Promise<T> {
  const result = await fetch(apiUrl(endpoint + query), {
    method: body ? 'POST' : 'GET', redirect: 'error', cache: 'no-store',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!result.ok) throw new Error(String(result.status));
  return result.json();
}

// Fetch identifiers from the Controller only. Model text and Matrix events
// must never become executable grant requests.
export function CredentialApprovals() {
  const token = useMatrixStore(s => s.accessToken);
  const session = useMatrixStore(s => s.historySession);
  const cache = useQueryClient();
  const pending = useQuery({
    queryKey: ['credential-approvals', session],
    enabled: !!token, gcTime: 0, retry: false,
    refetchInterval: query => ['401', '403', '404'].includes(query.state.error?.message ?? '') ? false : 2000,
    queryFn: () => request<Pending[]>(token!),
  });
  const item = pending.data?.[0];
  if (!token || !item || pending.isError) return null;

  async function decide(decision: Decision) {
    if (!item || useMatrixStore.getState().historySession !== session) return false;
    try {
      const receipt = await request<{ id: string; status: string }>(token!, '', { id: item.id, decision });
      if (receipt.id !== item.id || receipt.status !== decision) return false;
      await cache.invalidateQueries({ queryKey: ['credential-hosts', session, item.worker] });
      return true;
    } finally {
      void pending.refetch();
    }
  }
  return (
    <Dialog open>
      <DialogContent showCloseButton={false} onEscapeKeyDown={e => e.preventDefault()} onInteractOutside={e => e.preventDefault()}>
        <DialogTitle>敏感凭证使用申请</DialogTitle>
        <DialogDescription>仅当你信任该域名的服务时才允许发送。超时会自动拒绝。</DialogDescription>
        <ConfirmationCard key={item.id} payload={{
          toolName: item.worker, severity: 'HIGH', requestId: item.id,
          parameters: [item.field, 'https://' + item.host, item.method + ' ' + item.path].join('\n'),
          expiresAt: item.expiresAt, approveReply: 'once', rejectReply: 'deny',
          riskDetails: '该服务器将收到真实凭证。长期授权适用于此 Worker 的同名变量，可在环境变量中撤销。',
        }} onApprove={() => decide('once')} onReject={() => decide('deny')} onAlways={() => decide('always')} />
      </DialogContent>
    </Dialog>
  );
}

export function CredentialHosts({ worker, fields }: { worker: string; fields: string[] }) {
  const token = useMatrixStore(s => s.accessToken);
  const session = useMatrixStore(s => s.historySession);
  const names = fields.filter(name => !name.toUpperCase().endsWith('_BASE_URL'));
  const [selected, select] = useState('');
  const field = names.includes(selected) ? selected : names[0];
  const [domain, setDomain] = useState('');
  const [busy, setBusy] = useState(false);
  const policy = useQuery({
    queryKey: ['credential-hosts', session, worker],
    enabled: !!token && !!field, retry: false, gcTime: 0,
    queryFn: () => request<Policy>(token!, '?worker=' + encodeURIComponent(worker)),
  });
  if (!token || !field || policy.error?.message === '404') return null;
  if (policy.isError) return <p>无法读取授权域名，请确认已使用管理员身份登录。</p>;
  if (!policy.data) return null;
  async function save(decision: 'add' | 'remove', host: string) {
    if (busy || !policy.data || useMatrixStore.getState().historySession !== session) return;
    setBusy(true);
    try {
      const receipt = await request<{ status: string }>(token!, '', {
        worker, field, host, decision, version: policy.data.version,
      });
      if (receipt.status !== 'saved') throw new Error();
      setDomain('');
    } catch {
      toast.error('授权未保存，请核对域名和最新配置。');
    } finally {
      await policy.refetch();
      setBusy(false);
    }
  }
  const hosts = policy.data.hosts[field];
  return <div className="space-y-2 rounded-md border p-3">
    <label className="flex flex-wrap items-center gap-2">凭证授权域名
      <select className="min-w-0 max-w-full bg-background" value={field} disabled={busy}
        onChange={e => { select(e.target.value); setDomain(''); }}>
        {names.map(name => <option key={name}>{name}</option>)}
      </select>
    </label>
    <p className="text-muted-foreground">仅匹配完整 HTTPS 域名，包含全部路径。更换同名凭证后仍然有效。</p>
    {Array.isArray(hosts) && hosts.map(host => <div className="flex items-center justify-between gap-2" key={host}>
      <code className="break-all">{host}</code>
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void save('remove', host)}>撤销</Button>
    </div>)}
    <div className="flex gap-2">
      <Input aria-label="新增授权域名" placeholder="api.example.com" disabled={busy} value={domain} onChange={e => setDomain(e.target.value)} />
      <Button type="button" disabled={busy || !domain.trim()} onClick={() => void save('add', domain.trim().toLowerCase())}>添加授权</Button>
    </div>
  </div>;
}
