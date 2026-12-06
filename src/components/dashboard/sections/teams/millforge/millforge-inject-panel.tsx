'use client';

// MillForge inject panel — inject mode (update selected Workers / create Workers and inject) + mapping
// picking an existing worker per role / create_workers rows (name/role/model) + apply soul switch
// + inject button; the result table shows per-worker status (souls/created itemized + partial); SOUL conflicts
// before overwrite require explicit confirmation. Writes the Worker CR (Controller PUT/POST /workers).

import { AlertTriangle, CheckCircle2, Loader2, MinusCircle, XCircle } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { MillforgeInjectEntry, WorkerResponse } from '@/lib/agentteams-api';
import type { MillforgeInjectMode } from './use-millforge-core';
import type { MillforgeCore } from './use-millforge-core';
import { $t } from '@/lib/i18n';

const MODES: { value: MillforgeInjectMode; label: string }[] = [
  { value: 'mapping', get label() { return $t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MODES.1'); } },
  { value: 'create', get label() { return $t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MODES.2'); } },
];

function StatusCell({ entry }: { entry: MillforgeInjectEntry }) {
  if (entry.status === 'unchanged') {
    return (
      <span className="inline-flex items-center gap-1 text-muted-foreground">
        <MinusCircle className="size-3" aria-hidden="true" />
        {$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.StatusCell.1')}
      </span>
    );
  }
  if (entry.status === 'ok') {
    return (
      <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
        <CheckCircle2 className="size-3" aria-hidden="true" />
        {$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.StatusCell.3', entry.verified ? $t('components.dashboard.sections.teams.millforge.millforge-inject-panel.StatusCell.2') : '')}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-destructive">
      <XCircle className="size-3" aria-hidden="true" />
      {$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.StatusCell.4')}
    </span>
  );
}

const MODE_LABELS: Record<string, string> = {
  get overwrite() { return $t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MODE_LABELS.1'); },
  get unchanged() { return $t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MODE_LABELS.2'); },
  get rollback() { return $t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MODE_LABELS.3'); },
  get apply() { return $t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MODE_LABELS.4'); },
};

export function MillforgeInjectPanel({
  core,
  workers,
  teamName,
  modelAliases = [],
}: {
  core: MillforgeCore;
  workers: WorkerResponse[];
  teamName: string;
  /** Model candidates for new Worker rows (same source as Worker model editing; empty = pure free input). */
  modelAliases?: readonly string[];
}) {
  const {
    build,
    injectMode,
    setInjectMode,
    mapping,
    setMapping,
    createRows,
    setCreateRows,
    applySoul,
    setApplySoul,
    injecting,
    injectError,
    injectResult,
    doInject,
    soulConflicts,
    confirmSoulOverwrite,
    cancelSoulOverwrite,
    rollbackSoul,
  } = core;

  if (!build) return null;
  const budgetAllOk = build.roles.every((role) => role.budget_ok);
  const workerOptions = workers.map((worker) => ({
    value: worker.name,
    label: $t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.1', worker.name, worker.role || 'worker', worker.team ? ` · ${worker.team}` : ''),
  }));

  const resultRows = injectResult
    ? [
        ...injectResult.souls.map((entry) => ({ kind: $t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.2'), target: entry.worker || '—', entry })),
        ...injectResult.created.map((entry) => ({ kind: $t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.3'), target: entry.name || '—', entry })),
      ]
    : [];

  return (
    <div className="space-y-2">
      <div className="inline-flex overflow-hidden rounded-md border" role="group" aria-label={$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.4')}>
        {MODES.map((mode) => (
          <button
            key={mode.value}
            type="button"
            aria-pressed={injectMode === mode.value}
            onClick={() => setInjectMode(mode.value)}
            className={`min-h-9 px-2.5 text-xs ${
              injectMode === mode.value ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
            }`}
          >
            {mode.label}
          </button>
        ))}
      </div>

      {injectMode === 'mapping' ? (
        <div className="space-y-1">
          <p className="text-xs font-semibold text-muted-foreground">
            {$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.5')}
          </p>
          {build.roles.map((role) => (
            <div
              key={role.role}
              className="flex items-center gap-2"
              data-testid={`millforge-mapping-${role.role}`}
            >
              <span className="w-28 shrink-0 truncate font-mono text-xs">
                {role.role}
                <span className="text-muted-foreground">{$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.6', role.kind)}</span>
              </span>
              <Select
                value={mapping[role.role] || undefined}
                onValueChange={(value) => setMapping({ ...mapping, [role.role]: value })}
              >
                <SelectTrigger
                  className="h-8 min-w-0 flex-1 text-xs"
                  aria-label={$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.7', role.role)}
                >
                  <SelectValue placeholder={$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.8')} />
                </SelectTrigger>
                <SelectContent>
                  {workerOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value} className="text-xs">
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-1">
          <p className="text-xs font-semibold text-muted-foreground">
            {$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.9')}
          </p>
          {createRows.map((row) => (
            <div key={row.key} className="space-y-1 rounded-md border border-dashed p-1.5">
              <p className="text-xs text-muted-foreground">
                {$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.10')}<span className="font-mono">{row.role_id}</span>
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <Input
                  aria-label={$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.11', row.role_id)}
                  className="h-8 min-w-0 flex-[1_1_140px] text-xs"
                  placeholder={$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.12', teamName || 'team', row.role_id)}
                  value={row.name}
                  onChange={(event) =>
                    setCreateRows((previous) =>
                      previous.map((item) =>
                        item.key === row.key ? { ...item, name: event.target.value } : item,
                      ),
                    )
                  }
                />
                <Select
                  value={row.role}
                  onValueChange={(value) =>
                    setCreateRows((previous) =>
                      previous.map((item) =>
                        item.key === row.key
                          ? { ...item, role: value as 'team_leader' | 'worker' }
                          : item,
                      ),
                    )
                  }
                >
                  <SelectTrigger className="h-8 w-32 text-xs" aria-label={$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.13', row.role_id)}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="team_leader" className="text-xs">
                      team_leader
                    </SelectItem>
                    <SelectItem value="worker" className="text-xs">
                      worker
                    </SelectItem>
                  </SelectContent>
                </Select>
                <Combobox
                  ariaLabel={$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.14', row.role_id)}
                  className="min-w-0 flex-[1_1_140px]"
                  inputClassName="text-xs"
                  placeholder={$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.15')}
                  value={row.model}
                  options={modelAliases}
                  onChange={(model) =>
                    setCreateRows((previous) =>
                      previous.map((item) =>
                        item.key === row.key ? { ...item, model } : item,
                      ),
                    )
                  }
                />
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex min-h-9 items-center gap-1.5 text-xs">
          <input
            type="checkbox"
            className="size-3.5"
            checked={applySoul}
            onChange={(event) => setApplySoul(event.target.checked)}
          />
          {$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.16')}
        </label>
        <span className="text-xs text-muted-foreground">
          {$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.17')}
        </span>
      </div>

      {!budgetAllOk ? (
        <Alert className="py-2">
          <AlertTriangle className="size-4" aria-hidden="true" />
          <AlertDescription className="text-xs">
            {$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.18')}
          </AlertDescription>
        </Alert>
      ) : null}

      <Button
        size="sm"
        className="h-10 min-h-10"
        data-testid="millforge-inject"
        disabled={!budgetAllOk || !teamName || injecting}
        onClick={() => void doInject(teamName)}
      >
        {injecting ? (
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
        ) : null}
        {$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.19', teamName || '—')}
      </Button>

      {injectError ? (
        <Alert variant="destructive">
          <XCircle className="size-4" aria-hidden="true" />
          <AlertTitle>{$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.20')}</AlertTitle>
          <AlertDescription className="break-all font-mono text-xs">
            {injectError}
          </AlertDescription>
        </Alert>
      ) : null}

      {injectResult ? (
        <div className="space-y-1">
          <p className="flex items-center gap-1 text-xs font-semibold text-muted-foreground">
            {injectResult.partial ? (
              <>
                <AlertTriangle className="size-3 text-amber-500" aria-hidden="true" />
                {$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.21')}
              </>
            ) : (
              $t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.22')
            )}
            {injectResult.partial ? (
              <Badge variant="outline" className="text-xs">
                partial
              </Badge>
            ) : null}
          </p>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="h-8 text-xs">{$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.44')}</TableHead>
                  <TableHead className="h-8 text-xs">{$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.23')}</TableHead>
                  <TableHead className="h-8 text-xs">{$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.24')}</TableHead>
                  <TableHead className="h-8 text-xs">{$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.25')}</TableHead>
                  <TableHead className="h-8 text-xs">{$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.26')}</TableHead>
                  <TableHead className="h-8 text-xs">{$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.27')}</TableHead>
                  <TableHead className="h-8 text-xs">{$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.28')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {resultRows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-xs text-muted-foreground">
                      —
                    </TableCell>
                  </TableRow>
                ) : (
                  resultRows.map((row) => (
                    <TableRow key={`${row.entry.role_id}:${row.target}`}>
                      <TableCell className="max-w-40 truncate py-1 text-xs">{row.target}</TableCell>
                      <TableCell className="py-1 font-mono text-xs">{row.entry.role_id}</TableCell>
                      <TableCell className="py-1 text-xs">{row.kind}</TableCell>
                      <TableCell className="py-1 text-xs">
                        <StatusCell entry={row.entry} />
                      </TableCell>
                      <TableCell className="py-1 text-xs">
                        {MODE_LABELS[row.entry.mode || ''] || '—'}
                      </TableCell>
                      <TableCell className="max-w-56 py-1 text-xs break-all">
                        {row.entry.error ? (
                          <span className="font-mono text-destructive">{row.entry.error}</span>
                        ) : (
                          '—'
                        )}
                      </TableCell>
                      <TableCell className="py-1">
                        {row.entry.prev_sha256 && row.entry.mode === 'overwrite' ? (
                          <Button
                            variant="link"
                            size="sm"
                            className="h-6 p-0 text-xs"
                            onClick={async () => {
                              const ok = await rollbackSoul(row.target);
                              if (ok) {
                                // Refresh history right after a successful rollback (backend already recorded the rollback).
                                void core.loadInjections();
                              }
                            }}
                          >
                            {$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.29')}
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
          <p className="text-xs text-muted-foreground">
            {$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.30')}
            {injectResult.core_skill.status === 'ok' ? (
              <span className="text-emerald-600 dark:text-emerald-400">
                {$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.33', injectResult.core_skill.assigned?.length
                  ? $t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.32', injectResult.core_skill.assigned.join($t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.31')))
                  : '')}
              </span>
            ) : injectResult.core_skill.status === 'skipped' ? (
              <span>{$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.34')}</span>
            ) : (
              <span className="text-amber-600 dark:text-amber-400">{$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.35')}</span>
            )}
            {injectResult.core_skill.detail ? ` — ${injectResult.core_skill.detail}` : ''}
          </p>
        </div>
      ) : null}

      <AlertDialog
        open={!!soulConflicts}
        onOpenChange={(open) => {
          if (!open) cancelSoulOverwrite();
        }}
      >
        <AlertDialogContent className="max-h-[80vh] max-w-[95vw] overflow-y-auto sm:max-w-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.36')}</AlertDialogTitle>
            <AlertDialogDescription>
              {$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.37')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1 text-xs">
            {(soulConflicts || []).map((target) => (
              <div key={target.worker} className="rounded-md border p-2">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-mono">{target.worker}</span>
                  <Badge variant="outline" className="text-xs">
                    {target.role_id}
                  </Badge>
                  <span className="text-muted-foreground">
                    {$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.40', target.prev_provenance?.millforge
                      ? $t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.38', String(target.prev_provenance.build || target.prev_provenance.instance_fp || '').slice(0, 10))
                      : $t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.39'))}
                  </span>
                  <span className="text-muted-foreground">{$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.41', target.prev_len ?? '—')}</span>
                </p>
                <p className="truncate font-mono text-xs text-muted-foreground">
                  {target.prev_head || '—'}
                </p>
              </div>
            ))}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={cancelSoulOverwrite}>{$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.42')}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => void confirmSoulOverwrite()}
            >
              {$t('components.dashboard.sections.teams.millforge.millforge-inject-panel.MillforgeInjectPanel.43')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
