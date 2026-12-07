'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale } from '@/lib/dashboard-locale';
import { useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Rocket } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { SectionHeader } from '@/components/dashboard/section-header';
import { OverflowText } from '@/components/dashboard/overflow-text';
import { ListPagination, useListPagination } from '@/components/dashboard/list-pagination';
import { ApiErrorState } from '@/components/dashboard/api-error-state';
import { useCreateTeam, useCreateWorker, useDeleteTeam } from '@/hooks/use-agentteams-mutations';
import { useHumans } from '@/hooks/use-agentteams-humans';
import { useModelSelection } from '@/hooks/use-model-selection';
import { useTeams } from '@/hooks/use-agentteams-teams';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useSearch } from '@/lib/search-context';
import { currentHashParams, hashForSection, type TeamAgentsTab } from '@/lib/nav-hash';
import type { CreateTeamRequest, CreateWorkerRequest } from '@/lib/agentteams-api';
import { teamHumanMembers } from '@/lib/agentteams-api';
import { TeamCreateDialog } from '../teams/team-create-dialog';
import { TeamDeleteDialog } from '../teams/team-delete-dialog';
import { DevelopmentSquadDialog } from '../teams/development-squad-dialog';
import { TeamSettingsPanel } from '../teams/team-settings-panel';
import { MillforgeDialog } from '../teams/millforge/millforge-dialog';
import { WorkerCreateDialog } from '../workers/worker-create-dialog';
import { WorkerDetailPanel } from '../workers/worker-detail-panel';
import { filterTeamRows, teamMemberWorkers, teamAgentsInitialIntentFromHash } from './team-agents-logic';
import { MemberPreview } from './member-preview';
import { AgentSummaryCard, HumanSummaryCard, ResourceIdentity } from './resource-summary-card';
import { TeamAgentsWorkbench } from './team-agents-workbench';
import { isDesktopHover } from '@/lib/desktop-interactions';
import { workerDisplayName } from '@/lib/worker-display-name';
import { openChatRoom } from '@/lib/open-chat-room';

const RESOURCE_CARD_GRID = 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] items-start gap-5';

const EMPTY_TEAM: CreateTeamRequest = { name: '', leader: { name: '' }, workerNames: [] };
const EMPTY_WORKER: CreateWorkerRequest = { name: '', runtime: 'codex' };

function openResource(hash: string) {
  window.location.hash = hash;
}

function readLocation() {
  const params = currentHashParams();
  return {
    tab: (typeof window === 'undefined' ? 'teams' : teamAgentsInitialIntentFromHash(window.location.hash)) as TeamAgentsTab,
    team: params?.get('team') ?? null, agent: params?.get('agent') ?? null,
    edit: params?.get('edit') === 'true', view: params?.get('view') ?? null,
  };
}

export function AgentsSection() { return <TeamAgentsSection view="agents" />; }
export function TeamsSection() { return <TeamAgentsSection view="teams" />; }

