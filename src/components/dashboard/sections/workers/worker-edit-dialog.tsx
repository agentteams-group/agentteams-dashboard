'use client';

import { useRef, useState } from 'react';
import { AgentApprovalMode } from '../shared/agent-approval-mode';
import { WorkerEnvEditor } from './worker-env-editor';
import { WorkerGatewayProbe } from './worker-gateway-probe';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { WorkerHeartbeatControl } from './worker-heartbeat-control';
import { WorkerRuntimeHandoff, type WorkerRuntimeHandoffHandle } from './worker-runtime-handoff';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import type { UpdateWorkerRequest } from '@/lib/agentteams-api';
import {
  buildModelCandidateCatalog,
  type ModelSelectionOption,
} from '@/lib/model-catalog';
import { ModelPicker } from '@/components/dashboard/sections/shared/model-picker';
import { InfoTip } from '@/components/dashboard/info-tip';
import { SkillSelector } from '@/components/dashboard/sections/skills/skill-selector';
import { McpSelector } from '@/components/dashboard/sections/mcps/mcp-selector';
import { isLegacyCopaw } from '@/lib/runtime-options';
import { getRuntimeMeta } from '@/lib/runtime-meta';
import { $t } from '@/lib/i18n';

export interface WorkerEditForm extends UpdateWorkerRequest {
  name?: string;
}

