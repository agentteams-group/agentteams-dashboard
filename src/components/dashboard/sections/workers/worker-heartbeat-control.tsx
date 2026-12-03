'use client';

import { useId } from 'react';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { $t } from '@/lib/i18n';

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
  const id = useId();
  return (
    <section className="space-y-2 rounded-md border p-3" aria-label={$t('components.dashboard.sections.workers.worker-heartbeat-control.WorkerHeartbeatControl.1')}>
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={id}>{$t('components.dashboard.sections.workers.worker-heartbeat-control.WorkerHeartbeatControl.2')}</Label>
        <Switch
          id={id}
          checked={enabled ?? false}
          disabled={!supported || available === false || disabled || typeof enabled !== 'boolean'}
          onCheckedChange={onCheckedChange}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        {$t('components.dashboard.sections.workers.worker-heartbeat-control.WorkerHeartbeatControl.3')}
      </p>
      {!supported ? <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.workers.worker-heartbeat-control.WorkerHeartbeatControl.4')}</p> : available === false ? (
        <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.workers.worker-heartbeat-control.WorkerHeartbeatControl.5')}</p>
      ) : typeof enabled !== 'boolean' ? (
        <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.workers.worker-heartbeat-control.WorkerHeartbeatControl.6')}</p>
      ) : null}
    </section>
  );
}
