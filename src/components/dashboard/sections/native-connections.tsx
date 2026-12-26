'use client';

import { subscriptions } from '@/lib/native-subscriptions';
import { useState } from 'react';
import { useManagers } from '@/hooks/use-agentteams-managers';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { useMatrixStore } from '@/lib/matrix-store';
import { apiUrl } from '@/lib/api-base';
import { Button } from '@/components/ui/button';
import { SecureInputCard } from './chat/secure-input-card';

function Account({ name, kind, provider }: { provider: string; name: string; kind: 'manager' | 'worker' }) {
  const user = useMatrixStore(state => state.userId);
  const token = useMatrixStore(state => state.accessToken);
  const [id, setId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function begin() {
    setBusy(true);
    setError(false);
    try {
      if (id) {
        const previous = await fetch(apiUrl('/api/agentteams/secure-inputs/' + id + '/cancel'), {
          method: 'POST', cache: 'no-store', redirect: 'error', headers: { Authorization: 'Bearer ' + token },
        });
        if (!previous.ok && ![409, 410].includes(previous.status)) throw new Error();
        setId('');
      }
      const res = await fetch(apiUrl('/api/agentteams/secure-inputs'), {
        method: 'POST', cache: 'no-store', redirect: 'error',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipient: user, provider, name }),
      });
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (!/^[0-9a-f]{32}$/.test(data.id) || data.recipient !== user) throw new Error();
      setId(data.id);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return <div className="space-y-2">
    <div className="flex items-center justify-between gap-2 text-sm">
      <span>{kind === 'manager' ? 'Manager' : '成员'} · <bdi>{name}</bdi></span>
      <Button variant="outline" size="sm" disabled={busy || !token || !user} onClick={() => void begin()}>
        {id ? '重新申请' : '管理授权'}
      </Button>
    </div>
    {error && <p role="alert">无法发起授权，请检查管理员身份和成员状态。</p>}
    {id && <SecureInputCard key={id} id={id} onReply={() => true} />}
  </div>;
}

export function NativeConnections() {
  const managers = useManagers().data ?? [];
  const workers = useWorkers().data ?? [];
  const members = [
    ...managers.map(m => ({ ...m, kind: 'manager' as const })),
    ...workers.map(w => ({ ...w, kind: 'worker' as const })),
  ];
  return <>{subscriptions.map(subscription => {
    const matching = members.filter(m => m.runtime === subscription.runtime);
    if (!matching.length) return null;
    return <section key={subscription.runtime} className="mb-4 space-y-3 rounded-xl border bg-card p-4">
      <h3 className="font-medium">{subscription.title} · 订阅连接</h3>
      <p className="text-sm text-muted-foreground">每位成员单独授权，使用 {subscription.account} 账号的模型和额度。</p>
      {matching.map(m => <Account key={m.kind + '/' + m.name} name={m.name} kind={m.kind} provider={subscription[m.kind]} />)}
    </section>;
  })}</>;
}
