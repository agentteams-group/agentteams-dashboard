'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useUpdateManager, useUpdateWorker } from '@/hooks/use-agentteams-mutations';
import { memberSubscription, type NativeSelection } from '@/lib/native-subscriptions';
import { SubscriptionHint } from './subscription-hint';

interface Props {
  member: NativeSelection & { name: string; runtime?: string };
  kind: 'manager' | 'worker';
  onSaved?: () => void;
}

// Keep a partial draft. A catalog refresh must not overwrite a concurrent
// change to a different field, and an explicit empty value means reset.
export function SubscriptionEditor({ member, kind, onSaved }: Props) {
  const [patch, setPatch] = useState<NativeSelection>({});
  const worker = useUpdateWorker();
  const manager = useUpdateManager();
  const update = kind === 'worker' ? worker : manager;
  const value = { ...member, ...patch };
  if (memberSubscription(member.runtime)?.accountDefaultsOnly) {
    return <SubscriptionHint kind={kind} runtime={member.runtime} name={member.name} value={value} onChange={setPatch} />;
  }
  const data: NativeSelection = {};
  if ((value.nativeModel ?? '') !== (member.nativeModel ?? '')) data.nativeModel = value.nativeModel;
  if ((value.nativeEffort ?? '') !== (member.nativeEffort ?? '')) data.nativeEffort = value.nativeEffort;
  return <div className="space-y-3">
    <fieldset disabled={update.isPending} className="min-w-0">
      <SubscriptionHint kind={kind} runtime={member.runtime} name={member.name} value={value}
        onChange={next => setPatch(prev => ({ ...prev, ...next }))} />
    </fieldset>
    <div className="flex justify-end">
      <Button type="button" size="sm" disabled={update.isPending || !Object.keys(data).length}
        onClick={() => update.mutate({ name: member.name, data }, {
          onSuccess: () => { setPatch({}); onSaved?.(); },
        })}>{update.isPending ? '保存中…' : '保存模型设置'}</Button>
    </div>
  </div>;
}
