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
 * 仅编辑 model 的最小弹窗（PUT /workers/{name} 为合并语义，只下发 model）。
 * 完整表单编辑仍走列表页的 WorkerEditDialog；抽屉里的模型卡只负责这一件事。
 *
 * 1:1 插件语义：先 Provider 再 Model；provider 只在「用户真的改了」时下发，
 * 未改（含列表投影没带 provider、但解析结果等于现值）不写 modelProvider，
 * 避免外部 Higress 模式被 409 拒绝或把自动推断值写回控制器。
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
  /** 由模型别名解析出的 provider 提示（只读，未显式填写时展示）。 */
  providerHint?: string;
  modelOptions: ModelSelectionOption[];
  sessionIssue?: string | null;
  /** 覆盖标题；批量画笔传「批量设置模型 - Leader 批」。 */
  title?: string;
  saveLabel?: string;
  /**
   * 有值时进入批量模式：保存只回调选中值（由调用方刷本地草稿），
   * 不发 PUT /workers；单 Worker 的直写逻辑保持不变。
   */
  onSave?: (_selection: { provider: string; model: string }) => Promise<void>;
  onOpenChange: (_open: boolean) => void;
  /** 保存成功后回传本次写入的 model/provider（团队抽屉用它同步行内基线）。 */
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
              // 选模型时若该 alias 有网关绑定、且用户没手改 provider → 自动跟随。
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
                // 批量模式：只回调选择，由调用方刷本地 rows；不发 PUT。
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
              // 只在 provider 真的变化且非空时下发；未改/空 = 保持控制器现值。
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
                    // 诊断：只记录方法/路径/脱敏 body（不含 token）。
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
