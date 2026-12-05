'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale } from '@/lib/dashboard-locale';
import { useRef, useState } from 'react';
import { ExternalLink, Loader2, Rocket } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { developmentSquadNameError, developmentSquadRepositorySlug } from '@/lib/development-squad-repository';
import { configureSquadGithubMcp, findSquadGithubMcp } from '@/lib/development-squad-github';
import { DEVELOPMENT_ROLES, deployDevelopmentSquad, type SquadDeploymentResult } from '@/lib/development-squad';

export function DevelopmentSquadDialog({ open, onOpenChange, onRequested }: {
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  onRequested: (_result: SquadDeploymentResult) => void;
}) {
  const { t: translate } = useDashboardLocale();
  const busy = useRef(false);
  const requestId = useRef<string | null>(null);
  const [name, setName] = useState('dev-team');
  const [repository, setRepository] = useState('');
  const [model, setModel] = useState('');
  const [githubStep, setGithubStep] = useState(false);
  const [token, setToken] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameError = developmentSquadNameError(name.trim());
  const repositorySlug = developmentSquadRepositorySlug(repository);
  const repositoryInvalid = !!repository.trim() && !repositorySlug;
  const createTokenUrl = `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({
    name: `AgentTeams ${name.trim()}`, target_name: repositorySlug?.split('/')[0] ?? '',
    issues: 'read', contents: 'write', pull_requests: 'write',
  })}`;

  const changeOpen = (next: boolean) => {
    if (busy.current) return;
    if (!next) {
      setError(null);
      setToken('');
      setGithubStep(false);
      requestId.current = null;
    }
    onOpenChange(next);
  };

  const deploy = async (mode: 'discover' | 'configure' | 'skip') => {
    if (busy.current || nameError || !repositorySlug || mode === 'configure' && !token.trim()) return;
    busy.current = true; setPending(true); setError(null);
    try {
      const team = name.trim();
      let githubMcp: string | undefined;
      if (mode === 'discover') {
        githubMcp = await findSquadGithubMcp(team);
        if (!githubMcp) { setGithubStep(true); return; }
      } else if (mode === 'configure') {
        githubMcp = (await configureSquadGithubMcp(team, repositorySlug, token.trim())).name;
        setToken('');
        setGithubStep(false);
      } else {
        setToken('');
      }
      requestId.current ??= crypto.randomUUID();
      const receipt = await deployDevelopmentSquad({ name: team, repository: repositorySlug,
        model: model.trim() || undefined, githubMcp, requestId: requestId.current });
      setGithubStep(false);
      onRequested(receipt);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : tr('部署请求未确认'));
    } finally {
      busy.current = false; setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Rocket className="size-4 text-emerald-500" aria-hidden="true" />{githubStep ? translate('配置 GitHub MCP') : translate('部署开发小队')}</DialogTitle>
          <DialogDescription>{githubStep ? translate('填入能访问目标仓库的 GitHub Token。系统会验证仓库访问并自动配置 MCP。') : translate('交给 Manager 创建四个 Codex Agent、同步 Skill 资产并组建团队。收到请求后自动打开 Manager 会话查看办理进度。')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          {githubStep ? <div className="space-y-4">
            <div className="space-y-2 rounded-lg border bg-muted/30 p-3 text-sm">
              <a href={createTokenUrl} target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-medium underline underline-offset-4">
                {translate('前往 GitHub 创建 Token')} <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
              <ol className="list-decimal space-y-1 pl-5 text-xs leading-5 text-muted-foreground">
                <li>{translate('在 GitHub 选择「Only select repositories」，勾选')} <span className="font-mono text-foreground">{repositorySlug}</span>。</li>
                <li>{translate('读取 Issue 需要 Issues 读权限，提交代码和创建 PR 需要 Contents 和 Pull requests 写权限。链接已预填这些权限。')}</li>
                <li>{translate('点击「Generate token」，复制生成的 Token 并粘贴到下面。')}</li>
              </ol>
            </div>
            <Label htmlFor="squad-github-token">GitHub Token</Label>
            <Input id="squad-github-token" type="password" autoComplete="off" maxLength={160} value={token}
              disabled={pending} aria-describedby="squad-github-secret-hint" onChange={event => setToken(event.target.value)} />
            <p id="squad-github-secret-hint" className="text-xs leading-5 text-muted-foreground">{translate('Token 会加密提交，仅用于验证仓库访问和网关鉴权，不会进入聊天或模型上下文。')}</p>
          </div> : <>
            <div className="space-y-2">
              <Label htmlFor="development-squad-name">{translate('小队标识')}</Label>
              <Input id="development-squad-name" value={name} maxLength={10} disabled={pending}
                onChange={event => setName(event.target.value)} aria-invalid={!!nameError} aria-describedby="development-squad-name-hint" />
              <p id="development-squad-name-hint" className="text-xs text-muted-foreground">{nameError ?? translate('Agent 名称会使用这个标识作为前缀。')}</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="development-squad-repository">{translate('负责仓库')}</Label>
              <Input id="development-squad-repository" value={repository} placeholder="https://github.com/owner/repository" disabled={pending}
                aria-invalid={repositoryInvalid} aria-describedby="development-squad-repository-hint" onChange={event => setRepository(event.target.value)} />
              <p id="development-squad-repository-hint" className={`text-xs ${repositoryInvalid ? 'text-destructive' : 'text-muted-foreground'}`}>
                {repositoryInvalid ? translate('填写 owner/repository，或粘贴 GitHub 仓库链接。') : translate('支持 GitHub 仓库链接或 owner/repository。配置 GitHub 授权后验证访问权限。')}
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="development-squad-model">{translate('统一模型（选填）')}</Label>
              <Input id="development-squad-model" value={model} placeholder={translate('留空使用当前集群默认模型')} disabled={pending} onChange={event => setModel(event.target.value)} />
              <p className="text-xs text-muted-foreground">{translate('四个角色统一使用 Codex，工具审批默认自动通过。指定模型时，Manager 先验证可用性；无法访问时会报告阻塞。')}</p>
            </div>
            <ul className="grid gap-2 sm:grid-cols-2">
              {DEVELOPMENT_ROLES.map(role => (
                <li key={role.id} className="space-y-1 rounded-lg border px-3 py-2.5">
                  <p className="text-sm font-medium">{role.title}</p>
                  <p className="truncate text-xs text-muted-foreground">{name.trim()}-{role.id}</p>
                  <p className="text-xs text-muted-foreground">{role.description}</p>
                  <p className="text-xs"><span className="text-muted-foreground">{translate('关联资产：')}</span><span className="font-mono">{role.skillName}</span></p>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">{translate('Leader 每 30 分钟检查新 Issue 并发送待确认提示。你确认后才创建 Task；同一 Issue 复用 Task 和团队。已有同名 Skill 资产保留编辑。')}</p>
          </>}
          {pending && <p role="status" aria-live="polite" className="text-sm text-muted-foreground">{githubStep ? translate('正在配置并验证 GitHub MCP…') : translate('正在处理部署请求…')}</p>}
          {error && <div role="alert" className="space-y-1 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"><p>{error}</p>{!githubStep && <p className="text-xs">{translate('发送结果不明确时，请先查看 Manager 会话，再决定是否重试。')}</p>}</div>}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={pending} onClick={() => {
            if (githubStep) { setGithubStep(false); setToken(''); setError(null); }
            else changeOpen(false);
          }}>{githubStep ? translate('返回') : translate('取消')}</Button>
          {githubStep && <Button variant="outline" disabled={pending} onClick={() => void deploy('skip')}>{translate('稍后配置')}</Button>}
          <Button disabled={pending || !!nameError || !repositorySlug || githubStep && !token.trim()}
            onClick={() => void deploy(githubStep ? 'configure' : 'discover')}>
            {pending && <Loader2 className="mr-1 size-4 animate-spin" aria-hidden="true" />}
            {githubStep ? translate('配置并部署') : translate('一键部署')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
