'use client';

import { useState, useMemo, useCallback, useEffect } from 'react';
import { UserCheck } from 'lucide-react';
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
import { useHumans } from '@/hooks/use-agentteams-humans';
import { useTeams } from '@/hooks/use-agentteams-teams';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { useCreateHuman, useDeleteHuman } from '@/hooks/use-agentteams-mutations';
import { useSearch } from '@/lib/search-context';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { ApiErrorState } from '@/components/dashboard/api-error-state';
import { SectionHeader } from '@/components/dashboard/section-header';
import { ListPagination, useListPagination } from '@/components/dashboard/list-pagination';
import { ConfirmDeleteDialog } from '@/components/dashboard/confirm-delete-dialog';
import { formatErrorMessage } from '@/lib/api-error';
import { toast } from 'sonner';
import type { CreateHumanRequest, HumanResponse } from '@/lib/agentteams-api';
import { SORT_OPTIONS, type SortKey } from './humans/human-types';
import {
  filterHumans,
  isManagedHuman,
  sortHumans,
} from './humans/human-selectors';
import { HumanTable } from './humans/human-table';
import { HumanCreateDialog } from './humans/human-create-dialog';
import { HumanDetailDialog } from './humans/human-detail-dialog';
import { HumanDrawer } from './humans/human-drawer';
import { HumanPasswordResetDialog } from './humans/human-password-reset-dialog';
import { currentHashParams } from '@/lib/nav-hash';
import { PhaseBadge } from '@/components/dashboard/phase-badge';
import { PERMISSION_LABELS } from './humans/human-types';
import { $t } from '@/lib/i18n';

function HumansSkeleton() {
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
          icon={UserCheck}
          title={hasQuery ? $t('components.dashboard.sections.humans-section.EmptyState.1') : $t('components.dashboard.sections.humans-section.EmptyState.2')}
          // No search match is not the same as having none: an empty page from filtering doesn't push "create the first one".
          action={hasQuery ? undefined : { label: $t('components.dashboard.sections.humans-section.EmptyState.3'), onClick: onCreate }}
        />
      </CardContent>
    </Card>
  );
}

