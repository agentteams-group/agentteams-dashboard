'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { CredentialHosts } from '../../credential-approvals';
import { WorkerEnvEditor } from './worker-env-editor';
import { memberSubscription } from '@/lib/native-subscriptions';
import { WorkerGatewayProbe } from './worker-gateway-probe';
import { useUpdateWorker } from '@/hooks/use-agentteams-mutations';
import type { WorkerResponse } from '@/lib/agentteams-api';

/** 环境变量与网关：env 编辑保存（PUT 合并语义）+ 网关探测。 */
export function WorkerEnvCard({ worker, onSaved }: { worker: WorkerResponse; onSaved?: () => void }) {
  const updateWorker = useUpdateWorker();
  const initial = worker.envEditable ? worker.env ?? {} : {};
  const [env, setEnv] = useState<Record<string, string>>(initial);
  const [valid, setValid] = useState(true);
  const changed = JSON.stringify(env) !== JSON.stringify(initial);

  if (!worker.envEditable) {
    return (
      <div className="space-y-2 text-xs text-muted-foreground">
        <p>当前 Controller 或账号不支持编辑环境变量。</p>
        {!memberSubscription(worker.runtime) && <WorkerGatewayProbe key={worker.name} workerName={worker.name} />}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {worker.secureEnvUnavailable && <p role="status" className="text-xs text-amber-600">暂时无法读取安全变量列表，请刷新重试。</p>}
      {!!worker.secureEnvKeys?.length && (
        <section className="space-y-2 text-xs" aria-label="安全环境变量">
          <p className="font-medium">安全环境变量</p>
          {worker.secureEnvKeys.map(name => (
            <div key={name} className="flex items-center justify-between gap-2 rounded-md bg-muted/50 px-3 py-2">
              <code className="break-all">{name}</code>
              <span className="shrink-0 text-muted-foreground">已配置 · 值已隐藏</span>
            </div>
          ))}
          <CredentialHosts worker={worker.name} fields={worker.secureEnvKeys} />
          <p className="text-muted-foreground">如需更新，请通过助手的安全输入重新提交。保存普通环境变量不会修改这些值。</p>
        </section>
      )}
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
          {updateWorker.isPending ? '保存中...' : '保存环境变量'}
        </Button>
        {changed && <span className="text-xs text-amber-600">有未保存的修改</span>}
      </div>
      {!memberSubscription(worker.runtime) && <WorkerGatewayProbe key={worker.name} workerName={worker.name} />}
    </div>
  );
}
