'use client';

// Manager model config dialog: Provider → Model (same as the workbench plugin / Worker model card,
// ModelPicker, provider-first).
//
// spawn / sub subagent model: the Controller's UpdateManagerRequest currently has no
// subagentModel field (only the Worker side has it), so sending it would be silently ignored — it is not sent here,
// and a line of explanation states the limitation, instead of leaving an input that "looks saveable".

import { useState } from 'react';
import { AgentApprovalMode } from '../shared/agent-approval-mode';
import { CREATABLE_MANAGER_RUNTIMES } from '@/lib/runtime-options';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Loader2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ModelPicker } from '@/components/dashboard/sections/shared/model-picker';
import {
  buildModelCandidateCatalog,
  type ModelSelectionOption,
} from '@/lib/model-catalog';
import { $t } from '@/lib/i18n';

function resolveProviderHint(
  model: string,
  modelOptions: ModelSelectionOption[],
): string {
  const option = modelOptions.find((entry) => entry.alias === model.trim());
  return option?.binding?.providerName ?? '';
}

export function ManagerModelDialog({
  open,
  managerName,
  runtime = "",
  image = "",
  model,
  modelProvider,
  approvalMode,
  modelOptions,
  saving,
  onCancel,
  onSubmit,
}: {
  open: boolean;
  managerName: string;
  runtime?: string;
  image?: string;
  model: string;
  modelProvider?: string;
  approvalMode?: 'ask' | 'allow';
  modelOptions: ModelSelectionOption[];
  sessionIssue?: string | null;
  saving: boolean;
  onCancel: () => void;
  onSubmit: (_model: string, _provider: string, _runtime: string, _image: string, _approvalMode?: 'ask' | 'allow') => void;
}) {
  const [draftApprovalMode, setDraftApprovalMode] = useState(approvalMode);
  const [draftRuntime, setDraftRuntime] = useState(runtime);
  const [draftImage, setDraftImage] = useState(image);
  const [draft, setDraft] = useState(model);
  const [provider, setProvider] = useState(modelProvider ?? '');
  const [providerTouched, setProviderTouched] = useState(false);
  const [initMarker, setInitMarker] = useState(`${managerName}\u0000${model}\u0000${modelProvider ?? ''}`);
  const [wasOpen, setWasOpen] = useState(open);
  const marker = `${managerName}\u0000${model}\u0000${modelProvider ?? ''}`;
  if (initMarker !== marker) {
    setInitMarker(marker);
    setDraft(model);
    setProvider(modelProvider ?? '');
    setProviderTouched(false);
  }
  // Each open starts a fresh draft from the current spec (reopening after cancel keeps no unsaved changes).
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setDraftApprovalMode(approvalMode);
      setDraftRuntime(runtime);
      setDraftImage(image);
      setDraft(model);
      setProvider(modelProvider ?? '');
      setProviderTouched(false);
    }
  }

  const providerHint = resolveProviderHint(draft, modelOptions);
  const providerCatalog = buildModelCandidateCatalog(modelOptions);
  const modelChanged = draft.trim() !== model.trim() || provider.trim() !== (modelProvider ?? '').trim();
  const modelInvalid = modelChanged && (!draft.trim() || !provider.trim());
  const changed = modelChanged || draftRuntime !== runtime || draftImage !== image || draftApprovalMode !== approvalMode;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent onOpenAutoFocus={event => event.preventDefault()} className="max-w-[95vw] sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.managers.manager-model-dialog.ManagerModelDialog.1', managerName)}</DialogTitle>
          <DialogDescription>
            {$t('components.dashboard.sections.managers.manager-model-dialog.ManagerModelDialog.2')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <ModelPicker
            requireProvider
            providers={providerCatalog.providers}
            provider={provider}
            model={draft}
            modelsByProvider={providerCatalog.modelsByProvider}
            allModels={providerCatalog.models}
            modelPlaceholder={$t('components.dashboard.sections.managers.manager-model-dialog.ManagerModelDialog.3')}
            providerPlaceholder={
              providerHint ? $t('components.dashboard.sections.managers.manager-model-dialog.ManagerModelDialog.4', providerHint) : $t('components.dashboard.sections.managers.manager-model-dialog.ManagerModelDialog.5')
            }
            onChange={(nextProvider, nextModel) => {
              const providerChanged = nextProvider.trim() !== provider.trim();
              setDraft(nextModel);
              if (providerChanged) {
                setProvider(nextProvider);
                setProviderTouched(true);
                return;
              }
              setProvider(nextProvider);
              // When selecting a model, if the alias has a gateway binding and the user has not manually changed provider → follow automatically;
              // auto-filled values are not marked touched, so they are not sent unless picked by hand (the Controller's current value is kept).
              if (!providerTouched) {
                const mappedProvider = providerCatalog.providerByModel[nextModel];
                setProvider(mappedProvider ?? nextProvider);
              }
            }}
          />
          <AgentApprovalMode value={draftApprovalMode} disabled={saving} onChange={setDraftApprovalMode} />
          <div className="space-y-2">
            <Label>{$t('components.dashboard.sections.managers.manager-model-dialog.ManagerModelDialog.6')}</Label>
            <Select value={draftRuntime} onValueChange={(next) => { setDraftRuntime(next); setDraftImage(""); }}>
              <SelectTrigger aria-label={$t('components.dashboard.sections.managers.manager-model-dialog.ManagerModelDialog.7')}><SelectValue placeholder={$t('components.dashboard.sections.managers.manager-model-dialog.ManagerModelDialog.8')} /></SelectTrigger>
              <SelectContent>{CREATABLE_MANAGER_RUNTIMES.map(item => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-2"><Label htmlFor="manager-image">{$t('components.dashboard.sections.managers.manager-model-dialog.ManagerModelDialog.9')}</Label><Input id="manager-image" value={draftImage} onChange={event => setDraftImage(event.target.value)} placeholder={$t('components.dashboard.sections.managers.manager-model-dialog.ManagerModelDialog.10')} /></div>
          <p className="text-xs text-muted-foreground">
            {$t('components.dashboard.sections.managers.manager-model-dialog.ManagerModelDialog.11')}
          </p>

          <p className="rounded-md border border-dashed p-2 text-xs text-muted-foreground">
            {$t('components.dashboard.sections.managers.manager-model-dialog.ManagerModelDialog.12')}
          </p>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            {$t('components.dashboard.sections.managers.manager-model-dialog.ManagerModelDialog.13')}
          </Button>
          <Button
            disabled={!changed || saving || modelInvalid || !draftRuntime}
            onClick={() => {
              onSubmit(draft.trim(), modelChanged ? provider.trim() : '', draftRuntime, draftImage, draftApprovalMode);
            }}
          >
            {saving ? (
              <>
                <Loader2 className="mr-1 size-3.5 animate-spin" aria-hidden="true" />
                {$t('components.dashboard.sections.managers.manager-model-dialog.ManagerModelDialog.14')}
              </>
            ) : (
              $t('components.dashboard.sections.managers.manager-model-dialog.ManagerModelDialog.15')
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
