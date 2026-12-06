'use client';

// Team members section (team settings drawer B3): Leader + Worker rows, batch model brush,
// add/remove members. Save = team PUT (full workerMembers replacement) + for changed rows only,
// one PUT /workers each to write the model — inline "change model" uses the unified WorkerModelDialog (direct write).
// Missing/dangling references are flagged red and block submit (the Controller would 400; the UI blocks first).

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  Crown,
  Loader2,
  Plus,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { WorkerModelDialog } from '@/components/dashboard/sections/workers/worker-model-dialog';
import { workerPickerLabel } from '@/components/dashboard/sections/shared/member-picker';
import { useUpdateTeam, useUpdateWorker } from '@/hooks/use-agentteams-mutations';
import { formatErrorMessage } from '@/lib/api-error';
import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';
import { getAvailableWorkers } from './team-selectors';
import {
  applyBatchModel,
  buildMemberUpdate,
  buildMemberRows,
  changedMemberModels,
  missingMemberNames,
  type TeamMemberRow,
} from './team-drawer-logic';
import { $t } from '@/lib/i18n';

const ROLE_LABEL: Record<TeamMemberRow['role'], string> = {
  team_leader: 'Leader',
  worker: 'Worker',
};

const BATCH_EMPTY = $t('components.dashboard.sections.teams.team-members-panel.BATCH_EMPTY.1');

/** Batch brush summary: provider + model; when unselected, hint at the empty semantics. */
function batchSummary(batch: { provider: string; model: string }): string {
  if (!batch.model) return BATCH_EMPTY;
  return batch.provider ? `${batch.provider} · ${batch.model}` : batch.model;
}

