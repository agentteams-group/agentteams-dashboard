'use client';

import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Loader2, Rocket } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { developmentSquadNameError, developmentSquadRepositorySlug } from '@/lib/development-squad-repository';
import { loadSquadManifest, type SquadManifest } from '@/lib/development-squad-template';
import { deployDevelopmentSquad, type SquadDeploymentResult } from '@/lib/development-squad';

type DialogProps = {
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  onRequested: (_result: SquadDeploymentResult) => void;
};

export function DevelopmentSquadDialog(props: DialogProps) {
  return props.open ? <SquadForm {...props} /> : null;
}

function SquadForm({ open, onOpenChange, onRequested }: DialogProps) {
  const busy = useRef(false);
  const previous = useRef<{ inputs: string; id: string } | null>(null);
  const [name, setName] = useState('');
  const [repository, setRepository] = useState('');
  const [model, setModel] = useState('');
  const [manifest, setManifest] = useState<SquadManifest>();
  const [loadError, setLoadError] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    loadSquadManifest(controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setManifest(data);
      setName(data.team.name);
    }).catch(() => {
      if (!controller.signal.aborted) setLoadError(true);
    });
    return () => controller.abort();
  }, [attempt]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameError = developmentSquadNameError(name.trim());
  const repositorySlug = developmentSquadRepositorySlug(repository);
  const repositoryInvalid = !!repository.trim() && !repositorySlug;
  const createTokenUrl = `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({
    name: `AgentTeams ${name.trim()}`, target_name: repositorySlug?.split('/')[0] ?? '',
    issues: 'read', contents: 'write', pull_requests: 'write',
  })}`;

  const deploy = async () => {
    if (busy.current || !manifest || nameError || !repositorySlug) return;
    busy.current = true; setPending(true); setError(null);
    try {
      const team = name.trim();
      const inputs = JSON.stringify([team, repositorySlug, model.trim()]);
      if (previous.current?.inputs !== inputs) previous.current = { inputs, id: crypto.randomUUID() };
      const receipt = await deployDevelopmentSquad({ name: team, repository: repositorySlug,
        model: model.trim() || undefined, manifest, requestId: previous.current.id });
      onRequested(receipt);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '部署请求未确认');
    } finally {
      busy.current = false; setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={next => { if (!busy.current) onOpenChange(next); }}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Rocket className="size-4" aria-hidden="true" />部署开发小队
          </DialogTitle>
          <DialogDescription>
            {manifest && `清单 v${manifest.version} · `}Manager 将创建四个 Codex Agent、分发技能并组建团队。
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {loadError ? <div role="alert" className="flex items-center gap-2 text-sm text-destructive">
            清单不可用或格式不兼容，未发送请求。
            <Button variant="outline" size="sm" onClick={() => { setLoadError(false); retry(attempt + 1); }}>重新加载</Button>
          </div> : !manifest && <p role="status" className="text-sm text-muted-foreground">正在读取官网清单…</p>}
          <div className="grid gap-3 sm:grid-cols-[1fr_2fr]">
            <div className="space-y-2">
              <Label htmlFor="development-squad-name">小队标识</Label>
              <Input id="development-squad-name" value={name} maxLength={10} disabled={pending || !manifest}
                onChange={event => setName(event.target.value)} aria-invalid={!!manifest && !!nameError} aria-describedby="development-squad-name-hint" />
              <p id="development-squad-name-hint" className="text-xs text-muted-foreground">{(manifest && nameError) || '用作 Agent 名称前缀。'}</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="development-squad-repository">负责仓库</Label>
              <Input id="development-squad-repository" value={repository} placeholder="https://github.com/owner/repository" disabled={pending}
                aria-invalid={repositoryInvalid} aria-describedby="development-squad-repository-hint" onChange={event => setRepository(event.target.value)} />
              <p id="development-squad-repository-hint" className={`text-xs ${repositoryInvalid ? 'text-destructive' : 'text-muted-foreground'}`}>
                {repositoryInvalid ? '填写 owner/repository，或粘贴 GitHub 仓库链接。' : '支持仓库链接或 owner/repository。'}
              </p>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="development-squad-model">统一模型（选填）</Label>
            <Input id="development-squad-model" value={model} placeholder="留空使用当前集群默认模型" disabled={pending} onChange={event => setModel(event.target.value)} />
            <p className="text-xs text-muted-foreground">四个角色统一使用 Codex，工具审批默认自动通过。</p>
          </div>
          <ul className="grid gap-2 sm:grid-cols-2">
            {manifest?.agents.map(role => (
              <li key={role.id} className="rounded-lg border px-3 py-2">
                <div className="flex flex-wrap items-baseline justify-between gap-x-1">
                  <p className="text-sm font-medium">{role.title}</p>
                  <span className="text-xs text-muted-foreground">{name.trim()}-{role.id}</span>
                </div>
                <p className="text-xs text-muted-foreground" title={role.description}>Skill · {role.skillName}</p>
              </li>
            ))}
          </ul>
          <div className="space-y-1 rounded-lg bg-muted/50 px-3 py-2 text-xs leading-5 text-muted-foreground">
            <p className="font-medium text-foreground">GitHub 授权</p>
            <p>优先复用已有授权。缺少授权时，请在 Manager 私聊的安全输入卡片中填写令牌。</p>
            {repositorySlug && <details>
              <summary className="cursor-pointer text-foreground">如何创建令牌？</summary>
              <p>在 GitHub 选择 Only select repositories，仅勾选 {repositorySlug}。读取 Issue 需要 Issues 读权限，提交代码和 PR 还需要 Contents 和 Pull requests 写权限。</p>
              <a href={createTokenUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline">
                前往 GitHub 创建 Token <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
            </details>}
          </div>
          <p className="text-xs text-muted-foreground">按当前助手提醒周期检查新 Issue，等你确认后再创建任务。</p>
          {pending && <p role="status" className="text-sm text-muted-foreground">正在发送部署请求…</p>}
          {error && <div role="alert" className="text-sm text-destructive">
            <p>{error}</p><p className="text-xs">发送结果不明确时，请先查看 Manager 会话，再决定是否重试。</p>
          </div>}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>取消</Button>
          <Button disabled={pending || !manifest || !!nameError || !repositorySlug} onClick={() => void deploy()}>
            {pending && <Loader2 className="mr-1 size-4 animate-spin" aria-hidden="true" />}
            一键部署
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
