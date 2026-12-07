'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale } from '@/lib/dashboard-locale';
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
  const { t: translate } = useDashboardLocale();
  return (
    <Card className="glass-card">
      <CardContent className="p-0">
        <SectionEmptyState
          icon={Users}
          title={hasQuery ? translate('没有匹配的团队') : translate('暂无团队')}
          // 搜不到不等于一个都没有：筛选出来的空页不推「创建第一个」。
          action={hasQuery ? undefined : { label: tr('创建第一个团队'), onClick: onCreate }}
        />
      </CardContent>
    </Card>
  );
}

export function TeamsSection() {
  const { t: translate } = useDashboardLocale();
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
      label={translate('团队')}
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
    toast.success(translate('团队数据已导出'));
  }, [teams, translate]);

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
                message: tr('接口返回成功但团队仍存在，可能未完全删除'),
                kind: 'warning',
              });
              toast.warning(translate('团队 "{1}" 可能未完全删除，请检查后端状态', { 1: String(teamName) }));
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
  }, [deleteTarget, deleteTeam, refetch, translate]);

  const openEdit = useCallback((team: TeamResponse) => {
    setEditTeam(team);
    setEditForm({
      name: team.name,
      teamName: team.teamName || '',
      description: team.description || '',
      leader: team.leaderName ? { name: team.leaderName } : null,
      workerNames: team.workerNames || [],
      // 回读团队级 LLM 默认；空串不入表单（避免整对象覆盖时把未设置项写成“清除”）。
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
            toast.success(translate('已将 Worker "{1}" 添加到团队 "{2}"', { 1: String(workerName), 2: String(teamName) }));
            setAddWorkerPopoverOpen(null);
          },
        },
      );
    },
    [teams, updateTeam, translate],
  );

  const workersList: WorkerResponse[] = workers || [];
  // 抽屉打开期间跟随列表刷新（成员/阶段/模型保存后立即反映，不必关了重开）。
  const liveDetailTeam = detailTeam
    ? (teams?.find((team) => team.name === detailTeam.name) ?? detailTeam)
    : null;

  if (isError && !isConnected) {
    return <ApiErrorState />;
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title={translate('团队{1}', { 1: String(teams ? ` · ${teams.length}` : '') })}
        description={translate('管理团队和协作配置')}
        isLive={isConnected}
        onRefresh={() => refetch()}
        isRefreshing={isRefetching}
        actions={
          <div className="flex gap-2">
            <ResourceListMenu label={translate('列表更多操作')} items={[
              { label: tr('导出 JSON'), onSelect: handleExport, disabled: !teams || teams.length === 0 },
            ]} />
            <Button
              size="sm"
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="w-4 h-4 mr-1" aria-hidden="true" />
              {translate('创建团队')}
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
              {translate('团队 &quot;')}{deleteError.team}{translate('&quot; 删除')}{deleteError.kind === 'error' ? translate('失败') : translate('可能未完成')}：
            </span>
            {deleteError.message}
          </p>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 w-6 shrink-0 p-0"
            onClick={() => setDeleteError(null)}
            aria-label={translate('关闭错误提示')}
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
                  {translate('卡片')}
                </TabsTrigger>
                <TabsTrigger value="table" className="px-2 py-1 text-xs gap-1">
                  <List className="w-3.5 h-3.5" aria-hidden="true" />
                  {translate('表格')}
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
        resourceType={tr('团队')}
        itemName={deleteTarget ?? ''}
        onConfirm={handleDelete}
        isLoading={deleteTeam.isPending}
      />
    </div>
  );
}
