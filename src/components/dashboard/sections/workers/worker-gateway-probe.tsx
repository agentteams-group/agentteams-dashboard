'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { agentteamsApi } from '@/lib/agentteams-api';
import { apiUrl } from '@/lib/api-base';
import { probeHarnessModel } from '@/lib/probe-harness-model';
import { InfoTip } from '@/components/dashboard/info-tip';
import { $t } from '@/lib/i18n';

export function WorkerGatewayProbe({ workerName }: { workerName: string }) {
  const [pending, setPending] = useState(false);
  const [results, setResults] = useState<string[]>([]);
  async function verify(kind: 'model' | 'mcp') {
    setPending(true);
    setResults([]);
    try {
      // Always reload persisted spec: unsaved form values must not be reported
      // as verified, and a renamed worker may have a different consumer name.
      const saved = await agentteamsApi.getWorker(workerName);
      if (kind === 'model') {
        const label = saved.model || $t('components.dashboard.sections.workers.worker-gateway-probe.verify.1');
        const result = await probeHarnessModel('workers', workerName, (message) => setResults([$t('components.dashboard.sections.workers.worker-gateway-probe.verify.2', label, message)]));
        setResults([$t('components.dashboard.sections.workers.worker-gateway-probe.verify.5', label, result.success ? $t('components.dashboard.sections.workers.worker-gateway-probe.verify.3') : $t('components.dashboard.sections.workers.worker-gateway-probe.verify.4'), result.message)]);
        return;
      }
      const targets = (saved.mcpServers || []).map((server) => server.name);
      if (!targets.length) { setResults([$t('components.dashboard.sections.workers.worker-gateway-probe.verify.6')]); return; }
      for (const server of targets) {
        const response = await fetch(apiUrl(`/api/agentteams/workers/${encodeURIComponent(workerName)}/gateway-probe`), {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, server }),
        });
        const body = await response.json().catch(() => null);
        const message = response.status === 404 || response.status === 405
          ? $t('components.dashboard.sections.workers.worker-gateway-probe.verify.7')
          : body?.message || body?.error || `HTTP ${response.status}`;
        setResults((previous) => [...previous, $t('components.dashboard.sections.workers.worker-gateway-probe.verify.11', server || saved.model || $t('components.dashboard.sections.workers.worker-gateway-probe.verify.8'), response.ok && body?.success ? $t('components.dashboard.sections.workers.worker-gateway-probe.verify.9') : $t('components.dashboard.sections.workers.worker-gateway-probe.verify.10'), message)]);
      }
    } catch { setResults([$t('components.dashboard.sections.workers.worker-gateway-probe.verify.12')]); }
    finally { setPending(false); }
  }
  return <div className="space-y-2 rounded border p-3 text-xs">
    <div className="flex items-center gap-1">
      <p className="font-medium">{$t('components.dashboard.sections.workers.worker-gateway-probe.WorkerGatewayProbe.1')}</p>
      <InfoTip label={$t('components.dashboard.sections.workers.worker-gateway-probe.WorkerGatewayProbe.2')}>
        <span className="block">{$t('components.dashboard.sections.workers.worker-gateway-probe.WorkerGatewayProbe.3')}</span>
        <span className="mt-1 block">{$t('components.dashboard.sections.workers.worker-gateway-probe.WorkerGatewayProbe.4')}</span>
        <span className="mt-1 block">{$t('components.dashboard.sections.workers.worker-gateway-probe.WorkerGatewayProbe.5')}</span>
        <span className="mt-1 block">{$t('components.dashboard.sections.workers.worker-gateway-probe.WorkerGatewayProbe.6')}</span>
      </InfoTip>
    </div>
    <div className="flex gap-2"><Button type="button" variant="outline" disabled={pending} onClick={() => void verify('model')}>{$t('components.dashboard.sections.workers.worker-gateway-probe.WorkerGatewayProbe.7')}</Button><Button type="button" variant="outline" disabled={pending} onClick={() => void verify('mcp')}>{$t('components.dashboard.sections.workers.worker-gateway-probe.WorkerGatewayProbe.8')}</Button></div>
    <div role="status">{pending && <p>{$t('components.dashboard.sections.workers.worker-gateway-probe.WorkerGatewayProbe.9')}</p>}{results.map((result, index) => <p key={index} className="break-words">{result}</p>)}</div>
  </div>;
}
