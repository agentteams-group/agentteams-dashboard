'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { CreateTeamRequest, WorkerResponse, WorkerRuntime } from '@/lib/agentteams-api';
import { agentteamsApi } from '@/lib/agentteams-api';
import { workerNameError } from '@/lib/resource-name';
import { buildModelCandidateCatalog, type ModelSelectionOption } from '@/lib/model-catalog';
import { ModelPicker } from '@/components/dashboard/sections/shared/model-picker';
import { SoulField } from '@/components/dashboard/sections/shared/soul-field';
import {
  MemberPicker,
  workerPickerLabel,
} from '@/components/dashboard/sections/shared/member-picker';
import { CREATABLE_WORKER_RUNTIMES, rejectCopawCreate } from '@/lib/runtime-options';
import { InfoTip } from '@/components/dashboard/info-tip';
import { $t } from '@/lib/i18n';

export function parseWorkerNames(value: string): string[] {
  return value.split(/[,，]/).map((name) => name.trim()).filter(Boolean);
}

const RUNTIME_OPTIONS: { value: WorkerRuntime; label: string }[] = CREATABLE_WORKER_RUNTIMES.map((option) =>
  option.value === 'codex' ? { ...option, label: $t('components.dashboard.sections.teams.team-create-dialog.RUNTIME_OPTIONS.1') } : option,
);

/** 建队内联新建 Worker 的空白表单（对齐插件 nw 初始态）。
 * role：对齐插件 CrdManage 成员行 { name, role }——新建 Worker 后选择
 * Leader（team_leader）还是普通 Worker（9/13 装验反馈：dashboard 建队 leader
 * 只能从现有的选，应参考插件允许新建即 leader）。 */
const EMPTY_NEW_WORKER = {
  name: '',
  runtime: 'codex' as WorkerRuntime,
  model: '',
  modelProvider: '',
  soul: '',
  role: 'worker' as 'leader' | 'worker',
};

/**
 * 创建团队（对齐插件建队卡：Worker 从已有 CR 选择，**且可内联新建 Worker**
 * ——9/13 装验反馈，参考插件 CrdManage「＋ 新建 Worker（Worker CRD）」
 * 折叠区：先 POST /workers 显式建 CR，再把名字编入团队；Controller 调和
 * 拉镜像起容器（数分钟就绪），可先保存团队，Worker 就绪后自动生效）。
 */
