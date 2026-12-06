'use client';

import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Brain, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { agentteamsApi, type HumanConfigRecord } from '@/lib/agentteams-api';
import { ApiError, formatErrorMessage } from '@/lib/api-error';
import { useModelSelection } from '@/hooks/use-model-selection';
import {
  MODEL_ACCESS_ROLES,
  allSurfacesLocked,
  buildModelAccessPayload,
  capabilitiesFromHumanRecord,
  draftFromHumanRecord,
  emptyScope,
  findPairIssues,
  type ModelAccessCliDraft,
  type ModelAccessDraft,
  type ModelAccessPair,
  type ModelAccessScopeDraft,
} from '@/lib/model-access';
import {
  buildModelCandidateCatalog,
  modelOptionsForProvider,
  type ModelCandidateCatalog,
} from '@/lib/model-catalog';
import { toast } from 'sonner';
import { $t } from '@/lib/i18n';

const CLI_OPTIONS = ['qwen-code', 'opencode', 'qoder'] as const;
const NO_TABLE = '__none__';
// Radix Select forbids an empty-string item value; the wire value for the
// default role is "" (all roles), so the trigger uses a sentinel.
const DEFAULT_ROLE = '__default__';

function PairRows({
  entries,
  catalog,
  disabled,
  onChange,
}: {
  entries: ModelAccessPair[];
  catalog: ModelCandidateCatalog;
  disabled: boolean;
  onChange: (_next: ModelAccessPair[]) => void;
}) {
  const patch = (index: number, next: ModelAccessPair) =>
    onChange(entries.map((item, i) => (i === index ? next : item)));
  return (
    <div className="space-y-1.5">
      {entries.map((entry, index) => {
        // One filled and one empty = incomplete row: inline red text warns first, and the save gate has its own summary block.
        const incomplete = Boolean(entry.provider.trim()) !== Boolean(entry.model.trim());
        return (
          <div key={index} className="space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Combobox
                value={entry.provider}
                options={catalog.providers}
                ariaLabel={`provider ${index + 1}`}
                placeholder={$t('components.dashboard.sections.humans.human-model-access-dialog.PairRows.1')}
                className="min-w-[120px] flex-1"
                disabled={disabled}
                onChange={(provider) => patch(index, { ...entry, provider })}
              />
              <Combobox
                value={entry.model}
                options={modelOptionsForProvider(catalog, entry.provider)}
                ariaLabel={`model ${index + 1}`}
                placeholder={$t('components.dashboard.sections.humans.human-model-access-dialog.PairRows.2')}
                className="min-w-[120px] flex-1"
                disabled={disabled}
                onChange={(model) =>
                  patch(index, {
                    ...entry,
                    model,
                    // Reverse-look up provider by binding when choosing a model; don't overwrite a filled provider.
                    provider:
                      entry.provider.trim() || !model.trim()
                        ? entry.provider
                        : (catalog.providerByModel[model.trim()] ?? ''),
                  })
                }
              />
              <Button
                variant="ghost"
                size="icon"
                className="min-h-11 min-w-11 shrink-0 text-muted-foreground"
                aria-label={$t('components.dashboard.sections.humans.human-model-access-dialog.PairRows.3', index + 1)}
                disabled={disabled}
                onClick={() => onChange(entries.filter((_, i) => i !== index))}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
            {incomplete && (
              <p className="text-xs text-destructive">{$t('components.dashboard.sections.humans.human-model-access-dialog.PairRows.4')}</p>
            )}
          </div>
        );
      })}
      <Button
        variant="outline"
        size="sm"
        className="min-h-11"
        disabled={disabled}
        onClick={() => onChange([...entries, { provider: '', model: '' }])}
      >
        <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
        {$t('components.dashboard.sections.humans.human-model-access-dialog.PairRows.5')}
      </Button>
    </div>
  );
}

