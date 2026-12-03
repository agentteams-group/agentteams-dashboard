'use client';

import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PhaseBadge } from '@/components/dashboard/phase-badge';
import { OverflowText } from '@/components/dashboard/overflow-text';
import { runtimeLabel } from '@/lib/runtime-labels';
import { workerDisplayName } from '@/lib/worker-display-name';
import type { HumanResponse } from '@/lib/agentteams-api';
import { PERMISSION_LABELS } from '../humans/human-types';
import { Users } from 'lucide-react';
import { $t } from '@/lib/i18n';

export interface AgentSummary {
  name: string;
  identity?: string;
  model: string;
  runtime: string;
  phase: string;
  kind: 'agent' | 'manager';
  label: string;
  team: string;
}

export function ResourceIdentity({ name, resourceId, role, kind, phase, onView }: {
  name: string;
  resourceId?: string;
  role: string;
  kind: 'worker' | 'manager' | 'human' | 'team';
  phase?: string;
  onView?: () => void;
}) {
  const initials = name.split(/[-\s]+/).filter(Boolean).at(-1)?.slice(0, 2).toUpperCase();
  return <div className="flex min-w-0 items-start gap-3">
    <div aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-sm font-semibold text-foreground">{kind === 'team' ? <Users className="size-5" /> : initials}</div>
    <div className="min-w-0 flex-1 space-y-1">
      <h2 className="min-w-0 text-base font-semibold leading-6">
        <OverflowText text={name} onClick={onView} className={onView ? 'hover:underline' : undefined} />
      </h2>
      <div className="text-xs text-muted-foreground">
        {resourceId && <OverflowText text={`ID ${resourceId}`} className="font-mono leading-4" />}
        <OverflowText text={role} className="leading-5" />
      </div>
    </div>
    {phase && <PhaseBadge kind={kind} phase={phase} className="mt-1 shrink-0" />}
  </div>;
}

export function AgentSummaryCard({ agent, onView, onEdit }: {
  agent: AgentSummary; onView: () => void; onEdit: () => void;
}) {
  return <Card className="h-[300px] min-w-0 w-full max-w-[360px] gap-0 overflow-hidden rounded-2xl border-border/80 py-0 shadow-sm transition-shadow hover:shadow-md sm:h-[280px]">
    <CardContent className="flex flex-1 flex-col gap-3 p-5">
      <ResourceIdentity
        name={workerDisplayName(agent)}
        resourceId={agent.name}
        role={agent.label}
        kind={agent.kind === 'manager' ? 'manager' : 'worker'}
        phase={agent.phase}
        onView={onView}
      />
      <div className="flex min-w-0 items-center gap-3 rounded-xl bg-muted/40 px-3.5 py-3">
        <span className="shrink-0 text-xs text-muted-foreground">{$t('components.dashboard.sections.team-agents.resource-summary-card.AgentSummaryCard.1')}</span>
        <OverflowText text={agent.model || $t('components.dashboard.sections.team-agents.resource-summary-card.AgentSummaryCard.2')} className="flex-1 text-sm font-medium" />
      </div>
      <dl className="mt-auto grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
        <dt className="text-muted-foreground">{$t('components.dashboard.sections.team-agents.resource-summary-card.AgentSummaryCard.3')}</dt><dd className="min-w-0"><OverflowText text={runtimeLabel(agent.runtime)} className="text-right" /></dd>
        <dt className="text-muted-foreground">{$t('components.dashboard.sections.team-agents.resource-summary-card.AgentSummaryCard.4')}</dt><dd className="min-w-0"><OverflowText text={agent.kind === 'manager' ? $t('components.dashboard.sections.team-agents.resource-summary-card.AgentSummaryCard.5') : agent.team || $t('components.dashboard.sections.team-agents.resource-summary-card.AgentSummaryCard.6')} className="text-right leading-5" /></dd>
      </dl>
    </CardContent>
    <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border/60 px-5 py-3">
      <Button variant="outline" size="sm" onClick={onView}>{$t('components.dashboard.sections.team-agents.resource-summary-card.AgentSummaryCard.7')}</Button>
      <Button variant="outline" size="sm" onClick={onEdit}>{$t('components.dashboard.sections.team-agents.resource-summary-card.AgentSummaryCard.8')}</Button>
    </div>
  </Card>;
}

export function HumanSummaryCard({ name, human, onView }: {
  name: string; human?: HumanResponse; onView: () => void;
}) {
  return <Card className="gap-0 overflow-hidden rounded-2xl border-border/80 py-0 shadow-sm">
    <CardContent className="space-y-5 p-5">
      <ResourceIdentity name={human?.displayName || name} role={$t('components.dashboard.sections.team-agents.resource-summary-card.HumanSummaryCard.1')} kind="human" phase={human?.phase} />
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 text-sm">
        <dt className="text-muted-foreground">{$t('components.dashboard.sections.team-agents.resource-summary-card.HumanSummaryCard.2')}</dt><dd className="min-w-0"><OverflowText text={name} className="text-right" /></dd>
        <dt className="text-muted-foreground">{$t('components.dashboard.sections.team-agents.resource-summary-card.HumanSummaryCard.3')}</dt><dd className="text-right">{human?.permissionLevel ? PERMISSION_LABELS[human.permissionLevel] : $t('components.dashboard.sections.team-agents.resource-summary-card.HumanSummaryCard.4')}</dd>
        <dt className="text-muted-foreground">{$t('components.dashboard.sections.team-agents.resource-summary-card.HumanSummaryCard.5')}</dt><dd className="min-w-0"><OverflowText text={human?.email || $t('components.dashboard.sections.team-agents.resource-summary-card.HumanSummaryCard.6')} className="text-right" /></dd>
      </dl>
    </CardContent>
    <div className="flex items-center justify-end border-t border-border/60 px-5 py-3"><Button variant="outline" size="sm" onClick={onView}>{$t('components.dashboard.sections.team-agents.resource-summary-card.HumanSummaryCard.7')}</Button></div>
  </Card>;
}