export function TeamCreateDialog({
  open,
  value,
  onChange,
  isPending,
  onOpenChange,
  onSubmit,
  workers,
  modelOptions,
  sessionIssue,
  onWorkerCreated,
}: {
  open: boolean;
  value: CreateTeamRequest;
  onChange: (_next: CreateTeamRequest) => void;
  isPending: boolean;
  onOpenChange: (_open: boolean) => void;
  onSubmit: () => void;
  workers: WorkerResponse[];
  modelOptions: ModelSelectionOption[];
  sessionIssue?: string | null;
  /** 内联新建 Worker 成功后回调（上层刷新 workers 查询，新名字进选择列表）。 */
  onWorkerCreated?: (_name: string) => void;
}) {
  const workerNames = value.workerNames ?? [];
  // 内联新建 Worker 走 POST /workers（CreateWorkerRequest 支持 modelProvider），
  // 因此与 Worker 创建页共用 provider-first 的 ModelPicker。
  const modelCatalog = buildModelCandidateCatalog(modelOptions ?? []);

  // ── 内联新建 Worker（对齐插件：显式 POST /workers 后入队，不靠隐式自动建站）──
  const [nwOpen, setNwOpen] = useState(false);
  const [nw, setNw] = useState(EMPTY_NEW_WORKER);
  const [nwBusy, setNwBusy] = useState(false);
  const [nwError, setNwError] = useState<string | null>(null);
  /** 本会话内联新建成功、但父级 workers 查询尚未刷新的条目——并入选项列表，
   *  让 Leader/Workers 下拉立即可选（否则新名字在下拉里缺席，role=leader
   *  自动填入的 Leader 值在 Select 中显示空白）。 */
  const [createdWorkers, setCreatedWorkers] = useState<{ name: string; model?: string }[]>([]);

  // 选项条目 = 已有 Worker + 本会话新建（父级刷新前的补充项，携带创建时填的模型）。
  const knownNames = new Set(workers.map((worker) => worker.name));
  const createdExtras = createdWorkers
    .filter((entry) => !knownNames.has(entry.name))
    .map((entry) => entry);
  const allWorkers: { name: string; model?: string }[] = [
    ...workers.map((worker) => ({ name: worker.name, model: worker.model })),
    ...createdExtras,
  ];

  const selectedWorkers = allWorkers.filter((worker) => workerNames.includes(worker.name));
  const workersWithoutModel = selectedWorkers.filter((worker) => !worker.model?.trim());
  // Leader 从已有（或本会话新建）Worker 里选；Worker 选项排除当前 Leader（不重复编入）。
  const workerOptions = allWorkers
    .filter((worker) => worker.name !== value.leader?.name)
    .map((worker) => ({
      value: worker.name,
      label: workerPickerLabel(worker.name, worker.model),
    }));

  const nwNameError = workerNameError(nw.name);
  const nwDuplicate = allWorkers.some((worker) => worker.name === nw.name.trim());
  const nwInTeam = workerNames.includes(nw.name.trim());

  const submitNewWorker = async () => {
    const name = nw.name.trim();
    if (!name || nwNameError) return;
    if (nwInTeam) {
      setNwError($t('components.dashboard.sections.teams.team-create-dialog.submitNewWorker.1'));
      return;
    }
    if (nwDuplicate) {
      setNwError($t('components.dashboard.sections.teams.team-create-dialog.submitNewWorker.2'));
      return;
    }
    const blocked = rejectCopawCreate(nw.runtime);
    if (blocked) {
      setNwError(blocked);
      return;
    }
    setNwBusy(true);
    setNwError(null);
    try {
      await agentteamsApi.createWorker({
        name,
        runtime: nw.runtime,
        model: nw.model.trim() || undefined,
        modelProvider: nw.modelProvider.trim() || undefined,
        soul: nw.soul.trim() || undefined,
      });
      // role=leader：新建 Worker 直接成为本团队 Leader（对齐插件成员行 role
      // 选择；Controller team CRD 的 team_leader 引用该名字，就绪前保存合法）。
      onChange({
        ...value,
        workerNames: [...workerNames, name],
        ...(nw.role === 'leader' ? { leader: { name } } : {}),
      });
      setCreatedWorkers((prev) => [
        ...prev,
        { name, model: nw.model.trim() || undefined },
      ]);
      onWorkerCreated?.(name);
      setNw(EMPTY_NEW_WORKER);
      setNwOpen(false);
    } catch (err) {
      setNwError(err instanceof Error ? err.message : $t('components.dashboard.sections.teams.team-create-dialog.submitNewWorker.3'));
    } finally {
      setNwBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-w-[95vw] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.1')}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <Label>{$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.2')}</Label>
            <Input
              value={value.name}
              onChange={(e) => onChange({ ...value, name: e.target.value })}
              placeholder="team-name"
            />
          </div>
          <div className="space-y-2">
            <Label>Leader *</Label>
            {allWorkers.length > 0 ? (
              <Select
                value={value.leader?.name || undefined}
                onValueChange={(name) => onChange({ ...value, leader: { name } })}
              >
                <SelectTrigger className="w-full min-w-0">
                  <SelectValue placeholder={$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.3')} />
                </SelectTrigger>
                <SelectContent>
                  {allWorkers.map((worker) => (
                    <SelectItem key={worker.name} value={worker.name}>
                      {workerPickerLabel(worker.name, worker.model)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <p className="text-xs text-muted-foreground">
                {$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.4')}
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label>{$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.5')}</Label>
            <Input
              value={value.teamName || ''}
              onChange={(e) => onChange({ ...value, teamName: e.target.value })}
              placeholder={$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.6')}
            />
          </div>
          <div className="space-y-2">
            <Label>{$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.7')}</Label>
            <Textarea
              value={value.description || ''}
              onChange={(e) => onChange({ ...value, description: e.target.value })}
              placeholder={$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.8')}
              rows={3}
            />
          </div>

          {/* 内联新建 Worker（对齐插件折叠区；默认收起，建队主路径仍是选已有） */}
          <div className="rounded-md border border-dashed border-border p-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setNwOpen((v) => !v)}
            >
              {nwOpen ? $t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.9') : $t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.10')}
            </Button>
            {nwOpen && (
              <div className="mt-3 space-y-3">
                <div className="space-y-1">
                  <Label className="text-xs">{$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.11')}</Label>
                  <Input
                    value={nw.name}
                    onChange={(e) => {
                      setNw((p) => ({ ...p, name: e.target.value }));
                      setNwError(null);
                    }}
                    placeholder="worker-name"
                  />
                  {nwNameError && <p className="text-xs text-red-600 dark:text-red-400">{nwNameError}</p>}
                </div>
                {/* 对齐插件 CrdManage 成员行 { name, role }：新建 Worker 后
                    选择 Leader（team_leader）还是普通 Worker。 */}
                <div className="space-y-1">
                  <Label className="text-xs">{$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.12')}</Label>
                  <Select
                    value={nw.role}
                    onValueChange={(v) => setNw((p) => ({ ...p, role: v as 'leader' | 'worker' }))}
                  >
                    <SelectTrigger className="w-full min-w-0">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="worker">{$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.13')}</SelectItem>
                      <SelectItem value="leader">{$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.14')}</SelectItem>
                    </SelectContent>
                  </Select>
                  {nw.role === 'leader' && (
                    <p className="text-xs text-emerald-600 dark:text-emerald-400">
                      {$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.15')}
                    </p>
                  )}
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.16')}</Label>
                  <Select
                    value={nw.runtime}
                    onValueChange={(v) => setNw((p) => ({ ...p, runtime: v as WorkerRuntime }))}
                  >
                    <SelectTrigger className="w-full min-w-0">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {RUNTIME_OPTIONS.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-1">
                    <Label className="text-xs">{$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.17')}</Label>
                    <InfoTip label={$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.18')}>
                      {$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.19')}
                    </InfoTip>
                  </div>
                  {/* 内联新建 Worker 实际走 POST /workers，CreateWorkerRequest 支持
                      modelProvider；与 Worker 创建页同用 provider-first 选择。 */}
                  <ModelPicker
                    providers={modelCatalog.providers}
                    provider={nw.modelProvider}
                    model={nw.model}
                    modelsByProvider={modelCatalog.modelsByProvider}
                    allModels={modelCatalog.models}
                    providerPlaceholder={$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.20')}
                    modelPlaceholder={$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.21')}
                    onChange={(provider, model) =>
                      setNw((p) => ({ ...p, modelProvider: provider.trim(), model }))
                    }
                  />
                  {sessionIssue ? (
                    <p className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-600 break-words">
                      {$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.22', sessionIssue)}
                    </p>
                  ) : null}
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">SOUL</Label>
                  <SoulField
                    value={nw.soul}
                    onChange={(soul) => setNw((p) => ({ ...p, soul }))}
                    placeholder={$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.23')}
                    rows={2}
                  />
                </div>
                {nwError && <p className="text-xs text-red-600 dark:text-red-400">{nwError}</p>}
                <Button
                  type="button"
                  size="sm"
                  disabled={!nw.name.trim() || !!nwNameError || nwDuplicate || nwInTeam || nwBusy}
                  onClick={() => void submitNewWorker()}
                >
                  {nwBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                  {nwBusy ? $t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.24') : nw.role === 'leader' ? $t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.25') : $t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.26')}
                </Button>
                <p className="text-xs text-muted-foreground">
                  {$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.27')}
                </p>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Label>{$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.28')}</Label>
            <MemberPicker
              options={workerOptions}
              selected={workerNames}
              onAdd={(name) =>
                onChange({ ...value, workerNames: [...workerNames, name] })
              }
              onRemove={(name) =>
                onChange({
                  ...value,
                  workerNames: workerNames.filter((w) => w !== name),
                })
              }
              placeholder={$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.29')}
            />
          </div>
          <div className="rounded-md border border-border bg-muted/30 p-3 text-xs text-muted-foreground space-y-1">
            <p>{$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.30')}</p>
            {workersWithoutModel.length > 0 ? (
              <p className="text-amber-600 dark:text-amber-400">
                {$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.32', workersWithoutModel.map((worker) => worker.name).join($t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.31')))}
              </p>
            ) : selectedWorkers.length > 0 ? (
              <p className="text-emerald-600 dark:text-emerald-400">{$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.33')}</p>
            ) : (
              <p>{$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.34')}</p>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.35')}
          </Button>
          <Button
            onClick={onSubmit}
            disabled={!value.name || !value.leader?.name || isPending}
          >
            {isPending ? $t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.36') : $t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.37')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
