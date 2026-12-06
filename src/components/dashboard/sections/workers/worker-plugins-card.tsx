'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { agentteamsApi, type PluginMetadataEntry } from '@/lib/agentteams-api';
import { ApiError } from '@/lib/api-error';
import { $t } from '@/lib/i18n';

/** Read-only Worker plugin table (version / enabled state; no install entry). */
export function WorkerPluginsCard({ workerName }: { workerName: string }) {
  const [state, setState] = useState<'loading' | 'ready' | 'unsupported' | 'error'>('loading');
  const [plugins, setPlugins] = useState<PluginMetadataEntry[]>([]);

  const load = useCallback(async () => {
    setState('loading');
    try {
      setPlugins(await agentteamsApi.getWorkerPlugins(workerName));
      setState('ready');
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 403)) {
        setState('unsupported');
        return;
      }
      setState('error');
    }
  }, [workerName]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  if (state === 'loading') {
    return (
      <div className="flex items-center gap-2 p-2.5 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        {$t('components.dashboard.sections.workers.worker-plugins-card.WorkerPluginsCard.1')}
      </div>
    );
  }

  if (state === 'unsupported') {
    return (
      <p className="rounded-lg border border-dashed p-2.5 text-xs text-muted-foreground">
        {$t('components.dashboard.sections.workers.worker-plugins-card.WorkerPluginsCard.2')}
      </p>
    );
  }

  if (state === 'error') {
    return (
      <p className="p-2.5 text-xs text-muted-foreground">
        {$t('components.dashboard.sections.workers.worker-plugins-card.WorkerPluginsCard.3')}
      </p>
    );
  }

  if (plugins.length === 0) {
    return <p className="p-2.5 text-xs text-muted-foreground">{$t('components.dashboard.sections.workers.worker-plugins-card.WorkerPluginsCard.4')}</p>;
  }

  return (
    <ul className="space-y-1 text-xs">
      {plugins.map((plugin, index) => (
        <li key={plugin.id || plugin.name || index} className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate" title={plugin.description}>{plugin.name || plugin.id || '-'}</span>
          <span className="shrink-0 font-mono text-muted-foreground">{plugin.version || '-'}</span>
          <Badge variant={plugin.enabled ? 'secondary' : 'outline'} className="shrink-0 text-xs">
            {plugin.enabled ? $t('components.dashboard.sections.workers.worker-plugins-card.WorkerPluginsCard.5') : $t('components.dashboard.sections.workers.worker-plugins-card.WorkerPluginsCard.6')}
          </Badge>
        </li>
      ))}
    </ul>
  );
}
