'use client';

import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { NativeSelect } from '@/components/ui/native-select';
import { Label } from '@/components/ui/label';
import { apiUrl } from '@/lib/api-base';
import { effortLabels, memberSubscription, type NativeModel, type NativeSelection } from '@/lib/native-subscriptions';

type Props = {
  runtime?: string;
  kind: 'manager' | 'worker';
  name?: string;
  hideTitle?: boolean;
  value: NativeSelection;
  onChange: (_patch: NativeSelection) => void;
};

export function SubscriptionHint(props: Props) {
  const adapter = memberSubscription(props.runtime);
  if (adapter?.linkLogin && props.kind === 'worker') {
    return <div className="space-y-2 rounded-lg border bg-muted/30 p-3 text-sm">
      {!props.hideTitle && <p className="flex items-center gap-2 font-medium">
        <ShieldCheck className="size-4 shrink-0" aria-hidden />{adapter.title} · 账号订阅
      </p>}
      <p>使用 {adapter.account} 账号的默认模型，消耗该账号的订阅额度。</p>
      <p className="text-xs leading-relaxed text-muted-foreground">每个 Worker 单独授权。启动后，可在手机上打开授权卡片中的官方登录链接。</p>
    </div>;
  }
  if (!props.name) return <SelectionFields {...props} />;
  return <ExistingMember key={props.kind + '/' + props.name} {...props} name={props.name} />;
}

function ExistingMember(props: Props & { name: string }) {
  const { runtime, kind, name } = props;
  const subscription = memberSubscription(runtime);
  const provider = subscription?.[kind];

  const catalog = useQuery({
    queryKey: ['native-models', provider, name],
    enabled: !!provider && !!name,
    gcTime: 0,
    retry: (failures, error) => failures < 1 && error.message === '503',
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const response = await fetch(apiUrl('/api/agentteams/native-models/' + provider + '/' + encodeURIComponent(name)),
        { signal, cache: 'no-store', redirect: 'error' });
      if (!response.ok) throw new Error(String(response.status));
      const data: NativeModel[] = await response.json();
      if (!Array.isArray(data) || !data.length || data.some(m => !m.id || !m.name || !Array.isArray(m.efforts))) throw new Error();
      return data;
    },
  });
  return <SelectionFields {...props} models={catalog.data} loading={catalog.isLoading} error={catalog.isError} />;
}

function SelectionFields({ runtime, name, value, onChange, hideTitle, models: available, loading, error }:
  Props & { models?: NativeModel[]; loading?: boolean; error?: boolean }) {
  const id = useId();
  const subscription = memberSubscription(runtime);
  if (!subscription) return null;
  const models = available ?? subscription.presets;
  const { nativeModel = '', nativeEffort = '' } = value;
  const selected = models.find(m => m.id === nativeModel);
  const efforts = selected?.efforts ?? Array.from(new Set(models.flatMap(model => model.efforts)));
  const unavailable = (nativeModel && !selected) || (nativeEffort && !efforts.includes(nativeEffort));
  const control = 'h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm';
  return <div className="min-w-0 space-y-3 rounded-lg border bg-muted/30 p-3 text-sm">
    {!hideTitle && <p className="flex items-center gap-2 font-medium"><ShieldCheck className="size-4 shrink-0" aria-hidden />
      {subscription.title} · 账号订阅
    </p>}
    <div className="grid gap-3 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="min-w-0 space-y-1.5">
        <Label htmlFor={id + '-model'}>订阅模型</Label>
        <NativeSelect id={id + '-model'} className={control} value={nativeModel}
          onChange={event => {
            const next = models.find(m => m.id === event.target.value);
            onChange({ nativeModel: event.target.value, ...(next && nativeEffort && !next.efforts.includes(nativeEffort) ? { nativeEffort: '' } : {}) });
          }}>
          <option value="">跟随账号</option>
          {nativeModel && !selected && <option value={nativeModel}>{nativeModel}（已保存）</option>}
          {models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
        </NativeSelect>
      </div>
      <div className="min-w-0 space-y-1.5">
        <Label htmlFor={id + '-effort'}>思考强度</Label>
        <NativeSelect id={id + '-effort'} className={control} value={nativeEffort} disabled={!efforts.length && !nativeEffort}
          onChange={event => onChange({ nativeEffort: event.target.value })}>
          <option value="">{efforts.length ? '跟随账号' : '不支持调整'}</option>
          {nativeEffort && !efforts.includes(nativeEffort) && <option value={nativeEffort}>{nativeEffort}（已保存）</option>}
          {efforts.map(level => <option key={level} value={level}>{effortLabels[level] ?? level}</option>)}
        </NativeSelect>
      </div>
    </div>
    <p className="text-xs leading-relaxed text-muted-foreground">
      {!name ? '授权前默认跟随账号。预设选项以账号实际支持为准。' :
        loading ? '正在读取账号可用模型…' :
          error ? (subscription.browserLogin ? '暂时无法读取账号，当前显示预设。请在 Agent 详情检查授权。' :
            '暂时无法读取账号，当前显示预设。请在「模型连接」检查授权。') :
            subscription.browserLogin ? '每个 Worker 独立登录 ChatGPT，模型权限以账号返回结果为准。' : subscription.deviceLogin ? '模型列表由 Codex 提供，实际权限以 ChatGPT 响应为准。配置从下一轮生效。' :
            '使用此成员的订阅额度。配置同步后从下一轮生效。'}
    </p>
    {available && unavailable && <p role="alert" className="text-xs text-destructive">账号不支持已保存的配置，请重新选择或恢复跟随账号。</p>}
  </div>;
}