export function TeamAgentsSection({ view }: { view?: TeamAgentsTab } = {}) {
  const { t: translate } = useDashboardLocale();
  const teamsQuery = useTeams();
  const workersQuery = useWorkers();
  const { data: humans } = useHumans();
  const { searchQuery } = useSearch();
  const { isConnected, userLevel } = useAgentTeamsStore();
  const { options: modelOptions, sessionIssue, isLoading: modelsLoading } = useModelSelection();
  const queryClient = useQueryClient();
  const createTeam = useCreateTeam();
  const createWorker = useCreateWorker();
  const deleteTeam = useDeleteTeam();
  const [location, setLocation] = useState<ReturnType<typeof readLocation>>({ tab: view ?? 'teams', team: null, agent: null, edit: false, view: null });
  const [search, setSearch] = useState('');
  const [teamView, setTeamView] = useState<'cards' | 'topology'>('cards');
  const [createTeamOpen, setCreateTeamOpen] = useState(false);
  const [deleteTeamName, setDeleteTeamName] = useState<string | null>(null);
  const [developmentSquadOpen, setDevelopmentSquadOpen] = useState(false);
  const [createWorkerOpen, setCreateWorkerOpen] = useState(false);
  const [newTeam, setNewTeam] = useState<CreateTeamRequest>(EMPTY_TEAM);
  const [newWorker, setNewWorker] = useState<CreateWorkerRequest>(EMPTY_WORKER);
  const [millforgeTeam, setMillforgeTeam] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => {
      const next = { ...readLocation(), ...(view ? { tab: view } : {}) };
      setLocation(next);
      let stored: string | null = null;
      try { stored = window.localStorage.getItem('teamAgents.view'); } catch { /* Non-persistent browser. */ }
      setTeamView(view === 'teams' && (next.view === 'topology' || next.view !== 'cards' && stored === 'topology') ? 'topology' : 'cards');
    };
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, [view]);

  function navigate(tab: TeamAgentsTab, kind?: 'team' | 'agent', name?: string, edit = false) {
    const params = new URLSearchParams();
    if (kind && name) params.set(kind, name);
    if (edit) params.set('edit', 'true');
    openResource(`${hashForSection(tab === 'agents' ? 'workers' : 'teams')}${params.size ? `?${params}` : ''}`);
    setLocation(readLocation());
  }
  function switchView(next: 'cards' | 'topology') {
    try { window.localStorage.setItem('teamAgents.view', next); } catch { /* Non-persistent browser. */ }
    const params = new URLSearchParams(currentHashParams()?.toString() ?? '');
    if (next === 'topology') params.set('view', 'topology');
    else for (const key of ['view', 'team', 'agent', 'manager', 'edit', 'panel', 'inspect', 'tab']) params.delete(key);
    setTeamView(next);
    openResource(`${hashForSection('teams')}${params.size ? `?${params}` : ''}`);
    setLocation({ ...readLocation(), ...(view ? { tab: view } : {}) });
  }

  function refresh() {
    void teamsQuery.refetch();
    for (const key of ['agentteams-workers', 'agentteams-humans']) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
  }

  const teams = teamsQuery.data ?? [];
  const workers = workersQuery.data ?? [];
  const query = `${searchQuery} ${search}`.trim().toLowerCase();
  const teamRows = filterTeamRows(teams, workers, query);
  const allAgents = [
    ...workers.map((worker) => ({ ...worker, kind: 'agent' as const, label: teams.some((team) => team.leaderName === worker.name) ? tr('团队负责人 · Leader') : tr('执行成员 · Worker') })),
  ].sort((a, b) => a.name.localeCompare(b.name));
  const agents = allAgents.filter((agent) => [workerDisplayName(agent), agent.name, agent.model, agent.runtime, agent.team].some((value) => value?.toLowerCase().includes(query)));
  const teamPage = useListPagination(teamRows, 12, `${location.tab}:${query}`);
  const agentPage = useListPagination(agents, 12, `${location.tab}:${query}`);
  const selectedTeam = teams.find((team) => team.name === location.team);
  const selectedWorker = workers.find((worker) => worker.name === location.agent);
  const isDetail = Boolean(location.team || location.agent);
  const forgingTeam = teams.find((team) => team.name === millforgeTeam);

  function humanChip(name: string) {
    const human = humans?.find((item) => item.name === name);
    const onView = () => openResource(`${hashForSection('humans')}?human=${encodeURIComponent(name)}`);
    return <MemberPreview key={name} name={name} label={human?.displayName} onOpen={onView}>
      <HumanSummaryCard name={name} human={human} onView={onView} />
    </MemberPreview>;
  }
  function agentChip(name: string) {
    const agent = allAgents.find((item) => item.kind === 'agent' && item.name === name)
      ?? { name, model: '', runtime: '', phase: '', team: '', kind: 'agent' as const, label: 'Worker' };
    const onView = () => navigate('agents', 'agent', name);
    return <MemberPreview key={name} name={name} label={workerDisplayName(agent)} onOpen={onView}>
      <AgentSummaryCard agent={agent} onView={onView} onEdit={() => navigate('agents', 'agent', name, true)} />
    </MemberPreview>;
  }
  function memberList(names: string[], renderMember: (_name: string) => ReactNode, label: string, title: string) {
    return <div className={`grid min-w-0 items-center gap-1.5 ${names.length > 2 ? 'grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]' : 'grid-cols-2'}`}>
      {names.slice(0, 2).map(renderMember)}
      {names.length > 2 && <MemberPreview name={label} label={`… +${names.length - 2}`} ariaLabel={translate('展开{1}', { 1: String(label) })}>
        <div className="p-4"><h3 className="mb-3 truncate text-sm font-medium">{title} · {names.length}</h3><div className="grid max-h-64 gap-2 overflow-y-auto">{names.map(renderMember)}</div></div>
      </MemberPreview>}
    </div>;
  }

  if ((teamsQuery.isError || workersQuery.isError) && !isConnected) return <ApiErrorState />;

  const isTopology = view === 'teams' && teamView === 'topology';
  const deploySquadAction = location.tab === 'teams' && (<Button size="sm" variant="outline" disabled={!isConnected} onClick={() => setDevelopmentSquadOpen(true)}><Rocket className="mr-1 size-4" aria-hidden="true" />{translate('部署开发小队')}</Button>);
  const controls = <div className="flex min-w-0 flex-wrap items-center gap-3">{!view && <Tabs value={location.tab} onValueChange={(value) => navigate(value as TeamAgentsTab)}><TabsList aria-label={translate('资源分类')}>
        <TabsTrigger value="teams">{translate('团队')} <span className="text-muted-foreground tabular-nums">{teams.length}</span></TabsTrigger>
        <TabsTrigger value="agents">Agent <span className="text-muted-foreground tabular-nums">{workers.length}</span></TabsTrigger>
      </TabsList></Tabs>}
        <Input className="h-9 w-72 max-w-full" aria-label={translate('搜索团队或 Agent')} placeholder={location.tab === 'teams' ? translate('搜索团队或成员…') : translate('搜索名称、模型或运行时…')} value={search} onChange={(event) => setSearch(event.target.value)} />
        {view === 'teams' && (
          <div role="group" aria-label={translate('团队视图')} className="inline-flex shrink-0 rounded-lg border p-0.5">
            <Button size="sm" variant={teamView === 'cards' ? 'secondary' : 'ghost'} aria-pressed={teamView === 'cards'} onPointerEnter={event => { if (isDesktopHover(event)) switchView('cards'); }} onClick={() => switchView('cards')}>{translate('卡片')}</Button>
            <Button size="sm" variant={teamView === 'topology' ? 'secondary' : 'ghost'} aria-pressed={teamView === 'topology'} onPointerEnter={event => { if (isDesktopHover(event)) switchView('topology'); }} onClick={() => switchView('topology')}>{translate('拓扑')}</Button>
          </div>
        )}
      </div>;

  return <div className="space-y-4" data-testid="team-agents-section">
    {!isTopology && <SectionHeader title={view === 'agents' ? 'Agent' : view === 'teams' ? translate('团队') : translate('团队与 Agent')} onRefresh={refresh} isRefreshing={teamsQuery.isRefetching}
      meta={!isDetail && controls}
      actions={isDetail ? <Button size="sm" variant="outline" onClick={() => navigate(location.tab)}>{translate('返回列表')}</Button> :
        <div className="flex gap-2">
          {deploySquadAction}
          <Button size="sm" onClick={() => location.tab === 'teams' ? setCreateTeamOpen(true) : setCreateWorkerOpen(true)}>{location.tab === 'teams' ? translate('创建团队') : translate('创建 Agent')}</Button>
        </div>} />}

    {isTopology ? <TeamAgentsWorkbench toolbar={controls} extraActions={deploySquadAction} search={search} /> : isDetail ? <div className="flex h-[calc(100dvh-15rem)] min-h-[420px] flex-col rounded-xl border bg-card">
      {!selectedWorker && <div className="flex items-center justify-between gap-3 border-b px-5 py-3">
        <h2 className="min-w-0 font-medium"><OverflowText text={`${location.edit ? tr('编辑') : tr('主页')} · ${selectedTeam?.teamName || location.team || location.agent}`} /></h2>
        {selectedTeam && <Button size="sm" variant="outline" onClick={() => setMillforgeTeam(selectedTeam.name)}>{translate('千锻 · 团队配置')}</Button>}
      </div>}
      {selectedTeam ? <TeamSettingsPanel key={selectedTeam.name} team={selectedTeam} allTeams={teams} workers={workers} modelOptions={modelOptions} sessionIssue={sessionIssue} userLevel={userLevel} onChanged={refresh} onDeleted={() => navigate('teams')} /> :
        selectedWorker ? <WorkerDetailPanel key={selectedWorker.name} worker={selectedWorker} modelOptions={modelOptions} sessionIssue={sessionIssue} userLevel={userLevel} className="min-h-0 flex-1" onChanged={refresh} onDeleted={() => navigate('agents')} /> :
            <p className="p-6 text-sm text-muted-foreground">{teamsQuery.isLoading || workersQuery.isLoading ? translate('正在加载…') : translate('未找到该资源，请返回列表刷新。')}</p>}
    </div> : <>
      {teamsQuery.isLoading || workersQuery.isLoading ? <div className="grid gap-4 md:grid-cols-2">{[0, 1].map((item) => <div key={item} className="h-56 rounded-xl border bg-muted/30 animate-pulse" />)}</div> :
        location.tab === 'teams' ? <div className={RESOURCE_CARD_GRID} aria-label={translate('团队卡片')}>
          {teamPage.items.map(({ team }) => {
            const members = [...new Set([...teamHumanMembers(team).map((member) => member.name), ...(humans ?? []).filter((human) => human.accessibleTeams?.includes(team.name)).map((human) => human.name)])].filter((name) => name !== team.admin?.name).sort((a, b) => a.localeCompare(b));
            const teamWorkers = teamMemberWorkers(team, workers).filter((worker) => worker.name !== team.leaderName);
            const humanNames = [...(team.admin?.name ? [team.admin.name] : []), ...members];
            const agentNames = [...(team.leaderName ? [team.leaderName] : []), ...teamWorkers.map(worker => worker.name)];
            return <Card key={team.name} className="min-w-0 w-full max-w-[360px] gap-0 overflow-hidden rounded-2xl border-border/80 py-0 shadow-sm transition-shadow hover:shadow-md"><CardContent className="space-y-3 p-4">
              <ResourceIdentity name={team.teamName || team.name} role={tr('团队 · {1} 人 · {2} Agent', { 1: String(members.length + (team.admin?.name ? 1 : 0)), 2: String(teamWorkers.length + (team.leaderName ? 1 : 0)) })} kind="team" phase={team.phase} onView={() => navigate('teams', 'team', team.name)} />
              {team.description && <OverflowText text={team.description} multiline className="text-xs leading-5 text-muted-foreground" />}
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 gap-y-3 text-sm">
                <dt className="pt-1 text-muted-foreground">{translate('成员 ·')} {humanNames.length}</dt><dd className="h-7 min-w-0">{humanNames.length ? memberList(humanNames, humanChip, tr('{1}的成员', { 1: String(team.teamName || team.name) }), tr('成员')) : translate('暂无成员')}</dd>
                <dt className="pt-1 text-muted-foreground">Agent · {agentNames.length}</dt><dd className="h-7 min-w-0">{agentNames.length ? memberList(agentNames, agentChip, tr('{1}的 Agent', { 1: String(team.teamName || team.name) }), 'Agent') : translate('暂无 Agent')}</dd>
                <dt className="pt-1 text-muted-foreground">Team Admin</dt><dd className="h-7 min-w-0">{team.admin?.name ? humanChip(team.admin.name) : translate('未设置')}</dd>
                <dt className="pt-1 text-muted-foreground">Leader</dt><dd className="h-7 min-w-0">{team.leaderName ? agentChip(team.leaderName) : translate('未设置')}</dd>
              </dl>
            </CardContent>
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border/60 px-5 py-3">
                <Button variant="outline" size="sm" onClick={() => navigate('teams', 'team', team.name)}>{translate('详情')}</Button>
                <Button variant="outline" size="sm" onClick={() => navigate('teams', 'team', team.name, true)}>{translate('编辑')}</Button>
                {userLevel >= 3 && <Button variant="outline" size="sm" className="text-destructive hover:text-destructive"
                  aria-label={translate('删除团队 {1}', { 1: String(team.teamName || team.name) })} onClick={() => setDeleteTeamName(team.name)}>{translate('删除')}</Button>}
              </div>
            </Card>;
          })}
          {teamRows.length === 0 && <p className="py-12 text-sm text-muted-foreground">{query ? translate('没有匹配的团队') : translate('暂无团队，创建团队开始协作。')}</p>}
        </div> : <div className={RESOURCE_CARD_GRID} aria-label={translate('Agent 卡片')}>
          {agentPage.items.map((agent) => <AgentSummaryCard key={`${agent.kind}-${agent.name}`} agent={agent}
            onView={() => navigate('agents', agent.kind, agent.name)}
            onEdit={() => navigate('agents', agent.kind, agent.name, true)} />)}
          {agents.length === 0 && <p className="py-12 text-sm text-muted-foreground">{query ? translate('没有匹配的 Agent') : translate('暂无 Agent')}</p>}
        </div>}
      {!teamsQuery.isLoading && !workersQuery.isLoading && <ListPagination {...(location.tab === 'teams' ? teamPage : agentPage)} label={location.tab === 'teams' ? translate('团队') : 'Agent'} />}
    </>}

    {userLevel >= 3 && deleteTeamName && <TeamDeleteDialog
      teamName={deleteTeamName}
      deleting={deleteTeam.isPending}
      onCancel={() => setDeleteTeamName(null)}
      onConfirm={() => deleteTeam.mutate(deleteTeamName, { onSuccess: () => setDeleteTeamName(null) })}
    />}

    <DevelopmentSquadDialog open={developmentSquadOpen} onOpenChange={setDevelopmentSquadOpen} onRequested={result => {
      setDevelopmentSquadOpen(false);
      openChatRoom(result.roomId);
    }} />

    <TeamCreateDialog open={createTeamOpen} onOpenChange={setCreateTeamOpen} value={newTeam} onChange={setNewTeam} isPending={createTeam.isPending} workers={workers} modelOptions={modelOptions} sessionIssue={sessionIssue} onWorkerCreated={refresh}
      onSubmit={() => createTeam.mutate(newTeam, { onSuccess: (created) => { setCreateTeamOpen(false); setNewTeam(EMPTY_TEAM); if (created?.name) navigate('teams', 'team', created.name); } })} />
    <WorkerCreateDialog open={createWorkerOpen} onOpenChange={setCreateWorkerOpen} value={newWorker} onChange={setNewWorker} isPending={createWorker.isPending} modelOptions={modelOptions} sessionIssue={sessionIssue} modelsLoading={modelsLoading}
      onSubmit={() => createWorker.mutate(newWorker, { onSuccess: (created) => { setCreateWorkerOpen(false); setNewWorker(EMPTY_WORKER); if (created?.name) navigate('agents', 'agent', created.name); } })} />
    {forgingTeam && <MillforgeDialog open team={forgingTeam} workers={workers} canInstall={userLevel >= 3} modelAliases={modelOptions.map((option) => option.alias)} onOpenChange={(open) => !open && setMillforgeTeam(null)} onInjected={refresh} />}
  </div>;
}
