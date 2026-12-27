'use client';

import { MemberAuthorization } from '../member-authorization';
import { SubscriptionHint } from '../subscription-hint';
import { memberSubscription, subscriptions, type NativeSelection } from '@/lib/native-subscriptions';
import { useRef, useState } from 'react';
import { AgentApprovalMode } from '../shared/agent-approval-mode';
import { WorkerEnvEditor } from './worker-env-editor';
import { WorkerGatewayProbe } from './worker-gateway-probe';
import { NativeSelect } from '@/components/ui/native-select';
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
  /** 控制器现值（未改不写回；只在表单里出现真变化的值）。 */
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
  const [target, setTarget] = useState('');
  const [preferences, setPreferences] = useState<NativeSelection>({});
  function selectRuntime(next: string) {
    setTarget(next);
    setPreferences({});
  }
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) { setProvider(initialProvider); selectRuntime(''); }
  }
  const modelCatalog = buildModelCandidateCatalog(modelOptions ?? []);
  const currentRuntime = value.runtime || '';
  const chosen = target || currentRuntime;
  const switching = chosen !== currentRuntime;
  const account = memberSubscription(chosen);
  const accounts = subscriptions.filter(a => a.worker);
  const switchingAccount = switching && !!(account || memberSubscription(currentRuntime));
  const model = value.model?.trim() ?? '';
  const modelChanged = model !== (originalModel?.trim() ?? '') || provider.trim() !== initialProvider;
  const modelInvalid = !account && modelChanged && (!provider.trim() || !model);
  const handleModelChange = (nextProvider: string, nextModel: string) => {
    const trimmed = nextProvider.trim();
    setProvider(nextProvider);
    const next: WorkerEditForm = { ...value, model: nextModel };
    // provider 真变化且非空才带；未改（或改回原值）= 不下发，沿用控制器现值。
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
      if (success && switchingAccount) onOpenChange(false);
      else if (success) onSubmit();
    }).finally(() => setSavingRuntime(false));
  };
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!savingRuntime) onOpenChange(next); }}>
      <DialogContent onOpenAutoFocus={event => event.preventDefault()} className="sm:max-w-lg max-w-[95vw] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>编辑 Worker - {workerName}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-4">
          {account ? <>
            <div className="space-y-2">
              <Label htmlFor="worker-account-connection">模型连接</Label>
              <NativeSelect id="worker-account-connection" className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                value={chosen} onChange={e => selectRuntime(e.target.value)}>
                {!memberSubscription(currentRuntime) && <option value={currentRuntime}>保留原模型连接</option>}
                {accounts.map(a => <option key={a.runtime} value={a.runtime}>{a.title} · 账号订阅</option>)}
              </NativeSelect>
            </div>
            {!switching && workerName && account.worker && <MemberAuthorization key={account.worker + workerName} provider={account.worker} name={workerName} />}
            <SubscriptionHint hideTitle key={chosen} runtime={chosen} kind="worker" name={switching ? undefined : workerName ?? undefined}
              value={switching ? preferences : value} onChange={patch => switching
                ? setPreferences(prev => ({ ...prev, ...patch })) : onChange({ ...value, ...patch })} />
          </> : <div className="space-y-2">
            <div className="flex items-center gap-1">
              <Label>请求模型别名</Label>
              <InfoTip label="模型访问与验证说明">
                Worker 通过 AI 网关访问模型。已配置别名仅表示存在模型映射，请运行「已保存配置的网关验证」确认授权与调用。
              </InfoTip>
            </div>
            <ModelPicker
              requireProvider
              providers={modelCatalog.providers}
              subscriptionKind="worker" onSubscription={selectRuntime}
              provider={provider}
              model={value.model ?? ''}
              modelsByProvider={modelCatalog.modelsByProvider}
              allModels={modelCatalog.models}
              modelPlaceholder="例如 team-chat"
              providerPlaceholder="选择或输入 Provider"
              onChange={handleModelChange}
            />
            {sessionIssue ? (
              <p className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-600 break-words">
                模型别名组暂不可用：{sessionIssue}。内置模型与自定义输入仍可使用。
              </p>
            ) : null}
          </div>}
          {!switchingAccount && <AgentApprovalMode value={value.approvalMode} disabled={isPending || savingRuntime} onChange={(approvalMode) => onChange({ ...value, approvalMode })} />}
          {open && workerName && <WorkerRuntimeHandoff ref={runtimeHandoff} key={workerName} name={workerName} runtime={currentRuntime} draft={target} onTargetChange={selectRuntime} selection={preferences} />}
          {isLegacyCopaw(currentRuntime) && <p className="text-xs text-muted-foreground">CoPaw 已停止新建，可选择 QwenPaw 作为目标运行时。</p>}
          {!switchingAccount && <>{!basicOnly ? (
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
          {!memberSubscription(value.runtime) && <div className="space-y-2">
            <Label>镜像</Label>
            <Input
              value={value.image || ''}
              onChange={(e) => onChange({ ...value, image: e.target.value })}
              placeholder="容器镜像地址（可选）"
            />
          </div>}
          {!basicOnly && <>
          <div className="space-y-2">
            <Label>技能</Label>
            <SkillSelector
              value={value.skills || []}
              onChange={(skills) => onChange({ ...value, skills })}
            />
          </div>
          <div className="space-y-2">
            <Label>关联 Agents（逗号分隔）</Label>
            <Input
              value={value.agents || ''}
              onChange={(e) => onChange({ ...value, agents: e.target.value || undefined })}
              placeholder="agent1, agent2"
            />
          </div>
          <div className="space-y-2">
            <Label>MCP Servers</Label>
            <McpSelector
              value={value.mcpServers || []}
              onChange={(mcpServers) => onChange({ ...value, mcpServers })}
            />
          </div>
          <div className="space-y-2">
            <Label>环境变量</Label>
            {envEditable ? <WorkerEnvEditor key={workerName} value={value.env || {}} onChange={(env) => onChange({ ...value, env })} onValidityChange={setEnvValid} /> : <p className="text-xs text-muted-foreground">需要管理员权限及支持环境变量编辑的 Controller。</p>}
          </div>
          {workerName && !memberSubscription(currentRuntime) && <WorkerGatewayProbe key={workerName} workerName={workerName} />}
          </>}
          </>}
          {switchingAccount && <p className="text-xs text-muted-foreground">
            本次仅保存运行时切换及目标订阅配置，其他设置请在切换完成后修改。
          </p>}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={savingRuntime} onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={isPending || savingRuntime || !envValid || modelInvalid}
          >
            {isPending || savingRuntime ? '保存中...' : '保存'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
