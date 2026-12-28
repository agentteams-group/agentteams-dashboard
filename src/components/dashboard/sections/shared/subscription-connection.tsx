'use client';

import { useId } from 'react';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { connectionOptions, memberSubscription } from '@/lib/native-subscriptions';

export function SubscriptionConnection({ kind, runtime, original, onChange }: {
  kind: 'worker' | 'manager';
  runtime: string;
  original?: string;
  onChange: (_runtime: string) => void;
}) {
  const id = useId();
  const gateway = memberSubscription(runtime)?.gatewayRuntime;
  return <div className="min-w-0 space-y-2">
    <Label htmlFor={id}>模型连接</Label>
    <NativeSelect id={id} className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
      value={runtime} onChange={e => onChange(e.target.value)}>
      {original && !memberSubscription(original) && original !== gateway && <option value={original}>保留原模型连接</option>}
      {gateway && <option value={gateway}>AI 网关</option>}
      {connectionOptions(kind, runtime).map(a => <option key={a.runtime} value={a.runtime}>{a.title} · 账号订阅</option>)}
    </NativeSelect>
  </div>;
}
