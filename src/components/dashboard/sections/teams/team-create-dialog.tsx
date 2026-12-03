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

/** Blank form for creating a new Worker inline during team creation (matches the plugin's initial nw state).
 * role: matches the member row { name, role } of the plugin's CrdManage: after creating a Worker choose
 * Leader (team_leader) or ordinary Worker (9/13 install verification feedback: dashboard team creation only let the leader
 * be picked from existing ones; follow the plugin and allow a new one to be the leader). */
const EMPTY_NEW_WORKER = {
  name: '',
  runtime: 'codex' as WorkerRuntime,
  model: '',
  modelProvider: '',
  soul: '',
  role: 'worker' as 'leader' | 'worker',
};

/**
 * Create team (matches the plugin's team card: Workers are chosen from existing CRs, **and can also be created inline**
 * (9/13 install verification feedback, following the plugin CrdManage "＋ 新建 Worker（Worker CRD）"
 * collapsible: first explicitly create the CR via POST /workers, then add the name to the team; the Controller reconciles,
 * pulls the image and starts the container (ready in minutes); the team can be saved first and takes effect once the Worker is ready).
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
  /** Callback after inline Worker creation succeeds (parent refreshes the workers query so the new name enters the list). */
  onWorkerCreated?: (_name: string) => void;
}) {
  const workerNames = value.workerNames ?? [];
  // Inline Worker creation uses POST /workers (CreateWorkerRequest supports modelProvider),
  // so it shares the provider-first ModelPicker with the Worker creation page.
  const modelCatalog = buildModelCandidateCatalog(modelOptions ?? []);

  // ── Inline Worker creation (matches plugin: explicit POST /workers before adding, no implicit auto-creation) ──
  const [nwOpen, setNwOpen] = useState(false);
  const [nw, setNw] = useState(EMPTY_NEW_WORKER);
  const [nwBusy, setNwBusy] = useState(false);
  const [nwError, setNwError] = useState<string | null>(null);
  /** Entries created inline in this session but not yet in the parent's refreshed workers query: merged into options,
   *  so the Leader/Workers dropdowns can select them immediately (otherwise the new name is missing from the dropdown and the
   *  Leader value auto-filled by role=leader shows blank in the Select). */
  const [createdWorkers, setCreatedWorkers] = useState<{ name: string; model?: string }[]>([]);

  // Options = existing Workers + ones created this session (supplement until parent refresh, carrying the model entered at creation).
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
  // Leader is chosen from existing (or newly created) Workers; Worker options exclude the current Leader (no double adding).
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
      // role=leader: the new Worker directly becomes this team's Leader (matches the plugin member row role
      // choice; the Controller team CRD's team_leader references the name, saving before readiness is valid).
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
            <Label>{$t('components.dashboard.sections.teams.team-create-dialog.TeamCreateDialog.38')}</Label>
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

          {/* Inline Worker creation (matches plugin collapsible; collapsed by default, the main path is still picking existing ones) */}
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
                {/* Matches the plugin CrdManage member row { name, role }: after creating a Worker
                    choose Leader (team_leader) or ordinary Worker. */}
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
                  {/* Inline Worker creation actually uses POST /workers; CreateWorkerRequest supports
                      modelProvider; same provider-first selection as the Worker creation page. */}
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
