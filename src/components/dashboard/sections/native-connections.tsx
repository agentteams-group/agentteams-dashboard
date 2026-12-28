'use client';

import { useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { NativeSelect } from '@/components/ui/native-select';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { selectionLabel, subscriptions, subscriptionServices } from '@/lib/native-subscriptions';
import { RUNTIME_LABELS } from '@/lib/phase-colors';
import { useManagers } from '@/hooks/use-agentteams-managers';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { authorizationStopped, useNativeStatusOptions } from '@/hooks/use-native-status';
import { MemberAuthorization } from './member-authorization';
import { SubscriptionEditor } from './subscription-editor';

// A service groups compatible members. Credentials and login flows remain
// scoped to the member's own runtime and role.
export function useSubscriptionGroups() {
  const managers = useManagers();
  const workers = useWorkers();
  const resources = [
    ...(managers.data ?? []).map(m => ({ ...m, role: 'Manager', kind: 'manager' as const })),
    ...(workers.data ?? []).map(w => ({ ...w, role: w.role === 'team_leader' || w.role === 'leader' ? 'Leader' : 'Worker', kind: 'worker' as const })),
  ];
  return subscriptionServices.map(service => {
    const adapters = subscriptions.filter(adapter => adapter.service === service.id);
    const members = resources.flatMap(m => {
      const adapter = adapters.find(a => a.runtime === m.runtime);
      const provider = adapter?.[m.kind];
      if (!adapter || !provider) return [];
      return [{ id: provider + '/' + m.name, name: m.name, role: m.role, kind: m.kind, provider, phase: m.phase,
        selection: selectionLabel(m), runtime: adapter.runtime, nativeModel: m.nativeModel, nativeEffort: m.nativeEffort }];
    });
    return { service, members, loading: managers.isLoading || workers.isLoading, error: managers.error || workers.error };
  });
}

export type SubscriptionGroup = ReturnType<typeof useSubscriptionGroups>[number];

export function NativeConnections({ initial }: { initial?: SubscriptionGroup['service'] }) {
  const groups = useSubscriptionGroups();
  const [serviceId, setServiceId] = useState<string>(initial?.id ?? groups[0].service.id);
  const [selected, setSelected] = useState('');
  const { members, loading, error, service } = groups.find(group => group.service.id === serviceId) ?? groups[0];
  const options = useNativeStatusOptions();
  const results = useQueries({ queries: members.map(options) });
  const rows = members.map((m, i) => {
    const status = results[i];
    const stopped = authorizationStopped(m.phase);
    const connected = !stopped && status.isSuccess && status.data;
    const label = stopped ? '服务未运行' : status.isError ? '无法查询' : status.isPending ? '查询中…' : connected ? '已授权' : '待授权';
    return { ...m, label, connected };
  });
  const member = rows.find(m => m.id === selected);
  const checking = results.some(result => result.isFetching);
  const connected = rows.filter(m => m.connected);
  const selectClass = 'h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm';
  return <div className="min-w-0 space-y-4">
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="min-w-0 space-y-1.5">
        <Label htmlFor="subscription-service">订阅服务</Label>
        <NativeSelect className={selectClass} id="subscription-service" value={service.id}
          onChange={event => { setServiceId(event.target.value); setSelected(''); }}>
          {groups.map(({ service: item }) => <option key={item.id} value={item.id}>{item.title}</option>)}
        </NativeSelect>
      </div>
      <div className="min-w-0 space-y-1.5">
        <Label htmlFor="subscription-member">授权成员</Label>
        <NativeSelect className={selectClass} id="subscription-member" disabled={!members.length} value={member?.id ?? ''}
          onChange={event => setSelected(event.target.value)}>
          <option value="">{loading ? '加载中…' : members.length ? '全部成员' : '暂无可选成员'}</option>
          {rows.map(m => <option key={m.id} value={m.id}>{m.role} · {m.name} · {RUNTIME_LABELS[m.runtime] ?? m.runtime}</option>)}
        </NativeSelect>
      </div>
    </div>
    {error && <p role="alert" className="text-sm text-destructive">部分成员加载失败，请刷新重试。</p>}
    {!loading && !error && !members.length && <p className="text-sm text-muted-foreground">暂无使用 {service.title} 订阅的成员。</p>}
    {!!rows.length && <div className="space-y-2 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span aria-live="polite" className="font-medium">{member ? member.label : checking ? '正在核对授权…' : '已授权 ' + connected.length + ' / ' + rows.length}</span>
        {member ? <Button type="button" size="sm" variant="ghost" onClick={() => setSelected('')}>全部成员</Button> :
          <Button type="button" variant="ghost" size="sm" disabled={checking}
            onClick={() => results.forEach((result, i) => { if (!authorizationStopped(members[i].phase)) void result.refetch(); })}>
            <RefreshCw className="size-3.5" aria-hidden />刷新状态
          </Button>}
      </div>
      {member ? <>
        <p className="wrap-anywhere text-muted-foreground">{member.selection}</p>
        <MemberAuthorization key={member.id} name={member.name} provider={member.provider} />
        <SubscriptionEditor key={member.id + '/settings'} member={member} kind={member.kind} />
      </> : <ul aria-label="成员授权状态" className="max-h-72 divide-y overflow-y-auto rounded-lg border">
        {[...connected, ...rows.filter(m => !m.connected)].map(m => <li key={m.id}>
          <button type="button" className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/60 focus-visible:-outline-offset-2"
            onClick={() => setSelected(m.id)}>
            <span className="min-w-0 flex-1">
              <span className="block wrap-anywhere font-medium">{m.name}</span>
              <span className="block text-xs text-muted-foreground">{m.role} · {RUNTIME_LABELS[m.runtime] ?? m.runtime}</span>
            </span>
            <span className={m.connected ? 'text-xs text-emerald-700 dark:text-emerald-400' : 'text-xs text-muted-foreground'}>{m.label}</span>
          </button>
        </li>)}
      </ul>}
      {!member && <p className="text-xs leading-relaxed text-muted-foreground">每位成员独立授权。选择成员可管理登录、模型和思考强度。</p>}
    </div>}
  </div>;
}
