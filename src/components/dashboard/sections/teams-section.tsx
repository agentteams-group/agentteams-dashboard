'use client';

import { useState, useMemo, useCallback } from 'react';
import { Plus, Users, ArrowUpDown, LayoutGrid, List, X } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { SectionEmptyState } from '@/components/dashboard/section-empty-state';
import { Button } from '@/components/ui/button';
import { ResourceListMenu } from '@/components/dashboard/resource-list-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useTeams } from '@/hooks/use-agentteams-teams';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { useCreateTeam, useDeleteTeam, useUpdateTeam } from '@/hooks/use-agentteams-mutations';
import { useModelSelection } from '@/hooks/use-model-selection';
import { useQueryClient } from '@tanstack/react-query';
import { useSearch } from '@/lib/search-context';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useViewMode } from '@/lib/use-view-mode';
import { ApiErrorState } from '@/components/dashboard/api-error-state';
import { SectionHeader } from '@/components/dashboard/section-header';
import { ConfirmDeleteDialog } from '@/components/dashboard/confirm-delete-dialog';
import { toast } from 'sonner';
import { formatErrorMessage } from '@/lib/api-error';
import type { CreateTeamRequest, UpdateTeamRequest, TeamResponse, WorkerResponse } from '@/lib/agentteams-api';
import { pickLlmTuningSet } from '@/lib/llm-tuning';
import { ITEMS_PER_PAGE, SORT_OPTIONS, type SortKey } from './teams/team-types';
import {
  filterTeams,
  getAvailableWorkers,
  paginateTeams,
  sortTeams,
} from './teams/team-selectors';
import { TeamCard } from './teams/team-card';
import { TeamTable } from './teams/team-table';
import { TeamCreateDialog } from './teams/team-create-dialog';
import { TeamEditDialog, type TeamEditForm } from './teams/team-edit-dialog';
import { TeamDrawer } from './teams/team-drawer';
import { TeamTopologyDialog } from './teams/team-topology-dialog';
import { PaginationFooter } from './teams/team-pagination';
import { $t } from '@/lib/i18n';

function TeamsSkeleton({ viewMode }: { viewMode: 'card' | 'table' | 'compact' }) {
  if (viewMode === 'card') {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <Card key={i} className="glass-card">
            <CardContent className="p-4 space-y-3">
              <div className="h-5 w-32 rounded shimmer" />
              <div className="h-4 w-24 rounded shimmer" />
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }
  return (
    <Card className="glass-card">
      <CardContent className="p-4 space-y-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-8 w-full rounded shimmer" />
        ))}
      </CardContent>
    </Card>
  );
}

function EmptyState({ hasQuery, onCreate }: { hasQuery: boolean; onCreate: () => void }) {
  return (
    <Card className="glass-card">
      <CardContent className="p-0">
        <SectionEmptyState
          icon={Users}
          title={hasQuery ? $t('components.dashboard.sections.teams-section.EmptyState.1') : $t('components.dashboard.sections.teams-section.EmptyState.2')}
          // No search match does not mean there are none: a filtered-empty page does not push "创建第一个".
          action={hasQuery ? undefined : { label: $t('components.dashboard.sections.teams-section.EmptyState.3'), onClick: onCreate }}
        />
      </CardContent>
    </Card>
  );
}

