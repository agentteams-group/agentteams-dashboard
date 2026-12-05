'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale } from '@/lib/dashboard-locale';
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
  const { t: translate } = useDashboardLocale();
  return (
    <Card className="glass-card">
      <CardContent className="p-0">
        <SectionEmptyState
          icon={UserCheck}
          title={hasQuery ? translate('没有匹配的用户') : translate('暂无用户')}
          // 搜不到不等于一个都没有：筛选出来的空页不推「创建第一个」。
          action={hasQuery ? undefined : { label: tr('创建第一个用户'), onClick: onCreate }}
        />
      </CardContent>
    </Card>
  );
}

export function HumansSection() {
  const { t: translate } = useDashboardLocale();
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
    ? formatErrorMessage(teamsErrorObject, tr('团队列表加载失败'))
    : undefined;
  const { data: workers } = useWorkers();
  const { searchQuery } = useSearch();
  const { isConnected, userLevel } = useAgentTeamsStore();
  const createHuman = useCreateHuman();
  const deleteHuman = useDeleteHuman();

  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [passwordTarget, setPasswordTarget] = useState<HumanResponse | null>(null);
  // 详情 = 只读弹窗；编辑 = 右侧抽屉（四卡）。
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
    toast.success(translate('Humans 数据已导出'));
  }, [humans, translate]);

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
        <SectionHeader title={translate('用户主页')} actions={<>
          <Button size="sm" variant="outline" asChild><a href="#console/resources/humans">{translate('返回用户列表')}</a></Button>
          {profileHuman && !profileHuman.systemAdmin && <Button size="sm" onClick={() => setDrawerHuman(profileHuman)}>{translate('编辑用户')}</Button>}
        </>} />
        {profileHuman ? <Card className="max-w-3xl gap-0 py-0 shadow-none"><CardContent className="space-y-5 p-5">
          <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">{profileHuman.displayName || profileHuman.name}</h2><PhaseBadge kind="human" phase={profileHuman.phase} /></div>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-8 gap-y-4 text-sm">
            <dt className="text-muted-foreground">{translate('账号')}</dt><dd>{profileHuman.name}</dd>
            <dt className="text-muted-foreground">{translate('角色')}</dt><dd>{PERMISSION_LABELS[profileHuman.permissionLevel ?? 2]}</dd>
            <dt className="text-muted-foreground">{translate('邮箱')}</dt><dd>{profileHuman.email || translate('未填写')}</dd>
            <dt className="text-muted-foreground">{translate('可访问团队')}</dt><dd className="break-words">{profileHuman.accessibleTeams?.join('、') || translate('未配置')}</dd>
            <dt className="text-muted-foreground">{translate('可访问 Agent')}</dt><dd className="break-words">{profileHuman.accessibleWorkers?.join('、') || translate('未配置')}</dd>
            <dt className="text-muted-foreground">{translate('Matrix 账号')}</dt><dd className="break-all text-muted-foreground">{profileHuman.matrixUserID || translate('未配置')}</dd>
          </dl>
        </CardContent></Card> : <p className="py-8 text-sm text-muted-foreground">{isLoading ? translate('正在加载用户…') : translate('未找到该用户，或当前账号无权查看。')}</p>}
      </> : <>
      <SectionHeader
        title={translate('用户{1}', { 1: String(humans ? ` · ${humans.length}` : '') })}
        isLive={isConnected}
        onRefresh={() => refetch()}
        isRefreshing={isRefetching}
        actions={
          <div className="flex items-center gap-2">
            {sortedHumans.length > 0 && (
              <div className="flex items-center gap-2">
                <Select value={sortKey} onValueChange={(v) => setSortKey(v as SortKey)}>
                  <SelectTrigger aria-label={translate('用户排序')} className="w-[140px] h-8 text-xs">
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
            <ResourceListMenu label={translate('列表更多操作')} items={[
              { label: tr('导出 JSON'), onSelect: handleExport, disabled: !humans || humans.length === 0 },
            ]} />
            <Button
              size="sm"
              onClick={() => setCreateOpen(true)}
            >
              {translate('创建用户')}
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
      {!isLoading && <ListPagination {...pagination} label={translate('用户')} />}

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
