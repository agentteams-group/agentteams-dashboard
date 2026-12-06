'use client';

import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { AlertCircle, ArrowUpDown, Bot, CheckCircle, CheckSquare, LayoutGrid, List, Loader2, Plus, Rows3, Square, X, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ResourceListMenu } from '@/components/dashboard/resource-list-menu';
import { Card, CardContent } from '@/components/ui/card';
import { SectionEmptyState } from '@/components/dashboard/section-empty-state';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { useTeams } from '@/hooks/use-agentteams-teams';
import {
  useCreateWorker,
  useDeleteWorker,
  useWakeWorker,
  useSleepWorker,
  useEnsureReadyWorker,
  useUpdateWorker,
} from '@/hooks/use-agentteams-mutations';
import { useSearch } from '@/lib/search-context';
import { agentteamsApi } from '@/lib/agentteams-api';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useViewMode } from '@/lib/use-view-mode';
import { useModelSelection } from '@/hooks/use-model-selection';
import { buildModelBindings, hasUnavailableModelAliases } from '@/lib/model-bindings';
import { ApiErrorState } from '@/components/dashboard/api-error-state';
import { SectionHeader } from '@/components/dashboard/section-header';
import { ConfirmDeleteDialog } from '@/components/dashboard/confirm-delete-dialog';
import { describeWorkerDeleteError, formatErrorMessage } from '@/lib/api-error';
import { openChatRoom } from '@/lib/open-chat-room';
import { toast } from 'sonner';
import type { CreateWorkerRequest, UpdateWorkerRequest, WorkerResponse } from '@/lib/agentteams-api';
import { rejectCopawCreate } from '@/lib/runtime-options';
import { SORT_OPTIONS, ITEMS_PER_PAGE, type SortKey } from './workers/worker-types';
import {
  filterWorkers,
  groupWorkersByTeam,
  paginateWorkers,
  sortWorkers,
} from './workers/worker-selectors';
import { WorkerCard } from './workers/worker-card';
import { WorkerDrawer } from './workers/worker-drawer';
import { Badge } from '@/components/ui/badge';
import { WorkerTable } from './workers/worker-table';
import { WorkerPagination } from './workers/worker-pagination';
import { WorkerBulkBar, WorkerBulkConfirm, type BulkAction } from './workers/worker-bulk-bar';
import { WorkerCreateDialog } from './workers/worker-create-dialog';
import {
  WorkerEditDialog,
  type WorkerEditForm,
} from './workers/worker-edit-dialog';
import { WorkerDetailDialog } from './workers/worker-detail-dialog';
import { WorkerConfigDialog } from './workers/worker-config-dialog';
import { WorkerUploadDialog } from './workers/worker-upload-dialog';
import { $t } from '@/lib/i18n';

const DELETE_REFRESH_INTERVAL_MS = 2_000;
const DELETE_REFRESH_TIMEOUT_MS = 30_000;

function WorkersSkeleton({ viewMode }: { viewMode: 'card' | 'table' | 'compact' }) {
  if (viewMode === 'card') {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <Card key={i} className="glass-card">
            <CardContent className="p-4 space-y-3">
              <div className="h-5 w-32 rounded shimmer" />
              <div className="h-4 w-24 rounded shimmer" />
              <div className="h-4 w-20 rounded shimmer" />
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
          icon={Bot}
          title={hasQuery ? $t('components.dashboard.sections.workers-section.EmptyState.1') : $t('components.dashboard.sections.workers-section.EmptyState.2')}
          // Not found doesn't mean there are none: an empty page from filtering doesn't push "create the first one".
          action={hasQuery ? undefined : { label: $t('components.dashboard.sections.workers-section.EmptyState.3'), onClick: onCreate }}
        />
      </CardContent>
    </Card>
  );
}

function runtimeModelUpdateMessage(runtime: CreateWorkerRequest['runtime'] | undefined): string {
  if (runtime === 'openclaw') return $t('components.dashboard.sections.workers-section.runtimeModelUpdateMessage.1');
  if (runtime === 'qwenpaw') return $t('components.dashboard.sections.workers-section.runtimeModelUpdateMessage.2');
  return $t('components.dashboard.sections.workers-section.runtimeModelUpdateMessage.3');
}

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  return sortedA.every((v, i) => v === sortedB[i]);
}

function mcpServersEqual(
  a: { name: string; url: string; transport: string }[],
  b: { name: string; url: string; transport: string }[]
): boolean {
  if (a.length !== b.length) return false;
  return a.every((s, i) => s.name === b[i].name && s.url === b[i].url && s.transport === b[i].transport);
}

