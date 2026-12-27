'use client';

import { useState } from 'react';
import { useMatrixStore } from '@/lib/matrix-store';
import { apiUrl } from '@/lib/api-base';
import { Button } from '@/components/ui/button';
import { SecureInputCard } from './chat/secure-input-card';

export function useMemberAuthorization(name: string, provider: string) {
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
  return { busy, error, id, begin, disabled: busy || !token || !user };
}

export function MemberAuthorization({ name, provider }: { provider: string; name: string }) {
  const { busy, error, id, begin, disabled } = useMemberAuthorization(name, provider);
  return <div className="space-y-3">
    {error && <p role="alert" className="text-sm text-destructive">无法发起授权，请检查管理员身份和成员状态。</p>}
    {id && <SecureInputCard key={id} id={id} expected={{ provider, name }} onReply={() => true} />}
    <Button type="button" variant={id ? 'ghost' : 'default'} className={id ? 'text-muted-foreground' : ''} size="sm" disabled={disabled} onClick={() => void begin()}>
      {busy ? '申请中…' : id ? '重新申请' : '管理授权'}
    </Button>
  </div>;
}
