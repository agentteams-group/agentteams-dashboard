'use client';

import { AccountAvatar } from '@/components/dashboard/account-avatar';
import { PhaseBadge, RuntimeBadge } from '@/components/dashboard/phase-badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useManagers } from '@/hooks/use-agentteams-managers';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import type { TeamResponse } from '@/lib/agentteams-api';
import { useRuntimeMap } from './runtime-map-context';

export function AgentInfoDialog({ name, sender, team, onClose }: {
  name: string;
  sender: string;
  team?: TeamResponse;
  onClose: () => void;
}) {
  const { data: workers } = useWorkers();
  const { data: managers } = useManagers();
  const runtimeMap = useRuntimeMap();
  const worker = workers?.find(agent => agent.matrixUserID === sender);
  const manager = managers?.find(agent => agent.matrixUserID === sender);
  const agent = worker ?? manager;
  const runtime = agent?.runtime || runtimeMap[sender]?.runtime;
  const role = manager ? 'AgentTeams 平台助手' : worker?.role === 'team_leader' ? '团队负责人' : worker?.role === 'worker' ? '执行成员' : worker?.role;
  const rows = [
    ['角色', role],
    ['所属团队', worker?.team === team?.name ? team?.teamName || worker?.team : worker?.team],
    ['模型', agent?.model],
    ['Matrix ID', sender],
  ];
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3 pr-6">
            <AccountAvatar kind="agent" name={manager ? 'Teami' : name} className="size-9 rounded-lg" />
            <span className="min-w-0 break-all">{manager ? 'Teami' : name}</span>
          </DialogTitle>
          <DialogDescription className="sr-only">Agent 基本信息</DialogDescription>
        </DialogHeader>
        {(runtime || agent?.phase) && (
          <div className="flex flex-wrap items-center gap-2">
            {runtime && <RuntimeBadge runtime={runtime} />}
            {agent?.phase && <PhaseBadge phase={agent.phase} kind={manager ? 'manager' : 'worker'} />}
          </div>
        )}
        <dl className="divide-y divide-border/60 text-sm">
          {rows.filter(([, value]) => value).map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 py-2">
              <dt className="shrink-0 text-muted-foreground">{label}</dt>
              <dd className="min-w-0 break-all text-right">{value}</dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
