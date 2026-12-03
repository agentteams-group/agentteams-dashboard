'use client';

import { useEffect, useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useMcpCatalog, trustedCatalogServerNames } from '@/hooks/use-mcp-catalog';
import { useInfrastructure } from '@/hooks/use-agentteams-infrastructure';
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
import { Button } from '@/components/ui/button';
import { Loader2, Wand2 } from 'lucide-react';
import type { CreateWorkerRequest } from '@/lib/agentteams-api';
import { agentteamsApi } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';
import { workerNameError } from '@/lib/resource-name';
import { SoulField } from '@/components/dashboard/sections/shared/soul-field';
import { isPathLikeModel } from '@/lib/model-verdict';
import { SkillSelector } from '@/components/dashboard/sections/skills/skill-selector';
import { McpSelector } from '@/components/dashboard/sections/mcps/mcp-selector';
import { CREATABLE_WORKER_RUNTIMES } from '@/lib/runtime-options';
import { InfoTip } from '@/components/dashboard/info-tip';
import { $t } from '@/lib/i18n';

export interface AgentSpecTemplateOption {
  name: string;
  description: string;
  version: string;
}

export function WorkerCreateDialog({
  open,
  onOpenChange,
  value,
  onChange,
  isPending,
  onSubmit,
  modelOptions,
  sessionIssue,
  modelsLoading = false,
  agentSpecs,
}: {
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  value: CreateWorkerRequest;
  onChange: (_next: CreateWorkerRequest) => void;
  isPending: boolean;
  onSubmit: () => void;
  modelOptions: ModelSelectionOption[];
  sessionIssue?: string | null;
  modelsLoading?: boolean;
  agentSpecs?: AgentSpecTemplateOption[];
}) {
  const nameError = workerNameError(value.name);
  const infrastructure = useInfrastructure({ enabled: open });
  const gatewayMode = infrastructure.data?.higress?.mode;
  const modelIssue = sessionIssue ?? (modelsLoading
    ? $t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.1')
    : !gatewayMode
      ? infrastructure.isLoading ? $t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.2') : $t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.3')
      : null);
  const modelId = useId();
  const connectionId = useId();
  const [externalConnection, setExternalConnection] = useState('');
  useEffect(() => {
    if (!open) setExternalConnection('');
  }, [open]);
  const [selectedTemplate, setSelectedTemplate] = useState('');
  const [templateLoading, setTemplateLoading] = useState(false);
  const [templateNote, setTemplateNote] = useState<string | null>(null);
  const [templateError, setTemplateError] = useState<string | null>(null);

  const connectionsByModel = new Map<string, Set<string>>();
  for (const { alias, kind, binding } of modelOptions ?? []) {
    const model = alias.trim();
    const provider = binding?.providerName.trim();
    if (kind !== 'configured' || !binding?.available || !provider || !model || isPathLikeModel(model)) continue;
    const connections = connectionsByModel.get(model) ?? new Set<string>();
    connections.add(provider);
    connectionsByModel.set(model, connections);
  }
  // External gateways route by alias, so a model with several upstreams is
  // one choice with all of its connections shown, rather than a false override.
  const selections = [...connectionsByModel].flatMap(([model, connections]) =>
    (gatewayMode === 'external' ? [[...connections].join(' / ')] : [...connections])
      .map((provider) => ({ model, provider, value: JSON.stringify([provider, model]) })),
  );
  const modelProviders = [...new Set(selections.map((selection) => selection.provider))].sort((a, b) => a.localeCompare(b));
  const connection = gatewayMode === 'external'
    ? externalConnection || selections.find((selection) => selection.model === value.model)?.provider || ''
    : value.modelProvider || '';
  const connectionModels = selections.filter((selection) => selection.provider === connection);
  const selected = selections.find((selection) =>
    selection.model === value.model && selection.provider === connection,
  );
  // B7 21.1: MCP servers marked trusted in the catalog are checked by default when creating a Worker
  // (the operator can uncheck manually); when the catalog is unavailable (old Controller 404) there are no defaults.
  const mcpCatalog = useMcpCatalog();
  const defaultMcpNames = trustedCatalogServerNames(mcpCatalog);
  const handleTemplateSelect = async (templateName: string) => {
    if (!templateName || templateName === '__none__') {
      setSelectedTemplate('');
      setTemplateNote(null);
      setTemplateError(null);
      return;
    }
    setSelectedTemplate(templateName);
    setTemplateError(null);

    const spec = (agentSpecs ?? []).find((s) => s.name === templateName);
    if (!spec?.version) {
      const baseName = templateName.replace(/[^a-z0-9-]/g, '-').substring(0, 63);
      onChange({ ...value, name: baseName });
      setTemplateNote($t('components.dashboard.sections.workers.worker-create-dialog.handleTemplateSelect.1'));
      return;
    }

    setTemplateLoading(true);
    try {
      const mapping = await agentteamsApi.getAgentSpecDetail(templateName, spec.version);
      onChange({
        ...value,
        name: mapping.name,
        image: mapping.image || value.image,
        runtime: mapping.runtime,
        soul: mapping.soul || value.soul,
      });
      const parts: string[] = [];
      if (mapping.description) parts.push(mapping.description);
      if (mapping.from) parts.push($t('components.dashboard.sections.workers.worker-create-dialog.handleTemplateSelect.2', mapping.from));
      setTemplateNote(parts.join(' · ') || null);
    } catch (err) {
      setTemplateError(err instanceof Error ? err.message : $t('components.dashboard.sections.workers.worker-create-dialog.handleTemplateSelect.3'));
      const baseName = templateName.replace(/[^a-z0-9-]/g, '-').substring(0, 63);
      onChange({ ...value, name: baseName });
    } finally {
      setTemplateLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-w-[95vw] max-h-[90vh] overflow-hidden flex flex-col p-0 gap-0">
        <DialogHeader className="px-6 pt-6 pb-2 shrink-0">
          <DialogTitle>{$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.4')}</DialogTitle>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-2 space-y-4">
          {agentSpecs && agentSpecs.length > 0 && (
            <div className="rounded-lg border p-3 bg-muted/20 min-w-0">
              <div className="flex items-center gap-2 mb-2">
                <Wand2 className="h-4 w-4 shrink-0 text-violet-500" />
                <Label className="text-sm font-medium">{$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.5')}</Label>
                {templateLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
              </div>
              <Select value={selectedTemplate || undefined} onValueChange={handleTemplateSelect} disabled={templateLoading}>
                <SelectTrigger className="w-full min-w-0">
                  <SelectValue placeholder={$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.6')} />
                </SelectTrigger>
                <SelectContent className="max-w-[min(100vw-2rem,28rem)]">
                  <SelectItem value="__none__">{$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.7')}</SelectItem>
                  {agentSpecs.map((spec) => (
                    <SelectItem key={spec.name} value={spec.name} className="min-w-0">
                      <span className="block truncate">
                        <span className="font-medium">{spec.name}</span>
                        {spec.description && (
                          <span className="text-muted-foreground ml-2 text-xs">
                            - {spec.description.substring(0, 40)}
                          </span>
                        )}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {templateNote && (
                <p className="mt-2 text-xs text-muted-foreground break-words">{templateNote}</p>
              )}
              {templateError && (
                <p className="mt-2 text-xs text-amber-600 dark:text-amber-400 break-words">{templateError}</p>
              )}
              {selectedTemplate && selectedTemplate !== '__none__' && !templateLoading && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.8')}
                </p>
              )}
            </div>
          )}

          <div className="space-y-2 min-w-0">
            <Label>{$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.9')}</Label>
            <Input
              className="w-full min-w-0"
              value={value.name}
              onChange={(e) => onChange({ ...value, name: e.target.value })}
              placeholder="worker-name"
            />
            {nameError && <p className="text-xs text-red-600 dark:text-red-400">{nameError}</p>}
          </div>

          <div className="space-y-2 min-w-0">
            <div className="flex items-center gap-1">
              <Label>{$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.10')}</Label>
              <InfoTip label={$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.11')}>
                {$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.12')}
              </InfoTip>
            </div>
            <Select
              value={value.runtime}
              onValueChange={(v) => onChange({ ...value, runtime: v as CreateWorkerRequest['runtime'] })}
            >
              <SelectTrigger className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CREATABLE_WORKER_RUNTIMES.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2 min-w-0">
            <Label htmlFor={connectionId}>{$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.13')}</Label>
            <Select
              name="worker-model-connection"
              value={modelProviders.includes(connection) ? connection : ''}
              disabled={isPending || !!modelIssue || modelProviders.length === 0}
              onValueChange={(provider) => {
                setExternalConnection(provider);
                onChange({
                  ...value,
                  model: '',
                  modelProvider: gatewayMode === 'external' ? undefined : provider,
                });
              }}
            >
              <SelectTrigger id={connectionId} aria-label={$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.14')} className="w-full min-w-0">
                <SelectValue placeholder={$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.15')} />
              </SelectTrigger>
              <SelectContent>
                {modelProviders.map((provider) => (
                  <SelectItem key={provider} value={provider}>{provider}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {gatewayMode === 'external' && connection.includes(' / ') && (
              <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.16')}</p>
            )}
          </div>

          <div className="space-y-2 min-w-0">
            <div className="flex items-center gap-1">
              <Label htmlFor={modelId}>{$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.17')}</Label>
              <InfoTip label={$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.18')}>
                <span className="block">
                  {$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.19')}
                </span>
                <span className="mt-1 block">
                  {$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.20')}
                </span>
              </InfoTip>
            </div>
            <div className="min-w-0 w-full overflow-hidden">
              <Select
                name="worker-model"
                value={selected?.model ?? ''}
                disabled={isPending || !!modelIssue || connectionModels.length === 0}
                onValueChange={(next) => {
                  const selection = connectionModels.find((item) => item.model === next);
                  if (!selection) return;
                  onChange({
                    ...value,
                    model: selection.model,
                    // External gateways resolve the connection from the alias;
                    // their API rejects an explicit modelProvider override.
                    modelProvider: gatewayMode === 'external' ? undefined : selection.provider,
                  });
                }}
              >
                <SelectTrigger id={modelId} aria-label={$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.21')} className="w-full min-w-0">
                  <SelectValue placeholder={connection ? $t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.22') : $t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.23')}>
                    {value.model || undefined}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {connectionModels.map((selection) => (
                    <SelectItem key={selection.value} value={selection.model}>
                      {selection.model}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {modelIssue ? (
              <p role="alert" className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-600 break-words">
                {modelIssue}
              </p>
            ) : selections.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.24')}
                <a href="#console/resources/models" className="ml-1 underline" onClick={() => onOpenChange(false)}>{$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.25')}</a>
              </p>
            ) : value.model && !selected ? (
              <p role="alert" className="text-xs text-amber-600 dark:text-amber-400">{$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.26')}</p>
            ) : (
              <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.27')}</p>
            )}
          </div>

          <div className="space-y-2 min-w-0">
            <Label>{$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.28')}</Label>
            <Input
              className="w-full min-w-0"
              value={value.image || ''}
              onChange={(e) => onChange({ ...value, image: e.target.value })}
              placeholder={$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.29')}
            />
          </div>

          <div className="space-y-2 min-w-0">
            <Label>{$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.36')}</Label>
            <SoulField
              value={value.soul || ''}
              onChange={(soul) => onChange({ ...value, soul })}
              placeholder={$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.30')}
              rows={3}
            />
          </div>

          <div className="space-y-2 min-w-0">
            <Label>{$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.31')}</Label>
            <div className="min-w-0 w-full overflow-hidden">
              <SkillSelector
                value={value.skills || []}
                onChange={(skills) => onChange({ ...value, skills: skills.length ? skills : undefined })}
              />
            </div>
          </div>

          <div className="space-y-2 min-w-0">
            <Label>{$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.32')}</Label>
            <Input
              className="w-full min-w-0"
              value={value.agents || ''}
              onChange={(e) => onChange({ ...value, agents: e.target.value || undefined })}
              placeholder="agent1, agent2"
            />
          </div>

          <div className="space-y-2 min-w-0">
            <Label>{$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.37')}</Label>
            <div className="min-w-0 w-full overflow-hidden">
              <McpSelector
                value={value.mcpServers || []}
                defaultSelectedNames={defaultMcpNames}
                onChange={(mcpServers) =>
                  onChange({ ...value, mcpServers: mcpServers.length ? mcpServers : undefined })
                }
              />
            </div>
          </div>
        </div>

        <DialogFooter className="px-6 py-4 shrink-0 border-t flex-col items-stretch gap-3 sm:flex-col">
          <div className="flex items-center justify-end gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {$t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.33')}
            </Button>
            <Button
              onClick={onSubmit}
              disabled={!value.name || !!nameError || isPending || !!modelIssue || !selected}
            >
              {isPending ? $t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.34') : $t('components.dashboard.sections.workers.worker-create-dialog.WorkerCreateDialog.35')}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
