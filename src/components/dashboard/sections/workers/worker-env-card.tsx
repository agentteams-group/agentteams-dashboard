'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { WorkerEnvEditor } from './worker-env-editor';
import { WorkerGatewayProbe } from './worker-gateway-probe';
import { useUpdateWorker } from '@/hooks/use-agentteams-mutations';
import type { WorkerResponse } from '@/lib/agentteams-api';
import { $t } from '@/lib/i18n';

/** Environment variables and gateway: env edit and save (PUT merge semantics) + gateway probe. */
export function WorkerEnvCard({ worker, onSaved }: { worker: WorkerResponse; onSaved?: () => void }) {
  const updateWorker = useUpdateWorker();
  const initial = worker.envEditable ? worker.env ?? {} : {};
  const [env, setEnv] = useState<Record<string, string>>(initial);
  const [valid, setValid] = useState(true);
  const changed = JSON.stringify(env) !== JSON.stringify(initial);

  if (!worker.envEditable) {
    return (
      <div className="space-y-2 text-xs text-muted-foreground">
        <p>{$t('components.dashboard.sections.workers.worker-env-card.WorkerEnvCard.1')}</p>
        <WorkerGatewayProbe key={worker.name} workerName={worker.name} />
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <WorkerEnvEditor value={initial} onChange={setEnv} onValidityChange={setValid} />
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          className="h-7 text-xs"
          disabled={!changed || !valid || updateWorker.isPending}
          onClick={() => {
            updateWorker.mutate(
              { name: worker.name, data: { env } },
              { onSuccess: () => onSaved?.() },
            );
          }}
        >
          {updateWorker.isPending ? $t('components.dashboard.sections.workers.worker-env-card.WorkerEnvCard.2') : $t('components.dashboard.sections.workers.worker-env-card.WorkerEnvCard.3')}
        </Button>
        {changed && <span className="text-xs text-amber-600">{$t('components.dashboard.sections.workers.worker-env-card.WorkerEnvCard.4')}</span>}
      </div>
      <WorkerGatewayProbe key={worker.name} workerName={worker.name} />
    </div>
  );
}
