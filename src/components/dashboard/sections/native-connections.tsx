'use client';

import { SubscriptionEditor } from './subscription-editor';
import { NativeSelect } from '@/components/ui/native-select';
import { Label } from '@/components/ui/label';
import { selectionLabel, subscriptions, type Subscription } from '@/lib/native-subscriptions';
import { useState } from 'react';
import { useManagers } from '@/hooks/use-agentteams-managers';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { MemberAuthorization } from './member-authorization';

// A group represents compatible members, never a shared credential or a claim
// that any of them is signed in. Status is queried for one binding at a time.
export function useSubscriptionGroups() {
  const managers = useManagers();
  const workers = useWorkers();
  return subscriptions.map(adapter => {
    const members = [
      ...(managers.data ?? []).map(m => ({ ...m, role: 'Manager', provider: adapter.manager })),
      ...(workers.data ?? []).map(w => ({ ...w, role: w.role === 'team_leader' || w.role === 'leader' ? 'Leader' : 'Worker', provider: adapter.worker })),
    ].flatMap(m => m.provider && m.runtime === adapter.runtime
      ? [{ id: m.provider + '/' + m.name, name: m.name, role: m.role, provider: m.provider, selection: selectionLabel(m), runtime: m.runtime, nativeModel: m.nativeModel, nativeEffort: m.nativeEffort }] : []);
    return { adapter, members, loading: managers.isLoading || workers.isLoading, error: managers.error || workers.error };
  });
}

export type SubscriptionGroup = ReturnType<typeof useSubscriptionGroups>[number];

export function NativeConnections({ initial }: { initial?: Subscription }) {
  const groups = useSubscriptionGroups();
  const [runtime, setRuntime] = useState(initial?.runtime ?? groups[0].adapter.runtime);
  const [selected, setSelected] = useState('');
  const group = groups.find(g => g.adapter.runtime === runtime);
  if (!group) return null;
  const { adapter, members, error, loading } = group;
  const member = members.find(m => m.id === selected);
  const selectClass = 'h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm';
  return <div className="min-w-0 space-y-4">
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="min-w-0 space-y-1.5">
        <Label htmlFor="subscription-service">订阅服务</Label>
        <NativeSelect className={selectClass} id="subscription-service" value={runtime}
          onChange={event => { setRuntime(event.target.value); setSelected(''); }}>
          {groups.map(({ adapter }) => <option key={adapter.runtime} value={adapter.runtime}>{adapter.title}</option>)}
        </NativeSelect>
      </div>
      <div className="min-w-0 space-y-1.5">
        <Label htmlFor="subscription-member">授权成员</Label>
        <NativeSelect className={selectClass} id="subscription-member" disabled={!members.length} value={member?.id ?? ''}
          onChange={event => setSelected(event.target.value)}>
          <option value="">{loading ? '加载中…' : members.length ? '请选择成员' : '暂无可选成员'}</option>
          {members.map(m => <option key={m.id} value={m.id}>{m.role} · {m.name}</option>)}
        </NativeSelect>
      </div>
    </div>
    <div className="space-y-3 text-sm">
      <p className="leading-relaxed text-muted-foreground">所选成员使用自己的 {adapter.account} 账号额度，无需密钥。模型和思考强度可在成员配置中调整。</p>
      {member && <p className="break-words">{member.selection}</p>}
      {error && <p role="alert">部分成员加载失败，请刷新重试。</p>}
      {!loading && !error && !members.length && <p>请先创建使用 {adapter.title} 的成员，或将已有成员切换到该运行时。</p>}
      {member && <SubscriptionEditor key={member.id + '/settings'} member={member}
        kind={member.provider === adapter.manager ? 'manager' : 'worker'} />}
      {member && <MemberAuthorization key={member.id} name={member.name} provider={member.provider} />}
    </div>
  </div>;
}
