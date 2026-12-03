'use client';

import { useState } from 'react';
import { AlertTriangle, ArrowLeft, Loader2, Play, Settings, Users, WandSparkles } from 'lucide-react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { NativeSelect } from '@/components/ui/native-select';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PhaseBadge } from '@/components/dashboard/phase-badge';
import { useEnsureReadyWorker, useUpdateTeam } from '@/hooks/use-agentteams-mutations';
import { useHumans } from '@/hooks/use-agentteams-humans';
import { teamHumanMembers, type TeamResponse, type WorkerResponse } from '@/lib/agentteams-api';
import { isUnsupportedEndpointError } from '@/lib/api-error';
import { cn } from '@/lib/utils';
import { TeamAssistantButton } from '../teams/team-assistant-button';
import { AccountAvatar } from '@/components/dashboard/account-avatar';
import { FilesBrowserPanel } from '../chat/views/worker-files-panel';
import { TeamUsersPanel } from '../teams/team-users-panel';
import { TeamSettingsPanel } from '../teams/team-settings-panel';
import { standaloneWorkers } from '../teams/team-drawer-logic';
import type { ModelSelectionOption } from '@/lib/model-catalog';
import { formatErrorMessage } from '@/lib/api-error';
import {
  ROLE_LABELS,
  isAbnormalPhase,
  memberSessionCount,
  shouldShowEnsureReady,
  teamAgentCounts,
  teamMembers,
} from './team-agents-logic';
import { $t } from '@/lib/i18n';

export interface InteractiveTeamTopologyProps {
  team: TeamResponse;
  workers: WorkerResponse[] | undefined;
  /** Global search term: a team-name match keeps all members; a member-name match keeps only matching rows. */
  searchQuery?: string;
  /** Worker clicked through from the Agent list: row highlighted for easy comparison with the topology. */
  highlightWorkerName?: string | null;
  onOpenWorker: (_worker: WorkerResponse) => void;
  onOpenTeamSettings: (_team: TeamResponse) => void;
  /** Millforge entry next to the settings in the team header. */
  onOpenMillforge?: (_team: TeamResponse) => void;
  onOpenMembers?: () => void;
  inlinePanel?: string;
  onCloseInlinePanel?: () => void;
  allTeams?: TeamResponse[];
  modelOptions?: ModelSelectionOption[];
  sessionIssue?: string | null;
  onChanged?: () => void;
  /** narrow single column: back to the team list. */
  onBack?: () => void;
  /** Dashboard session level: 3 = admin (plugin-side L1); the inline "ensure ready" is visible only to L1. */
  userLevel?: number;
  /** Host layout class (the workbench two-column mode passes "h-full" so the Card fills the middle column and the member list scrolls inside). */
  className?: string;
}

/**
 * Inline "ensure ready" — L1-only, shown only when phase isn't Running/Ready (B4).
 * Separate child component: the mutation hook runs only when this button mounts (old controller 404 → hidden;
 * failure fallback toasts are emitted centrally by useEnsureReadyWorker).
 */
function MemberEnsureReadyButton({ workerName }: { workerName: string }) {
  const ensureReady = useEnsureReadyWorker();
  const [pending, setPending] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  if (unsupported) return null;
  return (
    <button
      type="button"
      title={$t('components.dashboard.sections.team-agents.interactive-team-topology.MemberEnsureReadyButton.1')}
      aria-label={$t('components.dashboard.sections.team-agents.interactive-team-topology.MemberEnsureReadyButton.2')}
      disabled={pending}
      onClick={(event) => {
        event.stopPropagation();
        setPending(true);
        ensureReady.mutate(workerName, {
          onError: (err) => {
            if (isUnsupportedEndpointError(err)) setUnsupported(true);
          },
          onSettled: () => setPending(false),
        });
      }}
      className="ml-1 inline-flex size-8 shrink-0 items-center justify-center rounded-md border bg-background text-muted-foreground transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
    >
      {pending ? (
        <Loader2 className="size-3 animate-spin" aria-hidden="true" />
      ) : (
        <Play className="size-3" aria-hidden="true" />
      )}
    </button>
  );
}

/**
 * Interactive team topology (the only topology implementation on the merged Teams & Agents page).
 *
 * - the leader is resolved only from the Worker list (`team.leaderName` is a Worker name, not a Manager);
 * - `team.admin` and ordinary users are shown separately in the human members section;
 * - member rows are div[role=button] (the inline "ensure ready" is a nested button, and HTML disallows
 *   button inside button): click / Enter / Space shows Agent details;
 * - description, members and settings are edited in the middle column; files are browsed in a separate Tab.
 */