export function TeamMembersPanel({
  team,
  workers,
  modelOptions,
  sessionIssue,
  onChanged,
}: {
  team: TeamResponse;
  workers: WorkerResponse[];
  modelOptions: ModelSelectionOption[];
  sessionIssue?: string | null;
  onChanged?: () => void;
}) {
  const [rows, setRows] = useState<TeamMemberRow[]>(() => buildMemberRows(team, workers));
  const [leaderBatch, setLeaderBatch] = useState({ provider: '', model: '' });
  const [workerBatch, setWorkerBatch] = useState({ provider: '', model: '' });
  const [batchDialog, setBatchDialog] = useState<null | 'team_leader' | 'worker'>(null);
  const [modelTarget, setModelTarget] = useState<TeamMemberRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const updateTeam = useUpdateTeam();
  const updateWorker = useUpdateWorker();

  const missing = missingMemberNames(rows);
  const hasLeader = rows.some((row) => row.role === 'team_leader');
  const modelChanges = changedMemberModels(rows);
  const memberNames = useMemo(() => rows.map((row) => row.name), [rows]);
  const addOptions = useMemo(
    () => (hasLeader ? getAvailableWorkers(workers, team.name, memberNames) : []),
    [hasLeader, memberNames, team.name, workers],
  );

  const currentNames = new Set(memberNames);
  const currentLeader = rows.find((row) => row.role === 'team_leader')?.name ?? '';
  const leaderOptions = workers.filter((worker) => memberNames.includes(worker.name) || !worker.team);
  const memberChanged =
    currentLeader !== (team.leaderName || '') ||
    (team.workerNames ?? []).some((name) => !currentNames.has(name)) ||
    [...currentNames].some(
      (name) => name !== currentLeader && !(team.workerNames ?? []).includes(name),
    );
  const dirty = memberChanged || modelChanges.length > 0;
  const blocked = missing.length > 0 || !hasLeader;
  const leaderCount = rows.filter((row) => row.role === 'team_leader').length;
  const workerCount = rows.filter((row) => row.role === 'worker').length;
  const leaderSummary = batchSummary(leaderBatch);
  const workerSummary = batchSummary(workerBatch);

  const addMember = (name: string) => {
    const worker = workers.find((item) => item.name === name);
    if (!worker) return;
    setRows((previous) => [
      ...previous,
      {
        name,
        role: 'worker',
        model: worker.model || '',
        provider: worker.modelProvider ?? '',
        baseModel: worker.model || '',
        baseProvider: worker.modelProvider,
        missing: false,
      },
    ]);
    setError(null);
  };

  const removeMember = (name: string) => {
    setRows((previous) => previous.filter((row) => !(row.role === 'worker' && row.name === name)));
    setError(null);
  };

  const selectLeader = (name: string) => {
    const worker = workers.find((item) => item.name === name);
    if (!worker) return;
    setRows((previous) => {
      const existing = previous.find((row) => row.name === name);
      const leader: TeamMemberRow = existing ? { ...existing, role: 'team_leader' } : {
        name, role: 'team_leader', model: worker.model || '', provider: worker.modelProvider ?? '',
        baseModel: worker.model || '', baseProvider: worker.modelProvider, missing: false,
      };
      return [leader, ...previous.filter((row) => row.name !== name).map((row): TeamMemberRow => ({ ...row, role: 'worker' }))];
    });
    setError(null);
  };

  const handleSave = async () => {
    if (blocked || saving) return;
    setSaving(true);
    setError(null);
    try {
      const { leader, workerNames } = buildMemberUpdate(rows);
      // Don't PUT the team again when the member set is unchanged (e.g. only batch model changes).
      if (memberChanged) {
        await updateTeam.mutateAsync({ name: team.name, data: { workerNames, leader } });
      }
      // After member changes succeed, write models row by row: send only changed rows, report failed rows individually.
      // modelProvider is carried only when the row's provider really changed and is non-empty (unchanged = keep current value).
      for (const change of modelChanges) {
        await updateWorker.mutateAsync({
          name: change.name,
          data: {
            model: change.model,
            ...(change.modelProvider ? { modelProvider: change.modelProvider } : {}),
          },
        });
      }
      setRows((previous) =>
        previous.map((row) => ({
          ...row,
          baseModel: row.model,
          baseProvider: row.provider.trim() || row.baseProvider,
        })),
      );
      onChanged?.();
    } catch (err) {
      setError(formatErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  // Batch dialog save: only update local drafts (rows are PUT one by one on team save); empty model = clear that batch selection.
  const applyBatchSelection = async (
    role: 'team_leader' | 'worker',
    selection: { provider: string; model: string },
  ) => {
    const model = selection.model.trim();
    const provider = selection.provider.trim();
    if (!model) {
      if (role === 'team_leader') setLeaderBatch({ provider: '', model: '' });
      else setWorkerBatch({ provider: '', model: '' });
      return;
    }
    if (role === 'team_leader') setLeaderBatch({ provider, model });
    else setWorkerBatch({ provider, model });
    setRows((previous) => applyBatchModel(previous, role, model, provider));
  };

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label>{$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.36')}</Label>
        <Select value={currentLeader} onValueChange={selectLeader} disabled={saving}>
          <SelectTrigger className="w-full sm:max-w-md" aria-label={$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.37')}><SelectValue placeholder={$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.1')} /></SelectTrigger>
          <SelectContent>
            {currentLeader && !leaderOptions.some((worker) => worker.name === currentLeader) && <SelectItem value={currentLeader} disabled>{$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.2', currentLeader)}</SelectItem>}
            {leaderOptions.map((worker) => <SelectItem key={worker.name} value={worker.name}>{worker.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.3')}</p>
      </div>
      <div className="overflow-hidden rounded-lg border">
        <table className="w-full table-fixed text-left text-xs">
          <thead className="bg-muted/40 text-muted-foreground">
            <tr><th className="p-3 font-medium">{$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.38')}</th><th className="w-20 p-3 font-medium">{$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.4')}</th><th className="hidden p-3 font-medium sm:table-cell">{$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.5')}</th><th className="w-32 p-3 font-medium">{$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.6')}</th></tr>
          </thead>
          <tbody>{rows.map((row) => {
            const changed = row.model.trim() && row.model.trim() !== row.baseModel.trim();
            return <tr key={row.name} data-testid={`member-${row.name}`} className={`border-t ${row.missing ? 'bg-destructive/5' : ''}`}>
              <td className="p-3">
                <div className="flex min-w-0 items-center gap-2">
                  {row.role === 'team_leader' ? <Crown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" /> : <Bot className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
                  <span className="truncate font-medium" title={row.name}>{row.name}</span>
                </div>
                <p className="mt-1 truncate text-muted-foreground sm:hidden" title={row.model}>{row.model || $t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.7')}</p>
                {row.missing && <Badge variant="destructive" className="mt-1 text-xs">{$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.8')}</Badge>}
              </td>
              <td className="p-3"><Badge variant="outline" className="text-xs">{ROLE_LABEL[row.role]}</Badge></td>
              <td className="hidden min-w-0 p-3 sm:table-cell"><p className="truncate font-mono text-muted-foreground" title={row.model}>{row.model || $t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.9')}</p>{changed && <span className="text-amber-600">{$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.10')}</span>}</td>
              <td className="p-2"><div className="flex flex-wrap gap-1">
                <Button variant="ghost" size="sm" className="px-2 text-xs" disabled={row.missing} onClick={() => setModelTarget(row)}>{$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.11')}</Button>
                {row.role === 'worker' && <Button variant="ghost" size="sm" className="px-2 text-xs text-muted-foreground" onClick={() => removeMember(row.name)} aria-label={$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.12', row.name)}><X className="size-3" aria-hidden="true" />{$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.13')}</Button>}
              </div></td>
            </tr>;
          })}</tbody>
        </table>
      </div>

      {/* Add member: pick only from existing Workers */}
      <div className="space-y-1">
        <Label className="text-xs">{$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.14')}</Label>
        {addOptions.length > 0 ? (
          // key remounts by member count: returns to the placeholder immediately after selection (same technique as MemberPicker).
          <Select key={rows.length} onValueChange={addMember}>
            <SelectTrigger className="min-h-11 w-full sm:min-h-9" aria-label={$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.15')}>
              <SelectValue placeholder={$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.16')} />
            </SelectTrigger>
            <SelectContent>
              {addOptions.map((worker) => (
                <SelectItem key={worker.name} value={worker.name}>
                  {workerPickerLabel(worker.name, worker.model)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <Plus className="size-3.5" aria-hidden="true" />
            {$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.17')}
          </p>
        )}
      </div>

      {missing.length > 0 && (
        <p className="flex items-start gap-1.5 text-xs text-red-600 dark:text-red-400">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>
            {$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.19', missing.join($t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.18')))}
          </span>
        </p>
      )}
      {!hasLeader && (
        <p className="text-xs text-red-600 dark:text-red-400">
          {$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.20')}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}

      <details className="rounded-lg border p-3">
        <summary className="cursor-pointer text-sm">{$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.21')}</summary>
      <div className="mt-3 space-y-2">
        <p className="text-xs font-semibold text-muted-foreground">
          {$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.22')}
        </p>
        <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0 space-y-1" data-testid="batch-leader">
            <Label className="text-xs">{$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.23', leaderCount)}</Label>
            <div className="flex min-w-0 items-center gap-2">
              <div
                className="min-w-0 flex-1 truncate rounded-md border bg-background px-2 py-1.5 font-mono text-xs text-muted-foreground"
                title={leaderSummary}
              >
                {leaderSummary}
              </div>
              <Button
                variant="outline"
                size="sm"
                className="min-h-11 shrink-0 text-xs sm:min-h-9"
                onClick={() => setBatchDialog('team_leader')}
              >
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                {$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.24')}
              </Button>
            </div>
          </div>
          <div className="min-w-0 space-y-1" data-testid="batch-workers">
            <Label className="text-xs">{$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.25', workerCount)}</Label>
            <div className="flex min-w-0 items-center gap-2">
              <div
                className="min-w-0 flex-1 truncate rounded-md border bg-background px-2 py-1.5 font-mono text-xs text-muted-foreground"
                title={workerSummary}
              >
                {workerSummary}
              </div>
              <Button
                variant="outline"
                size="sm"
                className="min-h-11 shrink-0 text-xs sm:min-h-9"
                onClick={() => setBatchDialog('worker')}
              >
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                {$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.26')}
              </Button>
            </div>
          </div>
        </div>
        <p className="mt-2 text-xs text-muted-foreground break-words">
          {$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.27')}
        </p>
        {sessionIssue ? (
          <p className="mt-2 text-xs text-amber-600 break-words">
            {$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.28', sessionIssue)}
          </p>
        ) : null}
      </div>

      </details>

      <div className="flex items-center gap-2">
        <Button
          size="sm"
          className="min-h-11 sm:min-h-9"
          data-testid="members-save"
          disabled={!dirty || blocked || saving}
          onClick={() => void handleSave()}
        >
          {saving ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Check className="size-3.5" aria-hidden="true" />
          )}
          {$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.29')}
        </Button>
        <span className="text-xs text-muted-foreground">
          {modelChanges.length > 0
            ? $t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.30', modelChanges.length)
            : $t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.31')}
        </span>
      </div>

      <WorkerModelDialog
        open={!!modelTarget}
        workerName={modelTarget?.name ?? ''}
        model={modelTarget?.model ?? ''}
        modelProvider={modelTarget?.provider || modelTarget?.baseProvider || ''}
        modelOptions={modelOptions}
        sessionIssue={sessionIssue}
        onOpenChange={(open) => !open && setModelTarget(null)}
        onSaved={({ model, provider }) => {
          const next = model.trim();
          const target = modelTarget?.name;
          if (target && next) {
            setRows((previous) =>
              previous.map((row) =>
                row.name === target
                  ? {
                      ...row,
                      model: next,
                      baseModel: next,
                      provider,
                      baseProvider: provider || row.baseProvider,
                    }
                  : row,
              ),
            );
          }
          setModelTarget(null);
          onChanged?.();
        }}
      />

      {/* The batch brush reuses the same model dialog (the one and only ModelPicker); save only updates local rows. */}
      <WorkerModelDialog
        open={batchDialog === 'team_leader'}
        title={$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.32')}
        workerName={$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.33')}
        model={leaderBatch.model}
        modelProvider={leaderBatch.provider}
        modelOptions={modelOptions}
        sessionIssue={sessionIssue}
        onOpenChange={(open) => !open && setBatchDialog(null)}
        onSave={(selection) => applyBatchSelection('team_leader', selection)}
      />
      <WorkerModelDialog
        open={batchDialog === 'worker'}
        title={$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.34')}
        workerName={$t('components.dashboard.sections.teams.team-members-panel.TeamMembersPanel.35')}
        model={workerBatch.model}
        modelProvider={workerBatch.provider}
        modelOptions={modelOptions}
        sessionIssue={sessionIssue}
        onOpenChange={(open) => !open && setBatchDialog(null)}
        onSave={(selection) => applyBatchSelection('worker', selection)}
      />
    </div>
  );
}