export function WorkerEditDialog({
  open,
  workerName,
  value,
  onChange,
  isPending,
  onOpenChange,
  onSubmit,
  modelOptions,
  modelProvider,
  originalModel,
  sessionIssue,
  envEditable = false,
  autonomousChecksAvailable,
  basicOnly = false,

}: {
  open: boolean;
  workerName: string | null;
  value: WorkerEditForm;
  onChange: (_next: WorkerEditForm) => void;
  isPending: boolean;
  onOpenChange: (_open: boolean) => void;
  onSubmit: () => void;
  modelOptions: ModelSelectionOption[];
  /** Current controller values (unchanged ones are not written back; only values that really changed in the form appear). */
  modelProvider?: string;
  originalModel?: string;
  sessionIssue?: string | null;
  envEditable?: boolean;
  autonomousChecksAvailable?: boolean;
  basicOnly?: boolean;

}) {
  const [envValid, setEnvValid] = useState(true);
  const runtimeHandoff = useRef<WorkerRuntimeHandoffHandle>(null);
  const [savingRuntime, setSavingRuntime] = useState(false);
  const initialProvider = (modelProvider ?? '').trim();
  const [provider, setProvider] = useState(initialProvider);
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) setProvider(initialProvider);
  }
  const modelCatalog = buildModelCandidateCatalog(modelOptions ?? []);
  const currentRuntime = value.runtime || '';
  const model = value.model?.trim() ?? '';
  const modelChanged = model !== originalModel?.trim() || provider.trim() !== initialProvider;
  const modelInvalid = modelChanged && (!provider.trim() || !model);
  const handleModelChange = (nextProvider: string, nextModel: string) => {
    const trimmed = nextProvider.trim();
    setProvider(nextProvider);
    const next: WorkerEditForm = { ...value, model: nextModel };
    // provider is sent only when really changed and non-empty; unchanged (or changed back) = not sent, keeping the controller's current value.
    if (trimmed && trimmed !== initialProvider) next.modelProvider = trimmed;
    else delete next.modelProvider;
    onChange(next);
  };
  const handleSubmit = () => {
    if (isPending || savingRuntime) return;
    const pending = runtimeHandoff.current?.submit();
    if (!pending) {
      onSubmit();
      return;
    }
    setSavingRuntime(true);
    void pending.then((success) => {
      if (success) onSubmit();
    }).finally(() => setSavingRuntime(false));
  };
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!savingRuntime) onOpenChange(next); }}>
      <DialogContent onOpenAutoFocus={event => event.preventDefault()} className="sm:max-w-lg max-w-[95vw] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.workers.worker-edit-dialog.WorkerEditDialog.1')}{workerName}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <div className="flex items-center gap-1">
              <Label>{$t('components.dashboard.sections.workers.worker-edit-dialog.WorkerEditDialog.2')}</Label>
              <InfoTip label={$t('components.dashboard.sections.workers.worker-edit-dialog.WorkerEditDialog.3')}>
                {$t('components.dashboard.sections.workers.worker-edit-dialog.WorkerEditDialog.4')}
              </InfoTip>
            </div>
            <ModelPicker
              requireProvider
              providers={modelCatalog.providers}
              provider={provider}
              model={value.model ?? ''}
              modelsByProvider={modelCatalog.modelsByProvider}
              allModels={modelCatalog.models}
              modelPlaceholder={$t('components.dashboard.sections.workers.worker-edit-dialog.WorkerEditDialog.5')}
              providerPlaceholder={$t('components.dashboard.sections.workers.worker-edit-dialog.WorkerEditDialog.6')}
              onChange={handleModelChange}
            />
            {sessionIssue ? (
              <p className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-600 break-words">
                {$t('components.dashboard.sections.workers.worker-edit-dialog.WorkerEditDialog.7', sessionIssue)}
              </p>
            ) : null}
          </div>
          <AgentApprovalMode value={value.approvalMode} disabled={isPending || savingRuntime} onChange={(approvalMode) => onChange({ ...value, approvalMode })} />
          {open && workerName && <WorkerRuntimeHandoff ref={runtimeHandoff} key={workerName} name={workerName} runtime={currentRuntime} />}
          {isLegacyCopaw(currentRuntime) && <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.workers.worker-edit-dialog.WorkerEditDialog.8')}</p>}
          {!basicOnly ? (
            <WorkerHeartbeatControl
              enabled={value.autonomousChecksEnabled ?? value.llmHeartbeatEnabled}
              supported={getRuntimeMeta(currentRuntime)?.supportsAutonomousHeartbeat === true}
              available={autonomousChecksAvailable ?? (currentRuntime === 'openclaw' ? undefined : false)}
              disabled={isPending || !envEditable}
              onCheckedChange={(checked) => onChange(value.autonomousChecksEnabled === undefined
                ? { ...value, llmHeartbeatEnabled: checked }
                : { ...value, autonomousChecksEnabled: checked })}
            />
          ) : null}
          <div className="space-y-2">
            <Label>{$t('components.dashboard.sections.workers.worker-edit-dialog.WorkerEditDialog.9')}</Label>
            <Input
              value={value.image || ''}
              onChange={(e) => onChange({ ...value, image: e.target.value })}
              placeholder={$t('components.dashboard.sections.workers.worker-edit-dialog.WorkerEditDialog.10')}
            />
          </div>
          {!basicOnly && <>
          <div className="space-y-2">
            <Label>{$t('components.dashboard.sections.workers.worker-edit-dialog.WorkerEditDialog.11')}</Label>
            <SkillSelector
              value={value.skills || []}
              onChange={(skills) => onChange({ ...value, skills })}
            />
          </div>
          <div className="space-y-2">
            <Label>{$t('components.dashboard.sections.workers.worker-edit-dialog.WorkerEditDialog.12')}</Label>
            <Input
              value={value.agents || ''}
              onChange={(e) => onChange({ ...value, agents: e.target.value || undefined })}
              placeholder="agent1, agent2"
            />
          </div>
          <div className="space-y-2">
            <Label>{$t('components.dashboard.sections.workers.worker-edit-dialog.WorkerEditDialog.18')}</Label>
            <McpSelector
              value={value.mcpServers || []}
              onChange={(mcpServers) => onChange({ ...value, mcpServers })}
            />
          </div>
          <div className="space-y-2">
            <Label>{$t('components.dashboard.sections.workers.worker-edit-dialog.WorkerEditDialog.13')}</Label>
            {envEditable ? <WorkerEnvEditor key={workerName} value={value.env || {}} onChange={(env) => onChange({ ...value, env })} onValidityChange={setEnvValid} /> : <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.workers.worker-edit-dialog.WorkerEditDialog.14')}</p>}
          </div>
          {workerName && <WorkerGatewayProbe key={workerName} workerName={workerName} />}
          </>}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={savingRuntime} onClick={() => onOpenChange(false)}>
            {$t('components.dashboard.sections.workers.worker-edit-dialog.WorkerEditDialog.15')}
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={isPending || savingRuntime || !envValid || modelInvalid}
          >
            {isPending || savingRuntime ? $t('components.dashboard.sections.workers.worker-edit-dialog.WorkerEditDialog.16') : $t('components.dashboard.sections.workers.worker-edit-dialog.WorkerEditDialog.17')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