function skillChipClass(done: boolean, failed: boolean, specFailed: boolean): string {
  if (done && !specFailed) {
    return 'bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300';
  }
  if (failed) {
    return 'bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300';
  }
  if (specFailed) {
    return 'bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-300';
  }
  return 'bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-300';
}

export function WorkersSection() {
  const { data: workers, isLoading, isError, refetch, isRefetching } = useWorkers();
  const { data: teams } = useTeams();
  const { isConnected, userLevel } = useAgentTeamsStore();
  const { searchQuery } = useSearch();
  const createWorker = useCreateWorker();
  const deleteWorker = useDeleteWorker();
  const wakeWorker = useWakeWorker();
  const sleepWorker = useSleepWorker();
  const ensureReadyWorker = useEnsureReadyWorker();
  const updateWorker = useUpdateWorker();
  // Soft model alias validation (embedded mode): warn but allow submit.
  const { options: modelOptions, providers, aiRoutes, sessionIssue, isLoading: modelsLoading } = useModelSelection();

  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [detailWorker, setDetailWorker] = useState<WorkerResponse | null>(null);
  const [drawerWorker, setDrawerWorker] = useState<WorkerResponse | null>(null);
  const [restartingWorker, setRestartingWorker] = useState<string | null>(null);
  const [editWorker, setEditWorker] = useState<WorkerResponse | null>(null);
  const [loadingWorker, setLoadingWorker] = useState<string | null>(null);
  const detailRequest = useRef(0);
  useEffect(() => () => { detailRequest.current++; }, []);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadResult, setUploadResult] = useState<{ skillName: string; description: string; filesCount: number; note?: string } | null>(null);
    const [syncingSkills, setSyncingSkills] = useState<{ workerName: string; skills: string[]; done: string[]; failed: string[]; specFailed?: string[]; specError?: string; restarting?: boolean; restarted?: boolean } | null>(null);
  const [configText, setConfigText] = useState('');
  const [configError, setConfigError] = useState<string | null>(null);

  const { viewMode, handleViewModeChange } = useViewMode('card', 'agentteams:workers-view-mode');
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [currentPage, setCurrentPage] = useState(1);

  const [selectedWorkers, setSelectedWorkers] = useState<Set<string>>(new Set());
  const [bulkAction, setBulkAction] = useState<BulkAction | null>(null);
  const [deletingWorkerNames, setDeletingWorkerNames] = useState<Set<string>>(new Set());
  const [deleteError, setDeleteError] = useState<{ worker: string; message: string } | null>(null);

  const [newWorker, setNewWorker] = useState<CreateWorkerRequest>({ name: '', runtime: 'codex' });
  const [editForm, setEditForm] = useState<WorkerEditForm>({});
  const [agentSpecs, setAgentSpecs] = useState<Array<{ name: string; description: string; version: string }>>([]);
  // modelOptions comes from useModelSelection (above) — a single implementation from one source.

  const filtered = useMemo(() => filterWorkers(workers, searchQuery), [workers, searchQuery]);
  const sorted = useMemo(() => sortWorkers(filtered, sortKey), [filtered, sortKey]);
  const { totalPages, safePage, items: paginatedWorkers } = useMemo(
    () => paginateWorkers(sorted, currentPage, ITEMS_PER_PAGE),
    [sorted, currentPage]
  );
  const cardGroups = useMemo(() => groupWorkersByTeam(sorted), [sorted]);

  // Reset to first page when filters change (adjust state during render)
  const [prevFilters, setPrevFilters] = useState({ searchQuery, sortKey });
  if (prevFilters.searchQuery !== searchQuery || prevFilters.sortKey !== sortKey) {
    setPrevFilters({ searchQuery, sortKey });
    setCurrentPage(1);
  }

  const toggleSelect = useCallback((name: string) => {
    setSelectedWorkers((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }, []);

  const selectAll = useCallback(() => {
    const availableNames = filtered
      .filter((worker) => !deletingWorkerNames.has(worker.name))
      .map((worker) => worker.name);
    setSelectedWorkers(new Set(availableNames));
  }, [filtered, deletingWorkerNames]);

  const deselectAll = useCallback(() => setSelectedWorkers(new Set()), []);

  const markWorkersDeleting = useCallback((names: string[]) => {
    setDeletingWorkerNames((previous) => new Set([...previous, ...names]));
    setSelectedWorkers((previous) => new Set([...previous].filter((name) => !names.includes(name))));
  }, []);

  const clearWorkerDeleting = useCallback((name: string) => {
    setDeletingWorkerNames((previous) => {
      if (!previous.has(name)) return previous;
      const next = new Set(previous);
      next.delete(name);
      return next;
    });
  }, []);

  const waitForWorkersToDisappear = useCallback(async (names: string[]) => {
    let remaining = names;
    const deadline = Date.now() + DELETE_REFRESH_TIMEOUT_MS;

    while (remaining.length > 0 && Date.now() < deadline) {
      const result = await refetch();
      const listedNames = new Set((result.data ?? []).map((worker) => worker.name));
      const removed = remaining.filter((name) => !listedNames.has(name));
      removed.forEach(clearWorkerDeleting);
      remaining = remaining.filter((name) => listedNames.has(name));

      if (remaining.length > 0) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, DELETE_REFRESH_INTERVAL_MS));
      }
    }

    remaining.forEach(clearWorkerDeleting);
    return remaining;
  }, [clearWorkerDeleting, refetch]);

  const handleBulkAction = useCallback(() => {
    if (!bulkAction || selectedWorkers.size === 0) return;
    const names = Array.from(selectedWorkers).filter((name) => !deletingWorkerNames.has(name));
    if (names.length === 0) return;
    if (bulkAction === 'sleep') {
      names.forEach((name) => sleepWorker.mutate(name));
      toast.success($t('components.dashboard.sections.workers-section.WorkersSection.1', names.length));
    } else if (bulkAction === 'wake') {
      names.forEach((name) => wakeWorker.mutate(name));
      toast.success($t('components.dashboard.sections.workers-section.WorkersSection.2', names.length));
    } else if (bulkAction === 'delete') {
      markWorkersDeleting(names);
      let settled = 0;
      let failed = 0;
      const accepted: string[] = [];
      names.forEach((name) =>
        deleteWorker.mutate(name, {
          onSuccess: () => {
            accepted.push(name);
            setDeleteError(null);
          },
          onError: (err) => {
            failed += 1;
            clearWorkerDeleting(name);
            setDeleteError({ worker: name, message: describeWorkerDeleteError(err, name) });
          },
          onSettled: () => {
            settled += 1;
            if (settled === names.length) {
              if (accepted.length === 0) {
                toast.error($t('components.dashboard.sections.workers-section.WorkersSection.3', failed));
                return;
              }
              void waitForWorkersToDisappear(accepted).then((remaining) => {
                const removed = accepted.length - remaining.length;
                if (remaining.length === 0) {
                  toast.success($t('components.dashboard.sections.workers-section.WorkersSection.4', removed));
                } else {
                  toast.warning($t('components.dashboard.sections.workers-section.WorkersSection.5', removed, remaining.length));
                }
                if (failed > 0) toast.error($t('components.dashboard.sections.workers-section.WorkersSection.6', failed));
              });
            }
          },
        }),
      );
    }
    setSelectedWorkers(new Set());
    setBulkAction(null);
  }, [
    bulkAction,
    selectedWorkers,
    deletingWorkerNames,
    sleepWorker,
    wakeWorker,
    deleteWorker,
    markWorkersDeleting,
    clearWorkerDeleting,
    waitForWorkersToDisappear,
  ]);

  const handleExport = useCallback(async () => {
    try {
      // Export is an explicit bulk-detail operation, not the polling snapshot.
      const data = JSON.stringify(await agentteamsApi.listWorkers(), null, 2);
      const blob = new Blob([data], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `agentteams-workers-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success($t('components.dashboard.sections.workers-section.WorkersSection.7'));
    } catch {
      toast.error($t('components.dashboard.sections.workers-section.WorkersSection.8'));
    }
  }, []);

  // Soft model alias validation (embedded mode): warn but allow submit.
  // If the requested alias cannot be resolved through any configured AiRoute,
  // surface a toast.warning so the user knows the worker may fail to call LLMs,
  // but still let the mutation go through.
  const warnIfModelAliasUnbound = useCallback((model: string | undefined) => {
    // F9②: when the session is unavailable, data not loaded ≠ not configured — don't falsely report "no resolvable binding".
    if (!model || sessionIssue || !aiRoutes || !providers) return;
    const bindings = buildModelBindings([model], aiRoutes, providers);
    if (hasUnavailableModelAliases([model], bindings)) {
      toast.warning($t('components.dashboard.sections.workers-section.WorkersSection.9', model));
    }
  }, [aiRoutes, providers, sessionIssue]);

  const syncWorkerSkills = useCallback(async (workerName: string, skillNames: string[]) => {
    if (!skillNames.length) return;

    let existing: string[] = [];
    try {
      const res = await agentteamsApi.listWorkerSkills(workerName);
      existing = res.skills || [];
    } catch {
      // if we can't fetch, sync all to be safe
    }

    const newSkills = skillNames.filter((s) => !existing.includes(s));
    if (!newSkills.length) return;

    setSyncingSkills({ workerName, skills: newSkills, done: [], failed: [], specFailed: [] });

    const targetWorker = workers?.find((w) => w.name === workerName);
    const uploadedSkillNames: string[] = [];

    // Phase 1: upload all skills without restarting. A failed upload must
    // not leak into spec.skills.
    for (const skillName of newSkills) {
      try {
        let file: File;
        try {
          file = await agentteamsApi.downloadSkill(skillName);
        } catch {
          file = await agentteamsApi.downloadNacosSkill(skillName);
        }
        const res = await agentteamsApi.uploadWorkerSkill(
          workerName, file,
          targetWorker?.runtime,
          { restart: false },
        );
        setSyncingSkills((prev) => prev && { ...prev, done: [...prev.done, skillName] });
        uploadedSkillNames.push(res.skillName);
      } catch {
        setSyncingSkills((prev) => prev && { ...prev, failed: [...prev.failed, skillName] });
        toast.warning($t('components.dashboard.sections.workers-section.WorkersSection.10', skillName));
      }
    }

    if (uploadedSkillNames.length === 0) {
      setSyncingSkills(null);
      return;
    }

    // Phase 2: update spec.skills, idempotently and against the freshest
    // controller snapshot. Failures here are surfaced as a partial failure
    // banner instead of being silently swallowed.
    let specUpdated = false;
    let specError: string | undefined;
    try {
      const latest = await agentteamsApi.getWorker(workerName);
      const existingSpecSkills = Array.isArray(latest.skills) ? latest.skills : [];
      const onlyMissing = uploadedSkillNames.filter((s) => !existingSpecSkills.includes(s));
      if (onlyMissing.length > 0) {
        const merged = [...existingSpecSkills, ...onlyMissing];
        await agentteamsApi.updateWorker(workerName, { skills: merged });
      }
      specUpdated = true;
    } catch (err) {
      specError = err instanceof Error ? err.message : $t('components.dashboard.sections.workers-section.WorkersSection.11');
    }

    if (!specUpdated) {
      setSyncingSkills((prev) =>
        prev
          ? { ...prev, specFailed: [...(prev.specFailed ?? []), ...uploadedSkillNames], specError }
          : prev,
      );
      toast.warning(
        $t('components.dashboard.sections.workers-section.WorkersSection.12', specError ?? 'unknown'),
      );
      return;
    }

    // Phase 3: single restart
    try {
      await agentteamsApi.restartWorker(workerName);
    } catch {
      // restart failed but skills are on disk
    }

    setSyncingSkills((prev) => prev && { ...prev, restarted: true });
    toast.success($t('components.dashboard.sections.workers-section.WorkersSection.13', workerName, uploadedSkillNames.length));
    setTimeout(() => setSyncingSkills(null), 3000);
  }, [workers]);

  const handleCreate = useCallback(() => {
    const blocked = rejectCopawCreate(newWorker.runtime);
    if (blocked) {
      toast.error(blocked);
      return;
    }
    warnIfModelAliasUnbound(newWorker.model);
    createWorker.mutate(newWorker, {
      onSuccess: (worker) => {
        setCreateOpen(false);
        setNewWorker({ name: '', runtime: 'codex' });
        const skills = newWorker.skills;
        if (skills?.length && worker) {
          void syncWorkerSkills(worker.name, skills);
        }
      },
    });
  }, [createWorker, newWorker, warnIfModelAliasUnbound, syncWorkerSkills]);

  useEffect(() => {
    if (!createOpen) return;
    agentteamsApi.listAgentSpecs().then((data) => {
      if (data.items?.length) {
        setAgentSpecs(data.items.map((it) => ({
          name: it.name,
          description: it.description,
          version: it.version,
        })));
      }
    }).catch(() => {});
  }, [createOpen]);

  const handleDelete = useCallback(() => {
    if (!deleteTarget) return;
    const workerName = deleteTarget;
    markWorkersDeleting([workerName]);
    setDeleteTarget(null);
    deleteWorker.mutate(workerName, {
      onSuccess: () => {
        setDeleteError(null);
        void waitForWorkersToDisappear([workerName]).then((remaining) => {
          if (remaining.length === 0) {
            toast.success($t('components.dashboard.sections.workers-section.WorkersSection.14', workerName));
          } else {
            toast.warning($t('components.dashboard.sections.workers-section.WorkersSection.15', workerName));
          }
        });
      },
      onError: (err) => {
        clearWorkerDeleting(workerName);
        setDeleteError({ worker: workerName, message: describeWorkerDeleteError(err, workerName) });
      },
    });
  }, [deleteTarget, deleteWorker, markWorkersDeleting, clearWorkerDeleting, waitForWorkersToDisappear]);

  const handleUpload = useCallback(
    async (file: File | null) => {
      if (!file) return;
      setUploadResult(null);
      setUploading(true);
      try {
        const result = await agentteamsApi.uploadPackage(file);
        setUploadResult({
          skillName: result.skillName,
          description: result.description,
          filesCount: result.filesCount,
          note: result.note,
        });
      } catch {
        // error is handled by the API layer
      } finally {
        setUploading(false);
      }
    },
    []
  );

  const loadWorker = useCallback(async (row: WorkerResponse, mode: 'view' | 'edit') => {
    const request = ++detailRequest.current;
    setDetailWorker(null);
    setEditWorker(null);
    setEditForm({});
    setLoadingWorker(row.name);
    try {
      const worker = await agentteamsApi.getWorker(row.name);
      if (request !== detailRequest.current) return;
      if (mode === 'view') {
        setDetailWorker(worker);
      } else {
        setEditWorker(worker);
        setEditForm({
          name: worker.name,
          env: worker.envEditable ? (worker.env || {}) : undefined,
          model: worker.model || '',
          approvalMode: worker.approvalMode,
          autonomousChecksEnabled: worker.autonomousChecksEnabled,
          llmHeartbeatEnabled: worker.llmHeartbeatEnabled,
          runtime: worker.runtime,
          image: worker.image || '',
          skills: worker.skills || [],
          agents: worker.agents,
          mcpServers: worker.mcpServers,
        });
      }
    } catch {
      if (request === detailRequest.current) toast.error($t('components.dashboard.sections.workers-section.WorkersSection.16', row.name));
    } finally {
      if (request === detailRequest.current) setLoadingWorker(null);
    }
  }, []);
  const openEdit = useCallback((worker: WorkerResponse) => { void loadWorker(worker, 'edit'); }, [loadWorker]);
  const openDetail = useCallback((worker: WorkerResponse) => { void loadWorker(worker, 'view'); }, [loadWorker]);

  const handleCardRestart = useCallback(async (workerName: string) => {
    if (restartingWorker) return;
    setRestartingWorker(workerName);
    try {
      await agentteamsApi.restartWorker(workerName);
      toast.success($t('components.dashboard.sections.workers-section.WorkersSection.17', workerName));
      await refetch();
    } catch (err) {
      toast.error(formatErrorMessage(err));
    } finally {
      setRestartingWorker(null);
    }
  }, [refetch, restartingWorker]);

  const closeEdit = useCallback(() => {
    setEditWorker(null);
    setEditForm({});
  }, []);

  const handleUpdate = useCallback(() => {
    if (!editWorker) return;

    const envChanged = JSON.stringify(editForm.env) !== JSON.stringify(editWorker.envEditable ? (editWorker.env || {}) : undefined);
    const hasChanges =
      envChanged ||
      editForm.autonomousChecksEnabled !== editWorker.autonomousChecksEnabled ||
      editForm.llmHeartbeatEnabled !== editWorker.llmHeartbeatEnabled ||
      editForm.model !== (editWorker.model || '') ||
      editForm.modelProvider !== undefined ||
      editForm.approvalMode !== editWorker.approvalMode ||
      editForm.image !== (editWorker.image || '') ||
      editForm.agents !== (editWorker.agents || '') ||
      !arraysEqual(editForm.skills || [], editWorker.skills || []) ||
      !mcpServersEqual(editForm.mcpServers || [], editWorker.mcpServers || []);

    if (!hasChanges) {
      closeEdit();
      return;
    }

    const { name: _ignored, ...data } = editForm;
    void _ignored;
    // Runtime changes go through the conditional handoff endpoint.
    delete data.runtime;
    if (data.model === (editWorker.model || '')) delete data.model;
    if (data.approvalMode === editWorker.approvalMode) delete data.approvalMode;
    if (data.image === (editWorker.image || '')) delete data.image;
    if (!envChanged) delete data.env;
    if (editForm.autonomousChecksEnabled === editWorker.autonomousChecksEnabled) delete data.autonomousChecksEnabled;
    if (editForm.llmHeartbeatEnabled === editWorker.llmHeartbeatEnabled) delete data.llmHeartbeatEnabled;
    if (data.model) warnIfModelAliasUnbound(data.model);
    updateWorker.mutate(
      { name: editWorker.name, data: data as UpdateWorkerRequest },
      {
        onSuccess: () => {
          closeEdit();
          if (envChanged) toast.info($t('components.dashboard.sections.workers-section.WorkersSection.18'));
          if (editForm.model?.trim() && editForm.model !== editWorker.model) {
            toast.info(runtimeModelUpdateMessage(editForm.runtime ?? editWorker.runtime));
          }
          const skills = editForm.skills;
          if (skills?.length) {
            void syncWorkerSkills(editWorker.name, skills);
          }
        },
      }
    );
  }, [editForm, editWorker, updateWorker, closeEdit, warnIfModelAliasUnbound, syncWorkerSkills]);

  const handleConfigApply = useCallback(() => {
    setConfigError(null);
    try {
      const parsed = JSON.parse(configText);
      const runtime = parsed.runtime || 'codex';
      const blocked = rejectCopawCreate(runtime);
      if (blocked) {
        setConfigError(blocked);
        return;
      }
      const createReq: CreateWorkerRequest = {
        name: parsed.name || '',
        runtime,
        model: parsed.model || undefined,
        image: parsed.image || undefined,
        soul: parsed.soul || undefined,
        skills: parsed.skills || undefined,
      };
      createWorker.mutate(createReq, {
        onSuccess: () => {
          setConfigOpen(false);
          setConfigText('');
        },
      });
    } catch {
      setConfigError($t('components.dashboard.sections.workers-section.WorkersSection.19'));
    }
  }, [configText, createWorker]);

  if (isError && !isConnected) {
    return <ApiErrorState />;
  }

  return (
    <div className="space-y-6">
      {loadingWorker && (
        <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />{$t('components.dashboard.sections.workers-section.WorkersSection.20', loadingWorker)}
          <Button variant="ghost" size="sm" onClick={() => { detailRequest.current++; setLoadingWorker(null); }}>{$t('components.dashboard.sections.workers-section.WorkersSection.21')}</Button>
        </div>
      )}
      {syncingSkills && (
        (() => {
          const isPartial = !!syncingSkills.specFailed?.length;
          const tone = syncingSkills.restarted
            ? 'border-green-200 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-950 dark:text-green-200'
            : isPartial
              ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200'
              : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200';
          const title = syncingSkills.restarted
            ? $t('components.dashboard.sections.workers-section.WorkersSection.22', syncingSkills.workerName)
            : isPartial
              ? $t('components.dashboard.sections.workers-section.WorkersSection.23', syncingSkills.workerName)
              : $t('components.dashboard.sections.workers-section.WorkersSection.24', syncingSkills.workerName);
          return (
            <div className={`rounded-md border p-3 text-sm ${tone}`}>
              <div className="flex items-center gap-2">
                {syncingSkills.restarted ? <CheckCircle className="h-4 w-4 shrink-0" /> : <Loader2 className="h-4 w-4 animate-spin shrink-0" />}
                <span>{title}</span>
              </div>
              {isPartial && (
                <p className="mt-1 text-xs opacity-80">{syncingSkills.specError ?? $t('components.dashboard.sections.workers-section.WorkersSection.25')}</p>
              )}
              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                {syncingSkills.skills.map((s) => {
                  const done = syncingSkills.done.includes(s);
                  const failed = syncingSkills.failed.includes(s);
                  const specFailed = syncingSkills.specFailed?.includes(s);
                  return (
                    <span key={s} className={`flex items-center gap-1 px-2 py-0.5 rounded ${skillChipClass(done, failed, !!specFailed)}`}>
                      {done && !specFailed ? <CheckCircle className="h-3 w-3" /> : failed ? <XCircle className="h-3 w-3" /> : specFailed ? <AlertCircle className="h-3 w-3" /> : <Loader2 className="h-3 w-3 animate-spin" />}
                      {s}
                    </span>
                  );
                })}
              </div>
            </div>
          );
        })()
      )}

      <SectionHeader
        title={`Agent${workers ? ` · ${workers.length}` : ''}`}
        description={$t('components.dashboard.sections.workers-section.WorkersSection.26')}
        isLive={isConnected}
        onRefresh={() => refetch()}
        isRefreshing={isRefetching}
        actions={
          <div className="flex gap-2 flex-wrap">
            <ResourceListMenu label={$t('components.dashboard.sections.workers-section.WorkersSection.27')} items={[
              { label: $t('components.dashboard.sections.workers-section.WorkersSection.28'), onSelect: handleExport, disabled: !workers || workers.length === 0 },
              { label: $t('components.dashboard.sections.workers-section.WorkersSection.29'), onSelect: () => setUploadOpen(true) },
              { label: $t('components.dashboard.sections.workers-section.WorkersSection.30'), onSelect: () => setConfigOpen(true) },
            ]} />
            <Button
              size="sm"
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="w-4 h-4 mr-1" aria-hidden="true" />
              {$t('components.dashboard.sections.workers-section.WorkersSection.31')}
            </Button>
          </div>
        }
      />

      <WorkerBulkBar
        count={selectedWorkers.size}
        onTrigger={setBulkAction}
        onClear={deselectAll}
      />
      <WorkerBulkConfirm
        action={bulkAction}
        count={selectedWorkers.size}
        onClose={() => setBulkAction(null)}
        onConfirm={handleBulkAction}
      />

      {filtered.length > 0 && (
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={selectAll}>
              <CheckSquare className="w-3 h-3 mr-1" aria-hidden="true" />
              {$t('components.dashboard.sections.workers-section.WorkersSection.32')}
            </Button>
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={deselectAll}>
              <Square className="w-3 h-3 mr-1" aria-hidden="true" />
              {$t('components.dashboard.sections.workers-section.WorkersSection.33')}
            </Button>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <ArrowUpDown className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
              <Select value={sortKey} onValueChange={(v) => setSortKey(v as SortKey)}>
                <SelectTrigger aria-label={$t('components.dashboard.sections.workers-section.WorkersSection.34')} className="w-[140px] h-8 text-xs">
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
            {/* View-mode switch: plain buttons + aria-pressed. (The old
                Radix Tabs emitted role="tab" with dangling aria-controls —
                no TabsContent exists for a view toggle; axe critical.) */}
            <div
              className="bg-muted text-muted-foreground inline-flex h-8 w-fit items-center justify-center rounded-lg p-[3px] gap-0.5"
              role="group"
              aria-label={$t('components.dashboard.sections.workers-section.WorkersSection.35')}
            >
              {(
                [
                  { value: 'card', label: $t('components.dashboard.sections.workers-section.WorkersSection.36'), Icon: LayoutGrid },
                  { value: 'table', label: $t('components.dashboard.sections.workers-section.WorkersSection.37'), Icon: List },
                  { value: 'compact', label: $t('components.dashboard.sections.workers-section.WorkersSection.38'), Icon: Rows3 },
                ] as const
              ).map(({ value, label, Icon }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={viewMode === value}
                  onClick={() => handleViewModeChange(value)}
                  className={`inline-flex h-[calc(100%-2px)] items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium whitespace-nowrap transition-colors ${
                    viewMode === value
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {deleteError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <p className="leading-relaxed break-all">
            <span className="font-medium">{$t('components.dashboard.sections.workers-section.WorkersSection.39', deleteError.worker)}</span>
            {deleteError.message}
          </p>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 w-6 shrink-0 p-0"
            onClick={() => setDeleteError(null)}
            aria-label={$t('components.dashboard.sections.workers-section.WorkersSection.40')}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      )}

      {isLoading ? (
        <WorkersSkeleton viewMode={viewMode} />
      ) : filtered.length === 0 ? (
        <EmptyState hasQuery={!!searchQuery} onCreate={() => setCreateOpen(true)} />
      ) : (
        <>
          {viewMode === 'card' ? (
            <div className="space-y-6">
              {cardGroups.map((group) => (
                <section key={group.team || '__ungrouped'} aria-label={group.team || $t('components.dashboard.sections.workers-section.WorkersSection.41')}>
                  <div className="mb-2 flex items-center gap-2">
                    <h3 className="text-sm font-semibold">{group.team || $t('components.dashboard.sections.workers-section.WorkersSection.42')}</h3>
                    <Badge variant="secondary" className="text-xs">
                      {$t('components.dashboard.sections.workers-section.WorkersSection.43', group.workers.length)}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {group.workers.map((worker, i) => (
                      <WorkerCard
                        key={worker.name}
                        worker={worker}
                        index={i}
                        isSelected={selectedWorkers.has(worker.name)}
                        onToggleSelect={() => toggleSelect(worker.name)}
                        onView={() => openDetail(worker)}
                        onOpenDrawer={() => setDrawerWorker(worker)}
                        onRestart={() => void handleCardRestart(worker.name)}
                        onWake={() => wakeWorker.mutate(worker.name)}
                        onSleep={() => sleepWorker.mutate(worker.name)}
                        isActionPending={wakeWorker.isPending || sleepWorker.isPending || ensureReadyWorker.isPending}
                        isRestarting={restartingWorker === worker.name}
                        isDeleting={deletingWorkerNames.has(worker.name)}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <WorkerTable
              workers={paginatedWorkers}
              selectedWorkers={selectedWorkers}
              onToggleSelect={toggleSelect}
              onView={openDetail}
              onEdit={openEdit}
              onOpenChat={async (worker) => {
                try {
                  const team = teams?.find(item => item.leaderName === worker.name)
                    ?? (worker.role === 'team_leader' && worker.team ? await agentteamsApi.getTeam(worker.team) : undefined);
                  openChatRoom(team?.leaderName === worker.name ? team.leaderDMRoomID || worker.roomID : worker.roomID);
                } catch (error) {
                  toast.error(formatErrorMessage(error));
                }
              }}
              onWake={(name) => wakeWorker.mutate(name)}
              onSleep={(name) => sleepWorker.mutate(name)}
              onEnsureReady={(name) => ensureReadyWorker.mutate(name)}
              onUpgradeToQwenPaw={(worker) => { void loadWorker(worker, 'edit'); }}
              onDelete={setDeleteTarget}
              isActionPending={
                wakeWorker.isPending || sleepWorker.isPending || ensureReadyWorker.isPending
              }
              deletingWorkerNames={deletingWorkerNames}
              compact={viewMode === 'compact'}
            />
          )}
          {viewMode !== 'card' && (
            <WorkerPagination
              currentPage={safePage}
              totalPages={totalPages}
              totalItems={sorted.length}
              onChange={setCurrentPage}
            />
          )}
        </>
      )}

      <WorkerCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        value={newWorker}
        onChange={setNewWorker}
        isPending={createWorker.isPending}
        onSubmit={handleCreate}
        modelOptions={modelOptions}
        sessionIssue={sessionIssue}
        modelsLoading={modelsLoading}
        agentSpecs={agentSpecs}
      />

      <WorkerEditDialog
        key={editWorker?.name ?? "closed"}
        envEditable={editWorker?.envEditable === true}
        autonomousChecksAvailable={editWorker?.autonomousChecksAvailable}
        open={!!editWorker}
        workerName={editWorker?.name ?? null}
        value={editForm}
        onChange={setEditForm}
        isPending={updateWorker.isPending}
        onOpenChange={(open) => {
          if (!open) { closeEdit(); void refetch(); }
        }}
        onSubmit={handleUpdate}
        modelOptions={modelOptions}
        modelProvider={editWorker?.modelProvider}
        originalModel={editWorker?.model || ''}
        sessionIssue={sessionIssue}
      />

      <WorkerDetailDialog
        worker={detailWorker}
        onOpenChange={(open) => !open && setDetailWorker(null)}
      />

      <WorkerDrawer
        worker={drawerWorker}
        onOpenChange={(open) => !open && setDrawerWorker(null)}
        modelOptions={modelOptions}
        sessionIssue={sessionIssue}
        userLevel={userLevel}
        onChanged={() => { void refetch(); }}
        onDeleted={() => { setDrawerWorker(null); void refetch(); }}
      />

      <WorkerConfigDialog
        open={configOpen}
        value={configText}
        onChange={setConfigText}
        onOpenChange={(open) => {
          setConfigOpen(open);
          if (!open) setConfigError(null);
        }}
        onApply={handleConfigApply}
        isPending={createWorker.isPending}
        error={configError}
      />

      <WorkerUploadDialog
        open={uploadOpen}
        onOpenChange={(open) => { if (!open) setUploadResult(null); setUploadOpen(open); }}
        isUploading={uploading}
        onFileChange={handleUpload}
        result={uploadResult}
      />

      <ConfirmDeleteDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        resourceType="Worker"
        itemName={deleteTarget ?? ''}
        onConfirm={handleDelete}
        isLoading={deleteWorker.isPending}
      />

    </div>
  );
}