export function TeamsSection() {
  const { data: teams, isLoading, isError, refetch, isRefetching } = useTeams();
  const { data: workers } = useWorkers();
  const queryClient = useQueryClient();
  const { options: modelOptions, sessionIssue } = useModelSelection();
  const { searchQuery } = useSearch();
  const { isConnected, userLevel } = useAgentTeamsStore();
  const createTeam = useCreateTeam();
  const deleteTeam = useDeleteTeam();
  const updateTeam = useUpdateTeam();

  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [detailTeam, setDetailTeam] = useState<TeamResponse | null>(null);
  const [editTeam, setEditTeam] = useState<TeamResponse | null>(null);
  const [topologyTeam, setTopologyTeam] = useState<TeamResponse | null>(null);

  const [newTeam, setNewTeam] = useState<CreateTeamRequest>({
    name: '',
    leader: { name: '' },
    workerNames: [],
  });
  const [editForm, setEditForm] = useState<TeamEditForm>({});

  const [sortKey, setSortKey] = useState<SortKey>('name');
  const { viewMode, handleViewModeChange } = useViewMode('card');
  const [currentPage, setCurrentPage] = useState(1);

  const [addWorkerPopoverOpen, setAddWorkerPopoverOpen] = useState<string | null>(null);
  const [deletingTeamNames, setDeletingTeamNames] = useState<Set<string>>(new Set());
  const [deleteError, setDeleteError] = useState<{
    team: string;
    message: string;
    kind: 'error' | 'warning';
  } | null>(null);

  const filteredTeams = useMemo(() => filterTeams(teams, searchQuery), [teams, searchQuery]);
  const sortedTeams = useMemo(() => sortTeams(filteredTeams, sortKey), [filteredTeams, sortKey]);
  const { items: paginatedTeams, totalPages, safePage } = useMemo(
    () => paginateTeams(sortedTeams, currentPage, ITEMS_PER_PAGE),
    [sortedTeams, currentPage],
  );

  const pageSection = (
    <PaginationFooter
      pageKey={`${searchQuery}|${sortKey}`}
      currentPage={safePage}
      totalPages={totalPages}
      totalItems={sortedTeams.length}
      label={$t('components.dashboard.sections.teams-section.TeamsSection.1')}
      onChange={setCurrentPage}
    />
  );

  const getAvailableFor = useCallback(
    (teamName: string, currentWorkerNames: string[]) =>
      getAvailableWorkers(workers, teamName, currentWorkerNames),
    [workers],
  );

  const handleExport = useCallback(() => {
    if (!teams) return;
    const data = JSON.stringify(teams, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agentteams-teams-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success($t('components.dashboard.sections.teams-section.TeamsSection.2'));
  }, [teams]);

  const handleCreate = useCallback(() => {
    createTeam.mutate(newTeam, {
      onSuccess: () => {
        setCreateOpen(false);
        setNewTeam({ name: '', leader: { name: '' }, workerNames: [] });
      },
    });
  }, [createTeam, newTeam]);

  const handleDelete = useCallback(() => {
    if (!deleteTarget) return;
    const teamName = deleteTarget;
    setDeletingTeamNames((previous) => new Set([...previous, teamName]));
    setAddWorkerPopoverOpen(null);
    setDeleteTarget(null);
    deleteTeam.mutate(teamName, {
      onSuccess: () => {
        setDeleteError(null);
        setDeletingTeamNames((previous) => {
          const next = new Set(previous);
          next.delete(teamName);
          return next;
        });
        // Verify the delete actually landed on the controller: re-fetch the
        // list after a short settling window. If the team still shows up, the
        // controller either rejected the delete asynchronously or the room /
        // workers are still converging, so surface it instead of silently
        // showing the optimistic removal.
        window.setTimeout(() => {
          void refetch().then((result) => {
            const stillExists = result.data?.some((team) => team.name === teamName);
            if (stillExists) {
              setDeleteError({
                team: teamName,
                message: $t('components.dashboard.sections.teams-section.TeamsSection.3'),
                kind: 'warning',
              });
              toast.warning($t('components.dashboard.sections.teams-section.TeamsSection.4', teamName));
            }
          });
        }, 2000);
      },
      onError: (err) => {
        setDeleteError({ team: teamName, message: formatErrorMessage(err), kind: 'error' });
        setDeletingTeamNames((previous) => {
          const next = new Set(previous);
          next.delete(teamName);
          return next;
        });
      },
    });
  }, [deleteTarget, deleteTeam, refetch]);

  const openEdit = useCallback((team: TeamResponse) => {
    setEditTeam(team);
    setEditForm({
      name: team.name,
      teamName: team.teamName || '',
      description: team.description || '',
      leader: team.leaderName ? { name: team.leaderName } : null,
      workerNames: team.workerNames || [],
      // Read back team-level LLM default; empty strings stay out of the form (so whole-object overwrite does not write unset items as "clear").
      ...pickLlmTuningSet(team),
    });
  }, []);

  const closeEdit = useCallback(() => {
    setEditTeam(null);
    setEditForm({});
  }, []);

  const handleUpdate = useCallback(() => {
    if (!editTeam) return;
    const { name: _ignored, ...data } = editForm;
    void _ignored;
    updateTeam.mutate(
      { name: editTeam.name, data: data as UpdateTeamRequest },
      { onSuccess: closeEdit },
    );
  }, [editForm, editTeam, updateTeam, closeEdit]);

  const handleAddWorker = useCallback(
    (teamName: string, workerName: string) => {
      const team = teams?.find((t) => t.name === teamName);
      if (!team) return;
      const next = [...(team.workerNames || []), workerName];
      updateTeam.mutate(
        { name: teamName, data: { workerNames: next, leader: team.leaderName ? { name: team.leaderName } : null } },
        {
          onSuccess: () => {
            toast.success($t('components.dashboard.sections.teams-section.TeamsSection.5', workerName, teamName));
            setAddWorkerPopoverOpen(null);
          },
        },
      );
    },
    [teams, updateTeam],
  );

  const workersList: WorkerResponse[] = workers || [];
  // While the drawer is open follow list refreshes (member/phase/model reflected right after saving, no reopen needed).
  const liveDetailTeam = detailTeam
    ? (teams?.find((team) => team.name === detailTeam.name) ?? detailTeam)
    : null;

  if (isError && !isConnected) {
    return <ApiErrorState />;
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title={$t('components.dashboard.sections.teams-section.TeamsSection.6', teams ? ` · ${teams.length}` : '')}
        description={$t('components.dashboard.sections.teams-section.TeamsSection.7')}
        isLive={isConnected}
        onRefresh={() => refetch()}
        isRefreshing={isRefetching}
        actions={
          <div className="flex gap-2">
            <ResourceListMenu label={$t('components.dashboard.sections.teams-section.TeamsSection.8')} items={[
              { label: $t('components.dashboard.sections.teams-section.TeamsSection.9'), onSelect: handleExport, disabled: !teams || teams.length === 0 },
            ]} />
            <Button
              size="sm"
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="w-4 h-4 mr-1" aria-hidden="true" />
              {$t('components.dashboard.sections.teams-section.TeamsSection.10')}
            </Button>
          </div>
        }
      />

      {deleteError && (
        <div
          role="alert"
          className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
            deleteError.kind === 'error'
              ? 'border-destructive/30 bg-destructive/10 text-destructive'
              : 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400'
          }`}
        >
          <p className="leading-relaxed break-all">
            <span className="font-medium">
              {$t('components.dashboard.sections.teams-section.TeamsSection.13', deleteError.team, deleteError.kind === 'error' ? $t('components.dashboard.sections.teams-section.TeamsSection.11') : $t('components.dashboard.sections.teams-section.TeamsSection.12'))}
            </span>
            {deleteError.message}
          </p>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 w-6 shrink-0 p-0"
            onClick={() => setDeleteError(null)}
            aria-label={$t('components.dashboard.sections.teams-section.TeamsSection.14')}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      )}

      {sortedTeams.length > 0 && (
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <ArrowUpDown className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
            <Select value={sortKey} onValueChange={(v) => setSortKey(v as SortKey)}>
              <SelectTrigger className="w-[140px] h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SORT_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-3">
            <Tabs value={viewMode} onValueChange={handleViewModeChange}>
              <TabsList className="h-8">
                <TabsTrigger value="card" className="px-2 py-1 text-xs gap-1">
                  <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                  {$t('components.dashboard.sections.teams-section.TeamsSection.15')}
                </TabsTrigger>
                <TabsTrigger value="table" className="px-2 py-1 text-xs gap-1">
                  <List className="w-3.5 h-3.5" aria-hidden="true" />
                  {$t('components.dashboard.sections.teams-section.TeamsSection.16')}
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
        </div>
      )}

      {isLoading ? (
        <TeamsSkeleton viewMode={viewMode} />
      ) : sortedTeams.length === 0 ? (
        <EmptyState hasQuery={!!searchQuery} onCreate={() => setCreateOpen(true)} />
      ) : (
        <>
          {viewMode === 'card' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {paginatedTeams.map((team, i) => (
                <TeamCard
                  key={team.name}
                  team={team}
                  index={i}
                  availableWorkers={getAvailableFor(team.name, team.workerNames || [])}
                  isAddWorkerOpen={addWorkerPopoverOpen === team.name}
                  onAddWorkerPopoverChange={(open) =>
                    setAddWorkerPopoverOpen(open ? team.name : null)
                  }
                  onView={setDetailTeam}
                  onEdit={openEdit}
                  onDelete={setDeleteTarget}
                  onAddWorker={handleAddWorker}
                  onShowTopology={setTopologyTeam}
                  isDeleting={deletingTeamNames.has(team.name)}
                />
              ))}
            </div>
          ) : (
            <TeamTable
              teams={paginatedTeams}
              getAvailableFor={getAvailableFor}
              isAddWorkerOpen={(name) => addWorkerPopoverOpen === name}
              onAddWorkerPopoverChange={(name, open) =>
                setAddWorkerPopoverOpen(open ? name : null)
              }
              onView={setDetailTeam}
              onEdit={openEdit}
              onDelete={setDeleteTarget}
              onAddWorker={handleAddWorker}
              onShowTopology={setTopologyTeam}
              deletingTeamNames={deletingTeamNames}
            />
          )}
          {pageSection}
        </>
      )}

      <TeamCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        value={newTeam}
        onChange={setNewTeam}
        isPending={createTeam.isPending}
        onSubmit={handleCreate}
        workers={workersList}
        modelOptions={modelOptions}
        sessionIssue={sessionIssue}
        onWorkerCreated={() =>
          void queryClient.invalidateQueries({ queryKey: ['agentteams-workers'] })
        }
      />

      <TeamEditDialog
        open={!!editTeam}
        teamName={editTeam?.name ?? null}
        value={editForm}
        onChange={setEditForm}
        isPending={updateTeam.isPending}
        onOpenChange={(open) => !open && closeEdit()}
        onSubmit={handleUpdate}
        workers={workersList}
      />

      <TeamDrawer
        team={liveDetailTeam}
        allTeams={teams || []}
        workers={workersList}
        modelOptions={modelOptions}
        sessionIssue={sessionIssue}
        userLevel={userLevel}
        onOpenChange={(open) => !open && setDetailTeam(null)}
        onChanged={() => {
          void refetch();
          void queryClient.invalidateQueries({ queryKey: ['agentteams-workers'] });
        }}
        onDeleted={() => {
          setDetailTeam(null);
          void refetch();
        }}
      />

      <TeamTopologyDialog
        team={topologyTeam}
        workers={workersList}
        onOpenChange={(open) => !open && setTopologyTeam(null)}
      />

      <ConfirmDeleteDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        resourceType={$t('components.dashboard.sections.teams-section.TeamsSection.17')}
        itemName={deleteTarget ?? ''}
        onConfirm={handleDelete}
        isLoading={deleteTeam.isPending}
      />
    </div>
  );
}
