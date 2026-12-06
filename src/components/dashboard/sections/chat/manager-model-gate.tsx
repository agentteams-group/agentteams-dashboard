'use client';

import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiUrl } from '@/lib/api-base';
import { hashForSection } from '@/lib/nav-hash';
import { Button } from '@/components/ui/button';
import { $t } from '@/lib/i18n';

export function ManagerModelGate({ name, children }: { name: string; children: (_configured: boolean) => ReactNode }) {
  const status = useQuery({
    queryKey: ['manager-model-status', name],
    queryFn: async () => {
      const response = await fetch(apiUrl(`/api/agentteams/managers/${encodeURIComponent(name)}/model-status`));
      // Discovery is optional for older Controllers and non-admin members.
      if (response.status === 403 || response.status === 404) return null;
      if (!response.ok) throw new Error($t('components.dashboard.sections.chat.manager-model-gate.ManagerModelGate.1'));
      return response.json() as Promise<{ configured: boolean; model: string }>;
    },
    refetchInterval: 15_000,
    retry: false,
  });
  const missing = status.data?.configured === false;
  const configure = () => {
    const params = new URLSearchParams({ manager: name, returnTo: window.location.hash.slice(1) || hashForSection('chat') });
    window.location.hash = `${hashForSection('models')}?${params}`;
  };
  return <div className="flex h-full min-h-0 flex-col">
    {missing && <div role="status" className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/40 px-4 py-3">
      <p className="text-sm">{$t('components.dashboard.sections.chat.manager-model-gate.ManagerModelGate.2')}</p>
      <Button size="sm" onClick={configure}>{$t('components.dashboard.sections.chat.manager-model-gate.ManagerModelGate.3')}</Button>
    </div>}
    {status.isError && <div role="status" className="flex items-center gap-3 border-b px-4 py-2 text-sm text-muted-foreground">
      {status.error.message}<Button variant="ghost" size="sm" onClick={() => void status.refetch()}>{$t('components.dashboard.sections.chat.manager-model-gate.ManagerModelGate.4')}</Button>
    </div>}
    <div className="min-h-0 flex-1">{children(!missing && !status.isPending)}</div>
  </div>;
}
