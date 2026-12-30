'use client';

import { useState, useMemo, useCallback } from 'react';
import { Crown, Download, ArrowUpDown, LayoutGrid, List, MoreHorizontal } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Card, CardContent } from '@/components/ui/card';
import { SectionEmptyState } from '@/components/dashboard/section-empty-state';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useManagers } from '@/hooks/use-agentteams-managers';
import { useCreateManager, useDeleteManager, useUpdateManager } from '@/hooks/use-agentteams-mutations';
import { useSearch } from '@/lib/search-context';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useViewMode } from '@/lib/use-view-mode';
import { useModelSelection } from '@/hooks/use-model-selection';
import { buildModelBindings, hasUnavailableModelAliases } from '@/lib/model-bindings';
import { ApiErrorState } from '@/components/dashboard/api-error-state';
import { SectionHeader } from '@/components/dashboard/section-header';
import { ConfirmDeleteDialog } from '@/components/dashboard/confirm-delete-dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { toast } from 'sonner';
import { isLegacyCopaw, rejectCopawCreate } from '@/lib/runtime-options';
import type {
  CreateManagerRequest,
  ManagerResponse,
  UpdateManagerRequest,
} from '@/lib/agentteams-api';
import { SORT_OPTIONS, type SortKey } from './managers/manager-types';
import {
  filterManagers,
  sortManagers,
} from './managers/manager-selectors';
import { ManagerCard } from './managers/manager-card';
import { ManagerTable } from './managers/manager-table';
import { ManagerCreateDialog } from './managers/manager-create-dialog';
import { ManagerEditDialog, type ManagerEditForm } from './managers/manager-edit-dialog';
import { ManagerDrawer } from './managers/manager-drawer';
import { useRoomMetaStore } from '@/hooks/use-matrix';