export function InteractiveTeamTopology({
  team,
  workers,
  searchQuery = '',
  highlightWorkerName = null,
  onOpenWorker,
  onOpenTeamSettings,
  onOpenMillforge,
  onOpenMembers,
  inlinePanel,
  onCloseInlinePanel,
  allTeams,
  modelOptions = [],
  sessionIssue,
  onChanged,
  onBack,
  userLevel,
  className,
}: InteractiveTeamTopologyProps) {
  const updateTeam = useUpdateTeam();
  const [description, setDescription] = useState<string | null>(null);
  const [newAgent, setNewAgent] = useState('');
  const [editError, setEditError] = useState('');
  const availableAgents = standaloneWorkers(allTeams ?? [team], workers).filter(worker => !worker.team && worker.role !== 'manager');
  const saveDescription = async () => {
    try {
      setEditError('');
      await updateTeam.mutateAsync({ name: team.name, data: { description: description ?? team.description } });
      setDescription(null);
      onChanged?.();
    } catch (error) { setEditError(formatErrorMessage(error)); }
  };
  const addAgent = async () => {
    if (!availableAgents.some(worker => worker.name === newAgent)) return;
    try {
      setEditError('');
      await updateTeam.mutateAsync({ name: team.name, data: { leader: { name: team.leaderName }, workerNames: [...(team.workerNames ?? []), newAgent] } });
      setNewAgent('');
      onChanged?.();
    } catch (error) { setEditError(formatErrorMessage(error)); }
  };
  const allMembers = teamMembers(team, workers);
  const humansQuery = useHumans();
  const humans = humansQuery.data ?? [];
  const humanMembers = teamHumanMembers(team).filter(member => member.name !== team.admin?.name);
  for (const human of humans) {
    if (human.accessibleTeams?.includes(team.name) && human.name !== team.admin?.name && !humanMembers.some(member => member.name === human.name)) {
      humanMembers.push({ name: human.name, role: 'coordinator' });
    }
  }
  const people = [...(team.admin?.name ? [{ name: team.admin.name, role: 'admin' }] : []), ...humanMembers];
  const counts = teamAgentCounts(allMembers);
  const query = searchQuery.trim().toLowerCase();
  const teamHit =
    !query ||
    (team.name || '').toLowerCase().includes(query) ||
    (team.teamName || '').toLowerCase().includes(query) ||
    (team.description || '').toLowerCase().includes(query);

  const members = !query || teamHit
    ? allMembers
    : allMembers.filter(({ worker }) => worker.name.toLowerCase().includes(query));

  return (
    <Card role="region" aria-label={$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.1')} className={cn('flex min-h-0 flex-col overflow-hidden rounded-xl border bg-card py-0 shadow-none', className)}>
      <CardContent className="flex min-h-0 flex-1 flex-col gap-3 p-0">
        <header
          data-testid="team-topology-header"
          className="flex flex-wrap items-center gap-3 border-b px-4 py-3"
        >
          {onBack && (
            <Button
              variant="ghost"
              size="sm"
              className="min-h-11 shrink-0 gap-1 px-2 text-xs"
              onClick={onBack}
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              {$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.2')}
            </Button>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <Users className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <h2 className="truncate text-sm font-semibold" title={team.name}>{team.teamName || team.name}</h2>
              <PhaseBadge kind="team" phase={team.phase} className="shrink-0" />
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
              <span>{$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.3', counts.total)}</span>
              <span aria-hidden="true">·</span>
              <span>
                {$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.4', counts.ready, counts.total)}
              </span>
              {counts.sleeping > 0 && (
                <span className="text-status-waiting">{$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.5', counts.sleeping)}</span>
              )}
              {counts.abnormal > 0 && (
                <span className="inline-flex items-center gap-1 text-destructive">
                  <AlertTriangle className="size-3" aria-hidden="true" />
                  {$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.6', counts.abnormal)}
                </span>
              )}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
          <TeamAssistantButton team={team} />
          {onOpenMillforge && <Button
            variant="outline"
            size="sm"
            aria-label={$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.7')}
            title={(userLevel ?? 0) < 3 ? $t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.8') : $t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.9')}
            disabled={(userLevel ?? 0) < 3}
            onClick={() => onOpenMillforge(team)}
          ><WandSparkles className="size-3.5" aria-hidden="true" />{$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.10')}</Button>}
          {/* "View team details" gear (≥44px touch target): the section dispatches by layout —
              multi-column selects the team (persistent right column / dual drawer, no popup), single opens the full panel. */}
          <Button
            variant="outline"
            size="icon"
            className="min-h-11 min-w-11 shrink-0"
            aria-label={$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.11')}
            title={$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.12')}
            onClick={() => onOpenTeamSettings(team)}
          >
            <Settings className="size-4" aria-hidden="true" />
          </Button>
          </div>
        </header>

        {inlinePanel && inlinePanel !== 'users' ? <div className="flex min-h-0 flex-1 flex-col px-4 pb-4">
          <Button variant="ghost" size="sm" className="mb-3 w-fit" onClick={onCloseInlinePanel}><ArrowLeft />{$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.13')}</Button>
          <TeamSettingsPanel key={team.name} team={team} allTeams={allTeams} workers={workers ?? []} modelOptions={modelOptions} sessionIssue={sessionIssue} userLevel={userLevel ?? 0} onChanged={onChanged} initialTab={inlinePanel === 'agents' || inlinePanel === 'team-skills' ? 'agents' : 'basic'} />
        </div> : <Tabs key={team.name} defaultValue="overview" className="min-h-0 flex-1 gap-3 px-4 pb-4">
          <TabsList aria-label={$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.14')} className="shrink-0">
            <TabsTrigger value="overview">{$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.15')}</TabsTrigger>
            <TabsTrigger value="files">{$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.16')}</TabsTrigger>
          </TabsList>
          <TabsContent value="overview" className="min-h-0 space-y-5 overflow-y-auto overflow-x-hidden custom-scrollbar">
          <section aria-label={$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.17')} className="space-y-2">
            {description !== null ? <div className="space-y-2">
              <Textarea aria-label={$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.18')} value={description} onChange={event => setDescription(event.target.value)} disabled={updateTeam.isPending} />
              <div className="flex gap-2"><Button size="sm" disabled={updateTeam.isPending} onClick={() => void saveDescription()}>{$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.19')}</Button><Button size="sm" variant="ghost" disabled={updateTeam.isPending} onClick={() => setDescription(null)}>{$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.20')}</Button></div>
            </div> : <div className="flex items-start justify-between gap-2">
              <p className="text-sm leading-relaxed text-muted-foreground">{team.description || $t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.21')}</p>
              {(userLevel ?? 0) >= 3 && <Button size="sm" variant="ghost" onClick={() => setDescription(team.description || '')}>{$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.22')}</Button>}
            </div>}
            {editError && <p role="alert" className="text-xs text-destructive">{editError}</p>}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg bg-muted/30 p-3 text-xs">
              <div><dt className="text-muted-foreground">{$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.23')}</dt><dd className="mt-1 break-all">{team.name}</dd></div>
              <div><dt className="text-muted-foreground">{$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.24')}</dt><dd className="mt-1 break-all">{team.leaderName || $t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.25')}</dd></div>
              <div><dt className="text-muted-foreground">{$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.26')}</dt><dd className="mt-1">{$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.27', people.length, counts.total)}</dd></div>
              <div><dt className="text-muted-foreground">{$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.28')}</dt><dd className="mt-1">{team.workerIdleTimeout || $t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.29')}</dd></div>
            </dl>
          </section>
          <section aria-label={$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.30')} className="space-y-2">
          <h3 className="text-sm font-semibold">{$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.31')}<span className="ml-1 font-normal text-muted-foreground">{counts.total}</span></h3>
          {query && !teamHit && (
            <p className="px-1 pb-1 text-xs text-muted-foreground" role="status">
              {$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.32', members.length, allMembers.length)}
            </p>
          )}
          {(userLevel ?? 0) >= 3 && <div className="flex flex-wrap items-center gap-2 pt-2">
            <NativeSelect aria-label={$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.33')} value={newAgent} disabled={updateTeam.isPending || availableAgents.length === 0} className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-xs" onChange={event => setNewAgent(event.target.value)}>
              <option value="">{availableAgents.length ? $t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.34') : $t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.35')}</option>
              {availableAgents.map(worker => <option key={worker.name} value={worker.name}>{worker.name} · {worker.model}</option>)}
            </NativeSelect>
            <Button size="sm" variant="outline" disabled={!newAgent || updateTeam.isPending} onClick={() => void addAgent()}>{$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.36')}</Button>
          </div>}
          {members.length === 0 ? (
            <p className="px-2 py-8 text-center text-xs text-muted-foreground">
              {allMembers.length === 0 ? $t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.37') : $t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.38')}
            </p>
          ) : (
            <ul className="space-y-0.5" aria-label={$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.39', team.name)}>
              {members.map(({ worker, role }) => {
                const abnormal = isAbnormalPhase(worker.phase);
                const sessions = memberSessionCount(worker);
                const highlighted = highlightWorkerName === worker.name;
                const showEnsureReady = (userLevel ?? 0) >= 3 && shouldShowEnsureReady(worker.phase);
                return (
                  <li key={worker.name} className="min-w-0">
                    <div
                      role="button"
                      tabIndex={0}
                      data-worker-name={worker.name}
                      data-role={role}
                      data-highlighted={highlighted || undefined}
                      onClick={() => onOpenWorker(worker)}
                      onKeyDown={(event) => {
                        if (event.key !== 'Enter' && event.key !== ' ') return;
                        event.preventDefault();
                        onOpenWorker(worker);
                      }}
                      className={`flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                        highlighted
                          ? 'border-border bg-muted/50'
                          : 'border-transparent hover:bg-muted/50'
                      }`}
                    >
                      <Avatar className="size-7 shrink-0">
                        <AvatarFallback className="text-xs">
                          {worker.name.slice(0, 1).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <span className="min-w-0 flex-1">
                      <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span
                          className={`truncate text-xs hover:underline ${role === 'leader' ? 'font-semibold' : 'font-medium'}`}
                        >
                          {worker.name}
                        </span>
                        <Badge
                          variant="outline"
                          className="shrink-0 border-border bg-muted/40 text-xs text-muted-foreground"
                        >
                          {ROLE_LABELS[role]}
                        </Badge>
                      </span>
                      <span className="mt-1 block truncate text-xs text-muted-foreground" title={`${worker.runtime} · ${worker.model}`}>{worker.runtime} · {worker.model}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                        {worker.runningTaskCount != null && worker.runningTaskCount > 0 && (
                          <span className="tabular-nums">{$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.40', worker.runningTaskCount)}</span>
                        )}
                        {sessions !== undefined && (
                          <span className="tabular-nums">{$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.41', sessions)}</span>
                        )}
                        {abnormal && (
                          <span className="inline-flex items-center gap-0.5 text-destructive">
                            <AlertTriangle className="size-3" aria-hidden="true" />
                            {$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.42')}
                          </span>
                        )}
                        <PhaseBadge kind="worker" phase={worker.phase} />
                      </span>
                      {showEnsureReady && <MemberEnsureReadyButton workerName={worker.name} />}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          </section>
          <section aria-label={$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.43')} className="space-y-2 border-t pt-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">{$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.44')}<span className="ml-1 font-normal text-muted-foreground">{people.length}</span></h3>
              {onOpenMembers && (userLevel ?? 0) >= 3 && <Button size="sm" variant="outline" onClick={inlinePanel === 'users' ? onCloseInlinePanel : onOpenMembers}>{inlinePanel === 'users' ? $t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.45') : $t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.46')}</Button>}
            </div>
            {inlinePanel === 'users' ? <TeamUsersPanel key={team.name} team={team} onChanged={onChanged} /> : <>
            <ul className="space-y-1" aria-label={$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.47')}>
              {people.map(person => {
                const displayName = humans.find(human => human.name === person.name)?.displayName || person.name;
                return <li key={person.name} className="flex items-center gap-2 py-2 text-xs">
                <AccountAvatar kind="human" name={person.name} className="size-7 shrink-0" />
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{displayName}</span>{displayName !== person.name && <span className="block truncate text-muted-foreground">{person.name}</span>}</span>
                <Badge variant="outline">{person.role === 'admin' ? $t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.48') : person.role === 'coordinator' ? $t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.49') : $t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.50')}</Badge>
              </li>; })}
            </ul>
            {humansQuery.isError && <p role="alert" className="text-xs text-muted-foreground">{$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.51')}</p>}
            {people.length === 0 && <p className="py-2 text-xs text-muted-foreground">{$t('components.dashboard.sections.team-agents.interactive-team-topology.InteractiveTeamTopology.52')}</p>}
            </>}
          </section>
          </TabsContent>
          <TabsContent value="files" className="min-h-0 overflow-hidden">
            <FilesBrowserPanel scope={{ team: team.name }} readOnly />
          </TabsContent>
        </Tabs>}
      </CardContent>
    </Card>
  );
}
