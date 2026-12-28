'use client';

import { SubscriptionConnection } from '../shared/subscription-connection';
import { harnessRuntime, memberSubscription, type NativeSelection } from '@/lib/native-subscriptions';

// Manager 模型配置弹窗：Provider → Model（与工作台插件 / Worker 模型卡同一
// ModelPicker，provider-first）。
//
// spawn / sub 子代理模型：Controller 的 UpdateManagerRequest 目前没有
// subagentModel 字段（只有 Worker 侧有），下发会被静默忽略——这里不下发，
// 用一行说明把限制讲清楚，而不是留一个「看起来能存」的输入框。

import { SubscriptionHint } from '../subscription-hint';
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

export function ManagerModelDialog({
  open,
  managerName, nativeModel, nativeEffort,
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
  nativeModel?: string; nativeEffort?: string;
  runtime?: string;
  image?: string;
  model: string;
  modelProvider?: string;
  approvalMode?: 'ask' | 'allow';
  modelOptions: ModelSelectionOption[];
  sessionIssue?: string | null;
  saving: boolean;
  onCancel: () => void;
  onSubmit: (_model: string, _provider: string, _runtime: string, _image: string, _approvalMode?: 'ask' | 'allow', _selection?: NativeSelection) => void;
}) {
  const [selection, setSelection] = useState<NativeSelection>({ nativeModel, nativeEffort });
  const [draftApprovalMode, setDraftApprovalMode] = useState(approvalMode);
  const [draftRuntime, setDraftRuntime] = useState(runtime);
  const [draftImage, setDraftImage] = useState(image);
  const [draft, setDraft] = useState(model);
  const [providerOverride, setProviderOverride] = useState<string | null>(null);
  const [initMarker, setInitMarker] = useState(`${managerName}\u0000${model}\u0000${modelProvider ?? ''}`);
  const [wasOpen, setWasOpen] = useState(open);
  const marker = `${managerName}\u0000${model}\u0000${modelProvider ?? ''}`;
  if (initMarker !== marker) {
    setInitMarker(marker);
    setDraft(model);
    setProviderOverride(null);
  }
  // 每次打开都从当前 spec 重新起稿（取消后重开不留上次未保存的改动）。
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setSelection({ nativeModel, nativeEffort });
      setDraftApprovalMode(approvalMode);
      setDraftRuntime(runtime);
      setDraftImage(image);
      setDraft(model);
      setProviderOverride(null);
    }
  }

  // Connection presets are not gateway bindings. Infer from the saved model, not the live draft.
  const providerCatalog = buildModelCandidateCatalog(modelOptions.filter(option => option.binding?.available));
  const connections = buildModelCandidateCatalog(modelOptions);
  const savedProvider = modelProvider?.trim() || connections.providerByModel[model.trim()] || '';
  const currentProvider = providerOverride ?? savedProvider;
  const modelChanged = draft.trim() !== model.trim() || currentProvider !== savedProvider;
  function changeConnection(next: string) {
    if (next === draftRuntime) return;
    setDraftRuntime(next);
    setDraftImage(next === runtime ? image : '');
    setSelection(next === runtime ? { nativeModel, nativeEffort } : {});
  }
  const subscription = memberSubscription(draftRuntime);
  const modelInvalid = !subscription && (modelChanged || !!memberSubscription(runtime)) && (!draft.trim() || !currentProvider);
  const selectionChanged = subscription && (selection.nativeModel !== nativeModel || selection.nativeEffort !== nativeEffort);
  const changed = selectionChanged || modelChanged || draftRuntime !== runtime || draftImage !== image || draftApprovalMode !== approvalMode;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent onOpenAutoFocus={event => event.preventDefault()} className="max-w-[95vw] sm:max-w-md">
        <DialogHeader>
          <DialogTitle>编辑基础配置 - {managerName}</DialogTitle>
          <DialogDescription>
            {subscription ? '选择订阅模型、思考强度和工具审批。' : '选择模型连接、模型和运行时。'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          {subscription && <SubscriptionConnection kind="manager" runtime={draftRuntime} original={runtime} onChange={changeConnection} />}
          {subscription ? <SubscriptionHint hideTitle runtime={draftRuntime} kind="manager" name={runtime === draftRuntime ? managerName : undefined} value={selection} onChange={patch => setSelection({ ...selection, ...patch })} /> : <ModelPicker
            requireProvider
            subscriptionKind="manager" onSubscription={changeConnection}
            providers={connections.providers}
            provider={currentProvider}
            model={draft}
            modelsByProvider={providerCatalog.modelsByProvider}
            allModels={currentProvider ? [] : providerCatalog.models}
            modelPlaceholder="例如 team-chat"
            onChange={(nextProvider, nextModel) => {
              setDraft(nextModel);
              if (nextProvider.trim() !== currentProvider) {
                setProviderOverride(nextProvider.trim());
              } else if (!currentProvider && providerOverride === null && providerCatalog.providerByModel[nextModel]) {
                setProviderOverride(providerCatalog.providerByModel[nextModel]);
              }
            }}
          />}
          <AgentApprovalMode value={draftApprovalMode} disabled={saving} onChange={setDraftApprovalMode} />
          <div className="space-y-2">
            <Label>运行时</Label>
            <Select value={harnessRuntime(draftRuntime)} onValueChange={next => {
              if (next !== harnessRuntime(draftRuntime)) changeConnection(next);
            }}>
              <SelectTrigger aria-label="运行时"><SelectValue placeholder="选择运行时" /></SelectTrigger>
              <SelectContent>{CREATABLE_MANAGER_RUNTIMES.map(item => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {!subscription && <>
          <div className="space-y-2"><Label htmlFor="manager-image">镜像</Label><Input id="manager-image" value={draftImage} onChange={event => setDraftImage(event.target.value)} placeholder="容器镜像地址（可选）" /></div>
          <p className="text-xs text-muted-foreground">
            模型名称默认与模型 ID 相同，也可以使用连接中配置的调用别名。请选择当前助手使用的连接。
          </p>

          <p className="rounded-md border border-dashed p-2 text-xs text-muted-foreground">
            子代理模型目前沿用运行时配置，此处仅修改主模型。
          </p>
          </>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            取消
          </Button>
          <Button
            disabled={!changed || saving || modelInvalid || !draftRuntime}
            onClick={() => {
              if (selectionChanged) {
                onSubmit('', '', draftRuntime, '', draftApprovalMode, selection);
                return;
              }
              onSubmit(subscription ? '' : draft.trim(), !subscription && modelChanged ? currentProvider : '', draftRuntime, subscription ? '' : draftImage, draftApprovalMode);
            }}
          >
            {saving ? (
              <>
                <Loader2 className="mr-1 size-3.5 animate-spin" aria-hidden="true" />
                保存中…
              </>
            ) : (
              '保存'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
