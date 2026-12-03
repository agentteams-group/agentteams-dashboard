'use client';

import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { ModelPicker } from '@/components/dashboard/sections/shared/model-picker';
import { InfoTip } from '@/components/dashboard/info-tip';
import { useUpdateWorker } from '@/hooks/use-agentteams-mutations';
import { formatErrorMessage } from '@/lib/api-error';
import {
  buildModelCandidateCatalog,
  type ModelSelectionOption,
} from '@/lib/model-catalog';
import { $t } from '@/lib/i18n';

/**
 * Minimal dialog that edits only model (PUT /workers/{name} has merge semantics; sends model only).
 * Full form editing still goes through WorkerEditDialog on the list page; the drawer's model card handles only this.
 *
 * 1:1 plugin semantics: Provider first, then Model; provider is sent only when "the user actually changed it";
 * unchanged (including list projections without provider but resolving to the current value) does not write modelProvider,
 * avoiding 409 rejection in external Higress mode or writing an auto-inferred value back to the controller.
 */
export function WorkerModelDialog({
  open,
  workerName,
  model,
  modelProvider,
  providerHint,
  modelOptions,
  sessionIssue,
  title,
  saveLabel = $t('components.dashboard.sections.workers.worker-model-dialog.WorkerModelDialog.1'),
  onSave,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  workerName: string;
  model: string;
  modelProvider?: string;
  /** Provider hint resolved from the model alias (read-only, shown when not explicitly filled). */
  providerHint?: string;
  modelOptions: ModelSelectionOption[];
  sessionIssue?: string | null;
  /** Title override; the bulk brush passes "批量设置模型 - Leader 批". */
  title?: string;
  saveLabel?: string;
  /**
   * With a value, enters batch mode: save only calls back with the selected value (the caller updates local drafts),
   * no PUT /workers is sent; the single-Worker direct-write logic is unchanged.
   */
  onSave?: (_selection: { provider: string; model: string }) => Promise<void>;
  onOpenChange: (_open: boolean) => void;
  /** After a successful save, passes back the model/provider written (the team drawer uses it to sync the row baseline). */
  onSaved?: (_result: { model: string; provider: string }) => void;
}) {
  const initialProvider = (modelProvider ?? '').trim();
  const [draft, setDraft] = useState(model);
  const [provider, setProvider] = useState(initialProvider);
  const [providerTouched, setProviderTouched] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [lastRequestBody, setLastRequestBody] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [initMarker, setInitMarker] = useState(
    `${workerName}\u0000${model}\u0000${initialProvider}`,
  );
  const marker = `${workerName}\u0000${model}\u0000${initialProvider}`;
  if (initMarker !== marker) {
    setInitMarker(marker);
    setDraft(model);
    setProvider(initialProvider);
    setProviderTouched(false);
    setSaveError(null);
    setLastRequestBody(null);
    setSaving(false);
  }
  const updateWorker = useUpdateWorker();
  const catalog = buildModelCandidateCatalog(modelOptions);
  const changed =
    draft.trim() !== model.trim() || provider.trim() !== initialProvider;
  const pending = onSave ? saving : updateWorker.isPending;
  const primaryLabel = pending ? $t('components.dashboard.sections.workers.worker-model-dialog.WorkerModelDialog.2') : saveLabel;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-full min-w-0 max-w-[95vw] items-start overflow-x-hidden overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title ?? $t('components.dashboard.sections.workers.worker-model-dialog.WorkerModelDialog.3', workerName)}</DialogTitle>
        </DialogHeader>
        <div className="min-w-0 space-y-2 py-2">
          <div className="flex items-center gap-1">
            <Label>{$t('components.dashboard.sections.workers.worker-model-dialog.WorkerModelDialog.4')}</Label>
            <InfoTip label={$t('components.dashboard.sections.workers.worker-model-dialog.WorkerModelDialog.5')}>
              {$t('components.dashboard.sections.workers.worker-model-dialog.WorkerModelDialog.6')}
            </InfoTip>
          </div>
          <ModelPicker
            providers={catalog.providers}
            provider={provider}
            model={draft}
            modelsByProvider={catalog.modelsByProvider}
            allModels={catalog.models}
            providerPlaceholder={
              providerHint ? $t('components.dashboard.sections.workers.worker-model-dialog.WorkerModelDialog.7', providerHint) : $t('components.dashboard.sections.workers.worker-model-dialog.WorkerModelDialog.8')
            }
            modelPlaceholder={$t('components.dashboard.sections.workers.worker-model-dialog.WorkerModelDialog.9')}
            onChange={(nextProvider, nextModel) => {
              const providerChanged = nextProvider.trim() !== provider.trim();
              setDraft(nextModel);
              setSaveError(null);
              if (providerChanged) {
                setProvider(nextProvider);
                setProviderTouched(true);
                return;
              }
              // When picking a model, if the alias has a gateway binding and the user hasn't manually changed provider → follow automatically.
              if (!providerTouched) {
                const mappedProvider = catalog.providerByModel[nextModel];
                setProvider(mappedProvider ?? (nextModel ? provider : ''));
              }
            }}
          />
          {providerHint && !provider.trim() ? (
            <p className="text-xs text-muted-foreground break-words">
              {$t('components.dashboard.sections.workers.worker-model-dialog.WorkerModelDialog.10', providerHint)}
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground break-words">
            {onSave
              ? $t('components.dashboard.sections.workers.worker-model-dialog.WorkerModelDialog.11')
              : $t('components.dashboard.sections.workers.worker-model-dialog.WorkerModelDialog.12')}
          </p>
          {sessionIssue ? (
            <p className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-600 break-words">
              {$t('components.dashboard.sections.workers.worker-model-dialog.WorkerModelDialog.13', sessionIssue)}
            </p>
          ) : null}
          {saveError ? (
            <div
              role="alert"
              className="space-y-1 rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive"
            >
              <p className="break-words">{saveError}</p>
              {lastRequestBody ? (
                <p className="break-words font-mono text-xs text-muted-foreground">
                  {$t('components.dashboard.sections.workers.worker-model-dialog.WorkerModelDialog.14', encodeURIComponent(workerName), lastRequestBody)}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {$t('components.dashboard.sections.workers.worker-model-dialog.WorkerModelDialog.15')}
          </Button>
          <Button
            disabled={!changed || pending}
            onClick={() => {
              const trimmedModel = draft.trim();
              const trimmedProvider = provider.trim();
              if (onSave) {
                // Batch mode: only call back with the choice, the caller refreshes local rows; no PUT.
                setSaveError(null);
                setSaving(true);
                void onSave({ provider: trimmedProvider, model: trimmedModel })
                  .then(() => {
                    onOpenChange(false);
                    onSaved?.({ model: trimmedModel, provider: trimmedProvider });
                  })
                  .catch((err) => setSaveError(formatErrorMessage(err)))
                  .finally(() => setSaving(false));
                return;
              }
              const data: { model: string; modelProvider?: string } = {
                model: trimmedModel,
              };
              // Send only when provider actually changed and is non-empty; unchanged/empty = keep the controller's current value.
              if (trimmedProvider && trimmedProvider !== initialProvider) {
                data.modelProvider = trimmedProvider;
              }
              const requestBody = JSON.stringify(data);
              setLastRequestBody(requestBody);
              setSaveError(null);
              updateWorker.mutate(
                { name: workerName, data },
                {
                  onSuccess: () => {
                    onOpenChange(false);
                    onSaved?.({ model: trimmedModel, provider: trimmedProvider });
                  },
                  onError: (err) => {
                    setSaveError(formatErrorMessage(err));
                    // Diagnostics: log only method/path/redacted body (no token).
                    console.error($t('components.dashboard.sections.workers.worker-model-dialog.WorkerModelDialog.16'), {
                      request: {
                        method: 'PUT',
                        path: `/api/agentteams/workers/${encodeURIComponent(workerName)}`,
                        body: data,
                      },
                      error: err,
                    });
                  },
                },
              );
            }}
          >
            {primaryLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