function SurfaceSection({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5 rounded-md border border-border/70 p-2.5">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="text-xs font-semibold">{title}</span>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

function ScopeEditor({
  scope,
  index,
  tables,
  catalog,
  disabled,
  onChange,
  onRemove,
}: {
  scope: ModelAccessScopeDraft;
  index: number;
  tables: string[];
  catalog: ModelCandidateCatalog;
  disabled: boolean;
  onChange: (_next: ModelAccessScopeDraft) => void;
  onRemove: () => void;
}) {
  const tableOptions = scope.table && !tables.includes(scope.table)
    ? [...tables, scope.table]
    : tables;
  const usedClis = scope.codingCli.map((cli) => cli.cli);
  const freeClis = CLI_OPTIONS.filter((cli) => !usedClis.includes(cli));
  const setCli = (cliIndex: number, next: ModelAccessCliDraft) => {
    onChange({
      ...scope,
      codingCli: scope.codingCli.map((item, i) => (i === cliIndex ? next : item)),
    });
  };

  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold">{$t('components.dashboard.sections.humans.human-model-access-dialog.ScopeEditor.1', index + 1)}</span>
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto min-h-11 text-destructive hover:text-destructive"
          onClick={onRemove}
          disabled={disabled}
        >
          <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
          {$t('components.dashboard.sections.humans.human-model-access-dialog.ScopeEditor.2')}
        </Button>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <div className="space-y-1">
          <Label className="text-xs">{$t('components.dashboard.sections.humans.human-model-access-dialog.ScopeEditor.3')}</Label>
          <Select
            value={scope.role || DEFAULT_ROLE}
            onValueChange={(value) =>
              onChange({ ...scope, role: value === DEFAULT_ROLE ? '' : value })
            }
            disabled={disabled}
          >
            <SelectTrigger className="w-full" aria-label={$t('components.dashboard.sections.humans.human-model-access-dialog.ScopeEditor.4', index + 1)}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MODEL_ACCESS_ROLES.map((role) => (
                <SelectItem key={role.value || DEFAULT_ROLE} value={role.value || DEFAULT_ROLE}>
                  {role.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{$t('components.dashboard.sections.humans.human-model-access-dialog.ScopeEditor.5')}</Label>
          <Select
            value={scope.table || NO_TABLE}
            onValueChange={(value) =>
              onChange({ ...scope, table: value === NO_TABLE ? '' : value })
            }
            disabled={disabled}
          >
            <SelectTrigger className="w-full" aria-label={$t('components.dashboard.sections.humans.human-model-access-dialog.ScopeEditor.6', index + 1)}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_TABLE}>{$t('components.dashboard.sections.humans.human-model-access-dialog.ScopeEditor.7')}</SelectItem>
              {tableOptions.map((name) => (
                <SelectItem key={name} value={name}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {scope.table ? (
        <p className="text-xs text-muted-foreground">
          {$t('components.dashboard.sections.humans.human-model-access-dialog.ScopeEditor.8', scope.table)}
        </p>
      ) : (
        <div className="space-y-2">
          <SurfaceSection title={$t('components.dashboard.sections.humans.human-model-access-dialog.ScopeEditor.9')} hint={$t('components.dashboard.sections.humans.human-model-access-dialog.ScopeEditor.10')}>
            <PairRows
              entries={scope.main}
              catalog={catalog}
              disabled={disabled}
              onChange={(main) => onChange({ ...scope, main })}
            />
          </SurfaceSection>

          <SurfaceSection title="spawn" hint={$t('components.dashboard.sections.humans.human-model-access-dialog.ScopeEditor.11')}>
            <label className="flex items-center gap-2 text-xs">
              <Switch
                checked={scope.spawn.inherit === true}
                onCheckedChange={(checked) =>
                  onChange({ ...scope, spawn: { ...scope.spawn, inherit: checked || undefined } })
                }
                disabled={disabled}
                aria-label={$t('components.dashboard.sections.humans.human-model-access-dialog.ScopeEditor.12', index + 1)}
              />
              {$t('components.dashboard.sections.humans.human-model-access-dialog.ScopeEditor.13')}
            </label>
            {!scope.spawn.inherit && (
              <PairRows
                entries={scope.spawn.entries}
                catalog={catalog}
                disabled={disabled}
                onChange={(entries) => onChange({ ...scope, spawn: { ...scope.spawn, entries } })}
              />
            )}
          </SurfaceSection>

          <SurfaceSection title="Coding CLI" hint="qwen-code / opencode / qoder">
            <div className="space-y-2">
              {scope.codingCli.map((cli, cliIndex) => (
                <div key={cliIndex} className="space-y-1.5 rounded-md border border-dashed p-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      value={cli.cli}
                      onValueChange={(value) => setCli(cliIndex, { ...cli, cli: value })}
                      disabled={disabled}
                    >
                      <SelectTrigger className="w-[150px]" aria-label={$t('components.dashboard.sections.humans.human-model-access-dialog.ScopeEditor.18', cliIndex + 1)}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(CLI_OPTIONS.includes(cli.cli as (typeof CLI_OPTIONS)[number])
                          ? [...CLI_OPTIONS]
                          : [cli.cli, ...CLI_OPTIONS]
                        ).map((name) => (
                          <SelectItem key={name} value={name}>
                            {name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <label className="flex items-center gap-2 text-xs">
                      <Switch
                        checked={cli.inherit === true}
                        onCheckedChange={(checked) =>
                          setCli(cliIndex, { ...cli, inherit: checked || undefined })
                        }
                        disabled={disabled}
                        aria-label={$t('components.dashboard.sections.humans.human-model-access-dialog.ScopeEditor.14', cliIndex + 1)}
                      />
                      {$t('components.dashboard.sections.humans.human-model-access-dialog.ScopeEditor.15')}
                    </label>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="ml-auto min-h-11 text-destructive hover:text-destructive"
                      onClick={() =>
                        onChange({
                          ...scope,
                          codingCli: scope.codingCli.filter((_, i) => i !== cliIndex),
                        })
                      }
                      disabled={disabled}
                    >
                      {$t('components.dashboard.sections.humans.human-model-access-dialog.ScopeEditor.16')}
                    </Button>
                  </div>
                  {!cli.inherit && (
                    <PairRows
                      entries={cli.entries}
                      catalog={catalog}
                      disabled={disabled}
                      onChange={(entries) => setCli(cliIndex, { ...cli, entries })}
                    />
                  )}
                </div>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="min-h-11"
                disabled={disabled || freeClis.length === 0}
                onClick={() =>
                  onChange({
                    ...scope,
                    codingCli: [...scope.codingCli, { cli: freeClis[0], entries: [] }],
                  })
                }
              >
                <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                {$t('components.dashboard.sections.humans.human-model-access-dialog.ScopeEditor.17')}
              </Button>
            </div>
          </SurfaceSection>
        </div>
      )}
    </div>
  );
}

export function HumanModelAccessDialog({
  open,
  humanName,
  record,
  canManage,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  humanName: string;
  record: HumanConfigRecord | null;
  canManage: boolean;
  onOpenChange: (_open: boolean) => void;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<ModelAccessDraft>(() => draftFromHumanRecord(record));
  const [dirty, setDirty] = useState(false);
  const [tables, setTables] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    agentteamsApi
      .listModelAccessTables()
      .then((result) => {
        if (alive) setTables(result.tables);
      })
      .catch(() => {
        if (alive) setTables([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  const capabilities = capabilitiesFromHumanRecord(record);
  const locked = allSurfacesLocked(capabilities);
  const readOnly = !canManage || locked;
  const issues = findPairIssues(draft);
  // provider / model candidates share the source with other model editing entries (use-model-selection).
  // With no candidates (Console session expired / no route configured), the Combobox still allows free input.
  const modelSelection = useModelSelection();
  const catalog = useMemo(
    () => buildModelCandidateCatalog(modelSelection.options),
    [modelSelection.options],
  );

  const updateScope = (index: number, next: ModelAccessScopeDraft) => {
    setDirty(true);
    setDraft((prev) => ({
      scopes: prev.scopes.map((scope, i) => (i === index ? next : scope)),
    }));
  };

  const save = async () => {
    if (readOnly || busy || issues.length > 0) return;
    setBusy(true);
    setError('');
    try {
      await agentteamsApi.saveHumanModelAccess(humanName, buildModelAccessPayload(draft));
      toast.success($t('components.dashboard.sections.humans.human-model-access-dialog.save.1'));
      onSaved();
      onOpenChange(false);
    } catch (err) {
      const prefix = err instanceof ApiError && err.status === 403 ? $t('components.dashboard.sections.humans.human-model-access-dialog.save.2') : '';
      setError(`${prefix}${formatErrorMessage(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-w-[95vw] sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Brain className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            {$t('components.dashboard.sections.humans.human-model-access-dialog.HumanModelAccessDialog.1', humanName)}
          </DialogTitle>
          <DialogDescription>
            {$t('components.dashboard.sections.humans.human-model-access-dialog.HumanModelAccessDialog.2')}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[62vh] space-y-3 overflow-y-auto py-1">
          {readOnly && (
            <p role="status" className="rounded-md border border-status-waiting/30 bg-status-waiting/5 p-2 text-xs text-status-waiting">
              {$t('components.dashboard.sections.humans.human-model-access-dialog.HumanModelAccessDialog.5', locked ? $t('components.dashboard.sections.humans.human-model-access-dialog.HumanModelAccessDialog.3') : $t('components.dashboard.sections.humans.human-model-access-dialog.HumanModelAccessDialog.4'))}
            </p>
          )}
          {error && (
            <p role="alert" className="break-words rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">
              {error}
            </p>
          )}
          {draft.scopes.length === 0 && (
            <p className="rounded-md border border-status-waiting/30 bg-status-waiting/5 p-2 text-xs text-status-waiting">
              {$t('components.dashboard.sections.humans.human-model-access-dialog.HumanModelAccessDialog.6')}
            </p>
          )}
          {issues.length > 0 && (
            <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">
              {$t('components.dashboard.sections.humans.human-model-access-dialog.HumanModelAccessDialog.7', issues.length)}
            </p>
          )}

          {draft.scopes.map((scope, index) => (
            <ScopeEditor
              key={index}
              scope={scope}
              index={index}
              tables={tables}
              catalog={catalog}
              disabled={readOnly || busy}
              onChange={(next) => updateScope(index, next)}
              onRemove={() => {
                setDirty(true);
                setDraft((prev) => ({
                  scopes: prev.scopes.filter((_, i) => i !== index),
                }));
              }}
            />
          ))}

          <Button
            variant="outline"
            className="min-h-11"
            disabled={readOnly || busy}
            onClick={() => {
              setDirty(true);
              setDraft((prev) => ({ scopes: [...prev.scopes, emptyScope()] }));
            }}
          >
            <Plus className="mr-1 h-4 w-4" aria-hidden="true" />
            {$t('components.dashboard.sections.humans.human-model-access-dialog.HumanModelAccessDialog.8')}
          </Button>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            className="min-h-11"
            onClick={() => onOpenChange(false)}
            disabled={busy}
          >
            {$t('components.dashboard.sections.humans.human-model-access-dialog.HumanModelAccessDialog.9')}
          </Button>
          <Button
            className="min-h-11"
            onClick={() => void save()}
            disabled={readOnly || busy || issues.length > 0 || !dirty}
          >
            {busy ? $t('components.dashboard.sections.humans.human-model-access-dialog.HumanModelAccessDialog.10') : $t('components.dashboard.sections.humans.human-model-access-dialog.HumanModelAccessDialog.11')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
