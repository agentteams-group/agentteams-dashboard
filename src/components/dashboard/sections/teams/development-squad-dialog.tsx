'use client';

import { useRef, useState } from 'react';
import { ExternalLink, Loader2, Rocket } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { developmentSquadNameError, developmentSquadRepositorySlug } from '@/lib/development-squad-repository';
import { configureSquadGithubMcp, findSquadGithubMcp } from '@/lib/development-squad-github';
import { DEVELOPMENT_ROLES, deployDevelopmentSquad, type SquadDeploymentResult } from '@/lib/development-squad';
import { $t } from '@/lib/i18n';

export function DevelopmentSquadDialog({ open, onOpenChange, onRequested }: {
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  onRequested: (_result: SquadDeploymentResult) => void;
}) {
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
      setError(cause instanceof Error ? cause.message : $t('components.dashboard.sections.teams.development-squad-dialog.deploy.1'));
    } finally {
      busy.current = false; setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Rocket className="size-4 text-emerald-500" aria-hidden="true" />{githubStep ? $t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.1') : $t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.2')}</DialogTitle>
          <DialogDescription>{githubStep ? $t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.3') : $t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.4')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          {githubStep ? <div className="space-y-4">
            <div className="space-y-2 rounded-lg border bg-muted/30 p-3 text-sm">
              <a href={createTokenUrl} target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-medium underline underline-offset-4">
                {$t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.5')}<ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
              <ol className="list-decimal space-y-1 pl-5 text-xs leading-5 text-muted-foreground">
                <li>{$t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.6')}<span className="font-mono text-foreground">{repositorySlug}</span>{$t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.7')}</li>
                <li>{$t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.8')}</li>
                <li>{$t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.9')}</li>
              </ol>
            </div>
            <Label htmlFor="squad-github-token">{$t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.29')}</Label>
            <Input id="squad-github-token" type="password" autoComplete="off" maxLength={160} value={token}
              disabled={pending} aria-describedby="squad-github-secret-hint" onChange={event => setToken(event.target.value)} />
            <p id="squad-github-secret-hint" className="text-xs leading-5 text-muted-foreground">{$t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.10')}</p>
          </div> : <>
            <div className="space-y-2">
              <Label htmlFor="development-squad-name">{$t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.11')}</Label>
              <Input id="development-squad-name" value={name} maxLength={10} disabled={pending}
                onChange={event => setName(event.target.value)} aria-invalid={!!nameError} aria-describedby="development-squad-name-hint" />
              <p id="development-squad-name-hint" className="text-xs text-muted-foreground">{nameError ?? $t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.12')}</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="development-squad-repository">{$t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.13')}</Label>
              <Input id="development-squad-repository" value={repository} placeholder="https://github.com/owner/repository" disabled={pending}
                aria-invalid={repositoryInvalid} aria-describedby="development-squad-repository-hint" onChange={event => setRepository(event.target.value)} />
              <p id="development-squad-repository-hint" className={`text-xs ${repositoryInvalid ? 'text-destructive' : 'text-muted-foreground'}`}>
                {repositoryInvalid ? $t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.14') : $t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.15')}
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="development-squad-model">{$t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.16')}</Label>
              <Input id="development-squad-model" value={model} placeholder={$t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.17')} disabled={pending} onChange={event => setModel(event.target.value)} />
              <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.18')}</p>
            </div>
            <ul className="grid gap-2 sm:grid-cols-2">
              {DEVELOPMENT_ROLES.map(role => (
                <li key={role.id} className="space-y-1 rounded-lg border px-3 py-2.5">
                  <p className="text-sm font-medium">{role.title}</p>
                  <p className="truncate text-xs text-muted-foreground">{name.trim()}-{role.id}</p>
                  <p className="text-xs text-muted-foreground">{role.description}</p>
                  <p className="text-xs"><span className="text-muted-foreground">{$t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.19')}</span><span className="font-mono">{role.skillName}</span></p>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.20')}</p>
          </>}
          {pending && <p role="status" aria-live="polite" className="text-sm text-muted-foreground">{githubStep ? $t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.21') : $t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.22')}</p>}
          {error && <div role="alert" className="space-y-1 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"><p>{error}</p>{!githubStep && <p className="text-xs">{$t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.23')}</p>}</div>}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={pending} onClick={() => {
            if (githubStep) { setGithubStep(false); setToken(''); setError(null); }
            else changeOpen(false);
          }}>{githubStep ? $t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.24') : $t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.25')}</Button>
          {githubStep && <Button variant="outline" disabled={pending} onClick={() => void deploy('skip')}>{$t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.26')}</Button>}
          <Button disabled={pending || !!nameError || !repositorySlug || githubStep && !token.trim()}
            onClick={() => void deploy(githubStep ? 'configure' : 'discover')}>
            {pending && <Loader2 className="mr-1 size-4 animate-spin" aria-hidden="true" />}
            {githubStep ? $t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.27') : $t('components.dashboard.sections.teams.development-squad-dialog.DevelopmentSquadDialog.28')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
