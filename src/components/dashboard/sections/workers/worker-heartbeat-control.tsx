'use client';

import { useDashboardLocale } from '@/lib/dashboard-locale';
import { useId } from 'react';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

export function WorkerHeartbeatControl({
  enabled,
  supported = true,
  available,
  disabled,
  onCheckedChange,
}: {
  enabled?: boolean;
  supported?: boolean;
  available?: boolean;
  disabled?: boolean;
  onCheckedChange: (_enabled: boolean) => void;
}) {
  const { t: translate } = useDashboardLocale();
  const id = useId();
  return (
    <section className="space-y-2 rounded-md border p-3" aria-label={translate('自主巡检')}>
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={id}>{translate('自主巡检')}</Label>
        <Switch
          id={id}
          checked={enabled ?? false}
          disabled={!supported || available === false || disabled || typeof enabled !== 'boolean'}
          onCheckedChange={onCheckedChange}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        {translate('定时调用模型检查待办，会产生 Token 用量。关闭后仍可处理收到的消息和任务。记忆整理等独立定时任务不受影响。')}
      </p>
      {!supported ? <p className="text-xs text-muted-foreground">{translate('当前运行时暂不支持自主巡检。')}</p> : available === false ? (
        <p className="text-xs text-muted-foreground">{translate('等待运行时就绪并上报自主巡检能力。旧版镜像需升级。')}</p>
      ) : typeof enabled !== 'boolean' ? (
        <p className="text-xs text-muted-foreground">{translate('当前 Controller 尚未提供此设置，请升级后使用。')}</p>
      ) : null}
    </section>
  );
}