function ManagersSkeleton({ viewMode }: { viewMode: 'card' | 'table' | 'compact' }) {
  if (viewMode === 'card') {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {Array.from({ length: 3 }).map((_, i) => (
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
          icon={Crown}
          title={hasQuery ? '没有匹配的 Manager' : '尚未配置 Teami'}
          // 搜不到不等于一个都没有：筛选出来的空页不推「创建第一个」。
          action={hasQuery ? undefined : { label: '创建 Teami', onClick: onCreate }}
        />
      </CardContent>
    </Card>
  );
}

export function ManagersSection({ compact = false, selectedManager }: { compact?: boolean; selectedManager?: ManagerResponse } = {}) {
  const { data: managers, isLoading, isError, refetch, isRefetching } = useManagers();
  const { searchQuery } = useSearch();
  const { isConnected } = useAgentTeamsStore();
  const userLevel = useAgentTeamsStore((state) => state.userLevel);
  const createManager = useCreateManager();
  const deleteManager = useDeleteManager();
  const updateManager = useUpdateManager();
  const { options: modelOptions, providers, aiRoutes, sessionIssue } = useModelSelection();

  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [detailManager, setDetailManager] = useState<ManagerResponse | null>(null);
  const [editManager, setEditManager] = useState<ManagerResponse | null>(null);

  const [newManager, setNewManager] = useState<CreateManagerRequest>({ name: 'default' });
  const [editForm, setEditForm] = useState<ManagerEditForm>({});
  const [upgradeTarget, setUpgradeTarget] = useState<ManagerResponse | null>(null);

  const [sortKey, setSortKey] = useState<SortKey>('name');
  const { viewMode, handleViewModeChange } = useViewMode('card');
  const filteredManagers = useMemo(
    () => filterManagers(managers, searchQuery),
    [managers, searchQuery],
  );
  const sortedManagers = useMemo(
    () => sortManagers(filteredManagers, sortKey),
    [filteredManagers, sortKey],
  );

  const handleExport = useCallback(() => {
    if (!managers) return;
    const data = JSON.stringify(managers, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agentteams-managers-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Managers 数据已导出');
  }, [managers]);

  const handleCreate = useCallback(() => {
    const blocked = rejectCopawCreate(newManager.runtime);
    if (blocked) {
      toast.error(blocked);
      return;
    }
    if (newManager.model && !sessionIssue && aiRoutes && providers && hasUnavailableModelAliases(
      [newManager.model],
      buildModelBindings([newManager.model], aiRoutes, providers),
    )) {
      toast.warning(`请求模型别名 "${newManager.model}" 在当前 AI 路由中无可解析绑定。`);
    }
    createManager.mutate(newManager, {
      onSuccess: () => {
        setCreateOpen(false);
        setNewManager({ name: 'default' });
      },
    });
  }, [createManager, newManager, aiRoutes, providers, sessionIssue]);

  const handleDelete = useCallback(() => {
    if (deleteTarget) {
      deleteManager.mutate(deleteTarget, {
        onSuccess: () => setDeleteTarget(null),
      });
    }
  }, [deleteTarget, deleteManager]);

  const openEdit = useCallback((manager: ManagerResponse) => {
    setEditManager(manager);
    setEditForm({
      name: manager.name,
      model: manager.model || '',
      nativeModel: manager.nativeModel,
      nativeEffort: manager.nativeEffort,
      runtime: manager.runtime || '',
      image: manager.image || '',
    });
  }, []);

  const closeEdit = useCallback(() => {
    setEditManager(null);
    setEditForm({});
  }, []);

  const handleUpgradeToQwenPaw = useCallback(() => {
    if (!upgradeTarget) return;
    updateManager.mutate(
      { name: upgradeTarget.name, data: { runtime: 'qwenpaw' } },
      {
        onSuccess: () => {
          setUpgradeTarget(null);
          toast.success(`已将 Manager "${upgradeTarget.name}" 的运行时改为 QwenPaw，Controller 将协调升级。`);
        },
      },
    );
  }, [upgradeTarget, updateManager]);

  const handleUpdate = useCallback(() => {
    if (!editManager) return;
    const { name: _ignored, ...data } = editForm;
    void _ignored;
    if (isLegacyCopaw(data.runtime) && data.runtime !== editManager.runtime) {
      toast.error('CoPaw 已停止新建。请将运行时改为 QwenPaw 后再保存。');
      return;
    }
    if (editForm.model && !sessionIssue && aiRoutes && providers && hasUnavailableModelAliases(
      [editForm.model],
      buildModelBindings([editForm.model], aiRoutes, providers),
    )) {
      toast.warning(`请求模型别名 "${editForm.model}" 在当前 AI 路由中无可解析绑定。`);
    }
    updateManager.mutate(
      { name: editManager.name, data: data as UpdateManagerRequest },
      {
        onSuccess: () => {
          // Clear local unread badge immediately so the next message
          // doesn't land on a stale notification count.
          useRoomMetaStore.getState().clearUnread(editManager.roomID ?? '');
          closeEdit();
          if (editForm.model?.trim() && editForm.model !== editManager.model) {
            toast.info('模型配置已保存。Controller 将在下一次 Manager 运行时调谐时加载新模型。');
          }
        },
      },
    );
  }, [editForm, editManager, updateManager, closeEdit, aiRoutes, providers, sessionIssue]);

  if (isError && !isConnected) {
    return <ApiErrorState />;
  }

  return (
    <div className={compact ? '' : 'space-y-6'}>
      {compact ? <DropdownMenu>
        <DropdownMenuTrigger asChild><Button size="sm" variant="outline"><MoreHorizontal className="size-4" />实例管理</Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {managers?.length === 0 && <DropdownMenuItem onSelect={() => setCreateOpen(true)}>创建 Teami</DropdownMenuItem>}
          <DropdownMenuItem disabled={!selectedManager} onSelect={() => selectedManager && openEdit(selectedManager)}>编辑实例配置</DropdownMenuItem>
          {selectedManager && isLegacyCopaw(selectedManager.runtime) && <DropdownMenuItem onSelect={() => setUpgradeTarget(selectedManager)}>升级到 QwenPaw</DropdownMenuItem>}
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={!selectedManager} className="text-destructive" onSelect={() => selectedManager && setDeleteTarget(selectedManager.name)}>删除助手</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu> : <>
      <SectionHeader
        title="Managers"
        description="管理团队领导和协调者"
        isLive={isConnected}
        onRefresh={() => refetch()}
        isRefreshing={isRefetching}
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={handleExport}
            disabled={!managers || managers.length === 0}
          >
            <Download className="w-4 h-4 mr-1" aria-hidden="true" />
            导出 JSON
          </Button>
        }
      />

      {sortedManagers.length > 0 && (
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
                  卡片
                </TabsTrigger>
                <TabsTrigger value="table" className="px-2 py-1 text-xs gap-1">
                  <List className="w-3.5 h-3.5" aria-hidden="true" />
                  表格
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
        </div>
      )}

      {isLoading ? (
        <ManagersSkeleton viewMode={viewMode} />
      ) : sortedManagers.length === 0 ? (
        <EmptyState hasQuery={!!searchQuery} onCreate={() => setCreateOpen(true)} />
      ) : viewMode === 'card' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {sortedManagers.map((manager, i) => (
            <ManagerCard
              key={manager.name}
              manager={manager}
              index={i}
              onView={setDetailManager}
              onEdit={openEdit}
              onUpgradeToQwenPaw={setUpgradeTarget}
              onDelete={setDeleteTarget}
            />
          ))}
        </div>
      ) : (
        <ManagerTable
          managers={sortedManagers}
          onView={setDetailManager}
          onEdit={openEdit}
          onUpgradeToQwenPaw={setUpgradeTarget}
          onDelete={setDeleteTarget}
        />
      )}
      </>}
      <ManagerCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        value={newManager}
        onChange={setNewManager}
        isPending={createManager.isPending}
        onSubmit={handleCreate}
        modelOptions={modelOptions}
        sessionIssue={sessionIssue}
      />

      <ManagerEditDialog
        open={!!editManager}
        managerName={editManager?.name ?? null}
        value={editForm}
        onChange={setEditForm}
        isPending={updateManager.isPending}
        onOpenChange={(open) => !open && closeEdit()}
        onSubmit={handleUpdate}
        modelOptions={modelOptions}
        modelProvider={editManager?.modelProvider}
        sessionIssue={sessionIssue}
      />

      <ManagerDrawer
        manager={detailManager}
        modelOptions={modelOptions}
        sessionIssue={sessionIssue}
        userLevel={userLevel}
        onOpenChange={(open) => !open && setDetailManager(null)}
        onEdit={(manager) => {
          setDetailManager(null);
          openEdit(manager);
        }}
        onChanged={() => refetch()}
      />

      <ConfirmDeleteDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        resourceType="Manager"
        itemName={deleteTarget ?? ''}
        onConfirm={handleDelete}
        isLoading={deleteManager.isPending}
      />

      <AlertDialog open={!!upgradeTarget} onOpenChange={(open) => !open && setUpgradeTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>升级到 QwenPaw</AlertDialogTitle>
            <AlertDialogDescription>
              将 Manager &quot;{upgradeTarget?.name}&quot; 的运行时从 CoPaw 改为 QwenPaw。升级前请备份持久化数据，并避免在任务执行中切换。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={updateManager.isPending}>取消</AlertDialogCancel>
            <AlertDialogAction onClick={handleUpgradeToQwenPaw} disabled={updateManager.isPending}>
              {updateManager.isPending ? '升级中...' : '确认升级'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
