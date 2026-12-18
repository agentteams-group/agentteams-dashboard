'use client';

import { useRef, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { ExternalLink, Loader2, Rocket, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { developmentSquadNameError, developmentSquadRepositorySlug } from '@/lib/development-squad-repository';
import { loadSquadManifests, type SquadManifest } from '@/lib/development-squad-template';
import { deployDevelopmentSquad, type SquadDeploymentResult } from '@/lib/development-squad';

import { useQuery } from '@tanstack/react-query';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

type DialogProps = {
  manifest: SquadManifest;
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  onRequested: (_result: SquadDeploymentResult) => void;
};

export function SquadLauncher({ disabled, onRequested }: Pick<DialogProps, 'onRequested'> & { disabled: boolean }) {
  const [selected, select] = useState<SquadManifest>();
  const { data = [] } = useQuery({
    queryKey: ['squad-catalog'], queryFn: ({ signal }) => loadSquadManifests(signal),
    staleTime: 60_000, retry: false,
  });
  const multiple = data.length > 1;
  const title = multiple ? '部署小队' : data[0]?.form.title;
  const button = title && <Button size="sm" variant="ghost" className="h-8 gap-1.5 px-2" disabled={disabled}
    aria-label={title} title={title} onClick={multiple ? undefined : () => select(data[0])}>
    <Rocket className="size-4" aria-hidden="true" />
    <span className="hidden max-w-40 truncate sm:inline">{title}</span>
    {multiple && <ChevronDown className="size-3" aria-hidden="true" />}
  </Button>;
  return <>
    {multiple ? <DropdownMenu>
      <DropdownMenuTrigger asChild>{button}</DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {data.map(item => <DropdownMenuItem key={item.id} onSelect={() => select(item)}>
          {item.form.title}
        </DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu> : button}
    {selected && <DevelopmentSquadDialog manifest={selected} open onOpenChange={() => select(undefined)}
      onRequested={result => { select(undefined); onRequested(result); }} />}
  </>;
}

export function DevelopmentSquadDialog({ manifest, open, onOpenChange, onRequested }: DialogProps) {
  const busy = useRef(false);
  const previous = useRef<{ inputs: string; id: string } | null>(null);
  const [name, setName] = useState(manifest.team.name);
  const [repository, setRepository] = useState('');
  const [model, setModel] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameError = developmentSquadNameError(name.trim());
  const repositorySlug = developmentSquadRepositorySlug(repository);
  const repositoryInvalid = !!repository.trim() && !repositorySlug;
  const createTokenUrl = `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({
    name: `AgentTeams ${name.trim()}`, target_name: repositorySlug?.split('/')[0] ?? '',
    issues: 'read', contents: 'write', pull_requests: 'write',
  })}`;

  const invalid = !!nameError || (!!manifest.provider && !repositorySlug);
  const deploy = async () => {
    if (busy.current || invalid) return;
    busy.current = true; setPending(true); setError(null);
    try {
      const team = name.trim();
      const inputs = JSON.stringify([team, repositorySlug, model.trim()]);
      if (previous.current?.inputs !== inputs) previous.current = { inputs, id: uuidv4() };
      const receipt = await deployDevelopmentSquad({ name: team, repository: repositorySlug ?? undefined,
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
            <Rocket className="size-4" aria-hidden="true" />{manifest.form.title}
          </DialogTitle>
          <DialogDescription>
            清单 v{manifest.version} · {manifest.form.description}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            {manifest.form.fields.map(({ key, label, options }) => {
              const id = 'squad-' + key;
              return <div className={key === 'model' ? 'space-y-2 sm:col-span-2' : 'space-y-2'} key={key}>
                <Label htmlFor={id}>{label}</Label>
                {key === 'name' ? <>
                  <Input id={id} value={name} maxLength={10} disabled={pending} onChange={event => setName(event.target.value)} aria-invalid={!!nameError} />
                  <p className="text-xs text-muted-foreground">{nameError || '用作 Agent 名称前缀。'}</p>
                </> : key === 'repository' ? <>
                  <Input id={id} value={repository} placeholder="https://github.com/owner/repository" disabled={pending}
                    aria-invalid={repositoryInvalid} onChange={event => setRepository(event.target.value)} />
                  <p className="text-xs text-muted-foreground">{repositoryInvalid ? '填写 owner/repository，或粘贴 GitHub 仓库链接。' : '支持仓库链接或 owner/repository。'}</p>
                </> : options ? <select id={id} className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                  disabled={pending} value={model} onChange={event => setModel(event.target.value)}>
                  <option value="">使用当前集群默认模型</option>
                  {options.map(value => <option key={value}>{value}</option>)}
                </select> : <Input id={id} value={model} placeholder="留空使用当前集群默认模型" disabled={pending} onChange={event => setModel(event.target.value)} />}
              </div>;
            })}
          </div>
          {manifest.provider && <p className="text-xs text-muted-foreground">先发布或复用四份角色技能，再创建成员。四个角色统一使用 Codex，工具审批默认自动通过。</p>}
          <ul className="grid gap-2 sm:grid-cols-2">
            {manifest.agents.map(role => (
              <li key={role.id} className="rounded-lg border px-3 py-2">
                <div className="flex flex-wrap items-baseline justify-between gap-x-1">
                  <p className="text-sm font-medium">{role.title}</p>
                  <span className="text-xs text-muted-foreground">{name.trim()}-{role.id}</span>
                </div>
                <p className="text-xs text-muted-foreground" title={role.description}>Skill · {role.skillName}</p>
              </li>
            ))}
          </ul>
          {manifest.provider && <><div className="space-y-1 rounded-lg bg-muted/50 px-3 py-2 text-xs leading-5 text-muted-foreground">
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
          <p className="text-xs text-muted-foreground">按当前助手提醒周期检查新 Issue，等你确认后再创建任务。</p></>}
          {pending && <p role="status" className="text-sm text-muted-foreground">正在发送部署请求…</p>}
          {error && <div role="alert" className="text-sm text-destructive">
            <p>{error}</p><p className="text-xs">发送结果不明确时，请先查看 Manager 会话，再决定是否重试。</p>
          </div>}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>取消</Button>
          <Button disabled={pending || invalid} onClick={() => void deploy()}>
            {pending && <Loader2 className="mr-1 size-4 animate-spin" aria-hidden="true" />}
            {manifest.form.submitLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