export function HumansSection() {
  const { data: allHumans, isLoading, isError, refetch, isRefetching } = useHumans();
  const humans = useMemo(() => allHumans?.filter(isManagedHuman), [allHumans]);
  const {
    data: teams,
    isLoading: teamsLoading,
    isError: teamsError,
    error: teamsErrorObject,
    refetch: refetchTeams,
  } = useTeams();
  const teamsErrorMessage = teamsError
    ? formatErrorMessage(teamsErrorObject, $t('components.dashboard.sections.humans-section.HumansSection.1'))
    : undefined;
  const { data: workers } = useWorkers();
  const { searchQuery } = useSearch();
  const { isConnected, userLevel } = useAgentTeamsStore();
  const createHuman = useCreateHuman();
  const deleteHuman = useDeleteHuman();

  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [passwordTarget, setPasswordTarget] = useState<HumanResponse | null>(null);
  // Detail = read-only dialog; edit = right drawer (four cards).
  const [detailHuman, setDetailHuman] = useState<HumanResponse | null>(null);
  const [drawerHuman, setDrawerHuman] = useState<HumanResponse | null>(null);
  const [profileName, setProfileName] = useState<string | null>(null);
  const profileHuman = allHumans?.find((human) => human.name === profileName);

  useEffect(() => {
    const openProfile = () => {
      setProfileName(currentHashParams()?.get('human') ?? null);
    };
    openProfile();
    window.addEventListener('hashchange', openProfile);
    return () => window.removeEventListener('hashchange', openProfile);
  }, []);

  const [newHuman, setNewHuman] = useState<CreateHumanRequest>({
    name: '',
    displayName: '',
    permissionLevel: 2,
  });

  const [sortKey, setSortKey] = useState<SortKey>('name');

  const filteredHumans = useMemo(
    () => filterHumans(humans, searchQuery),
    [humans, searchQuery],
  );
  const sortedHumans = useMemo(
    () => sortHumans(filteredHumans, sortKey),
    [filteredHumans, sortKey],
  );
  const pagination = useListPagination(sortedHumans, 20, `${searchQuery}:${sortKey}`);

  const handleExport = useCallback(() => {
    if (!humans) return;
    const data = JSON.stringify(humans, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agentteams-humans-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success($t('components.dashboard.sections.humans-section.HumansSection.2'));
  }, [humans]);

  const handleCreate = useCallback(() => {
    createHuman.mutate(newHuman, {
      onSuccess: () => {
        setCreateOpen(false);
        setNewHuman({ name: '', displayName: '', permissionLevel: 2 });
      },
    });
  }, [createHuman, newHuman]);

  const handleDelete = useCallback(() => {
    if (deleteTarget) {
      deleteHuman.mutate(deleteTarget, {
        onSuccess: () => setDeleteTarget(null),
      });
    }
  }, [deleteTarget, deleteHuman]);


  if (isError && !isConnected) {
    return <ApiErrorState />;
  }

  return (
    <div className="space-y-3">
      {profileName ? <>
        <SectionHeader title={$t('components.dashboard.sections.humans-section.HumansSection.3')} actions={<>
          <Button size="sm" variant="outline" asChild><a href="#console/resources/humans">{$t('components.dashboard.sections.humans-section.HumansSection.4')}</a></Button>
          {profileHuman && !profileHuman.systemAdmin && <Button size="sm" onClick={() => setDrawerHuman(profileHuman)}>{$t('components.dashboard.sections.humans-section.HumansSection.5')}</Button>}
        </>} />
        {profileHuman ? <Card className="max-w-3xl gap-0 py-0 shadow-none"><CardContent className="space-y-5 p-5">
          <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">{profileHuman.displayName || profileHuman.name}</h2><PhaseBadge kind="human" phase={profileHuman.phase} /></div>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-8 gap-y-4 text-sm">
            <dt className="text-muted-foreground">{$t('components.dashboard.sections.humans-section.HumansSection.6')}</dt><dd>{profileHuman.name}</dd>
            <dt className="text-muted-foreground">{$t('components.dashboard.sections.humans-section.HumansSection.7')}</dt><dd>{PERMISSION_LABELS[profileHuman.permissionLevel ?? 2]}</dd>
            <dt className="text-muted-foreground">{$t('components.dashboard.sections.humans-section.HumansSection.8')}</dt><dd>{profileHuman.email || $t('components.dashboard.sections.humans-section.HumansSection.9')}</dd>
            <dt className="text-muted-foreground">{$t('components.dashboard.sections.humans-section.HumansSection.10')}</dt><dd className="break-words">{profileHuman.accessibleTeams?.join($t('components.dashboard.sections.humans-section.HumansSection.11')) || $t('components.dashboard.sections.humans-section.HumansSection.12')}</dd>
            <dt className="text-muted-foreground">{$t('components.dashboard.sections.humans-section.HumansSection.13')}</dt><dd className="break-words">{profileHuman.accessibleWorkers?.join($t('components.dashboard.sections.humans-section.HumansSection.14')) || $t('components.dashboard.sections.humans-section.HumansSection.15')}</dd>
            <dt className="text-muted-foreground">{$t('components.dashboard.sections.humans-section.HumansSection.16')}</dt><dd className="break-all text-muted-foreground">{profileHuman.matrixUserID || $t('components.dashboard.sections.humans-section.HumansSection.17')}</dd>
          </dl>
        </CardContent></Card> : <p className="py-8 text-sm text-muted-foreground">{isLoading ? $t('components.dashboard.sections.humans-section.HumansSection.18') : $t('components.dashboard.sections.humans-section.HumansSection.19')}</p>}
      </> : <>
      <SectionHeader
        title={$t('components.dashboard.sections.humans-section.HumansSection.20', humans ? ` · ${humans.length}` : '')}
        isLive={isConnected}
        onRefresh={() => refetch()}
        isRefreshing={isRefetching}
        actions={
          <div className="flex items-center gap-2">
            {sortedHumans.length > 0 && (
              <div className="flex items-center gap-2">
                <Select value={sortKey} onValueChange={(v) => setSortKey(v as SortKey)}>
                  <SelectTrigger aria-label={$t('components.dashboard.sections.humans-section.HumansSection.21')} className="w-[140px] h-8 text-xs">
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
            )}
            <ResourceListMenu label={$t('components.dashboard.sections.humans-section.HumansSection.22')} items={[
              { label: $t('components.dashboard.sections.humans-section.HumansSection.23'), onSelect: handleExport, disabled: !humans || humans.length === 0 },
            ]} />
            <Button
              size="sm"
              onClick={() => setCreateOpen(true)}
            >
              {$t('components.dashboard.sections.humans-section.HumansSection.24')}
            </Button>
          </div>
        }
      />

      {isLoading ? (
        <HumansSkeleton />
      ) : sortedHumans.length === 0 ? (
        <EmptyState hasQuery={!!searchQuery} onCreate={() => setCreateOpen(true)} />
      ) : (
        <HumanTable
          humans={pagination.items}
          onView={setDetailHuman}
          onEdit={setDrawerHuman}
          onDelete={setDeleteTarget}
          onResetPassword={userLevel >= 3 ? setPasswordTarget : undefined}
        />
      )}
      {!isLoading && <ListPagination {...pagination} label={$t('components.dashboard.sections.humans-section.HumansSection.25')} />}

      </>}

      <HumanCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        value={newHuman}
        onChange={setNewHuman}
        isPending={createHuman.isPending}
        teamSource={{
          names: (teams ?? []).map((team) => team.name),
          isLoading: teamsLoading,
          isError: teamsError,
          errorMessage: teamsErrorMessage,
          onRetry: () => void refetchTeams(),
        }}
        onSubmit={handleCreate}
      />

      <HumanDetailDialog
        human={detailHuman}
        onOpenChange={(open) => {
          if (open) return;
          setDetailHuman(null);
          if (currentHashParams()?.has('human')) window.history.replaceState(null, '', '#console/resources/humans');
        }}
      />

      <HumanDrawer
        human={drawerHuman}
        teams={(teams ?? []).map((team) => ({
          name: team.name,
          humanMembers: (team.humanMembers ?? []).map((member) => typeof member === 'string' ? member : member.name),
        }))}
        workers={(workers ?? []).map((worker) => ({ name: worker.name }))}
        teamsLoading={teamsLoading}
        teamsError={teamsError}
        teamsErrorMessage={teamsErrorMessage}
        onRetryTeams={() => void refetchTeams()}
        userLevel={userLevel}
        onOpenChange={(open) => !open && setDrawerHuman(null)}
      />

      <ConfirmDeleteDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        resourceType="Human"
        itemName={deleteTarget ?? ''}
        onConfirm={handleDelete}
        isLoading={deleteHuman.isPending}
      />
      {passwordTarget && userLevel >= 3 && <HumanPasswordResetDialog
        key={passwordTarget.name}
        human={passwordTarget}
        onClose={() => setPasswordTarget(null)}
      />}
    </div>
  );
}
