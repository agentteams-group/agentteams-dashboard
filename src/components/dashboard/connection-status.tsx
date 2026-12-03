'use client';

import { useState } from 'react';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useMatrixStore } from '@/lib/matrix-store';
import { useInfrastructure } from '@/hooks/use-agentteams-infrastructure';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { $t } from '@/lib/i18n';

export function ConnectionStatus({ isConnected, versionString, mode }: { isConnected: boolean; versionString?: string; mode?: string | null }) {
  const [open, setOpen] = useState(false);
  const latency = useAgentTeamsStore((s) => s.connectionLatency);
  const error = useAgentTeamsStore((s) => s.connectionError);
  const matrixLoggedIn = useMatrixStore((s) => s.isLoggedIn);
  const matrixSyncing = useMatrixStore((s) => s.isSyncing);
  const { data, isError, isFetching } = useInfrastructure({ enabled: open });
  const rows: [string, boolean | undefined][] = [
    ['Controller', isConnected],
    [$t('components.dashboard.connection-status.ConnectionStatus.1'), data?.matrix?.healthy],
    [$t('components.dashboard.connection-status.ConnectionStatus.2'), data?.higress?.healthy],
    [$t('components.dashboard.connection-status.ConnectionStatus.3'), data?.minio?.healthy],
    ...(mode === 'k8s' && data?.kubernetes ? [['Kubernetes', data.kubernetes.healthy] as [string, boolean]] : []),
  ];

  return <Tooltip open={open} onOpenChange={setOpen}>
    <TooltipTrigger asChild>
      <button type="button" aria-label={$t('components.dashboard.connection-status.ConnectionStatus.4')} className="inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring">
        <span aria-hidden="true" className={`size-1.5 rounded-full ${isConnected ? 'bg-status-done' : 'bg-status-waiting'}`} />
        <span className="hidden sm:inline">{isConnected ? $t('components.dashboard.connection-status.ConnectionStatus.5') : $t('components.dashboard.connection-status.ConnectionStatus.6')}</span>
      </button>
    </TooltipTrigger>
    <TooltipContent side="bottom" align="end" className="w-64 border border-border bg-popover p-4 text-popover-foreground shadow-lg">
      <div className="mb-3 flex items-center justify-between text-xs">
        <span>{$t('components.dashboard.connection-status.ConnectionStatus.7')}</span>
        <span className="text-muted-foreground">{latency == null ? $t('components.dashboard.connection-status.ConnectionStatus.8') : `${latency} ms`}</span>
      </div>
      <dl className="space-y-2 text-xs">
        {rows.map(([name, healthy]) => <div key={name} className="flex items-center justify-between gap-4">
          <dt className="text-muted-foreground">{name}</dt>
          <dd className={healthy === false ? 'text-status-waiting' : ''}>{healthy === undefined ? $t('components.dashboard.connection-status.ConnectionStatus.9') : healthy ? $t('components.dashboard.connection-status.ConnectionStatus.10') : $t('components.dashboard.connection-status.ConnectionStatus.11')}</dd>
        </div>)}
        <div className="flex items-center justify-between gap-4"><dt className="text-muted-foreground">{$t('components.dashboard.connection-status.ConnectionStatus.12')}</dt><dd>{!matrixLoggedIn ? $t('components.dashboard.connection-status.ConnectionStatus.13') : matrixSyncing ? $t('components.dashboard.connection-status.ConnectionStatus.14') : $t('components.dashboard.connection-status.ConnectionStatus.15')}</dd></div>
      </dl>
      {isFetching && !data && <p className="mt-3 text-xs text-muted-foreground">{$t('components.dashboard.connection-status.ConnectionStatus.16')}</p>}
      {isError && <p className="mt-3 text-xs text-status-waiting">{$t('components.dashboard.connection-status.ConnectionStatus.17')}</p>}
      {error && !isConnected && <p className="mt-3 text-xs text-status-waiting">{error}</p>}
      {versionString && <p className="mt-3 border-t border-border pt-2 text-xs text-muted-foreground">{$t('components.dashboard.connection-status.ConnectionStatus.18')} {versionString}</p>}
    </TooltipContent>
  </Tooltip>;
}
