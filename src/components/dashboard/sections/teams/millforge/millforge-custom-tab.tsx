'use client';

// MillForge custom team: describe-requirements form (members/task types/runtime/top 3 pain points/team name)
// → "生成提示词" (POST /millforge/prompt) + copy; paste the JSON returned by the LLM →
// "校验" (POST /millforge/parse-team-json) → field-level error list; after validation passes →
// "编译（team_json）" (same build preview; injection still uses the "注入" tab).

import { AlertCircle, CheckCircle2, Copy, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { CREATABLE_WORKER_RUNTIMES } from '@/lib/runtime-options';
import type { MillforgeCore } from './use-millforge-core';
import { $t } from '@/lib/i18n';

const RUNTIME_CANDIDATES = CREATABLE_WORKER_RUNTIMES.map((option) => option.value);

export function MillforgeCustomTab({
  core,
  fallbackTeamName,
}: {
  core: MillforgeCore;
  fallbackTeamName: string;
}) {
  const { custom, setCustom, genPrompt, parseJson, compileWithTeamJson, compiling, pack } = core;

  const set = (patch: Partial<MillforgeCore['custom']>) =>
    setCustom((state) => ({ ...state, ...patch }));

  const parseTeam = custom.parseResult?.ok ? custom.parseResult.team : undefined;
  const parseErrors =
    custom.parseResult && !custom.parseResult.ok ? custom.parseResult.errors || [] : [];
  const roleCount = parseTeam && Array.isArray(parseTeam.roles) ? parseTeam.roles.length : 0;
  const teamName = (custom.team_name || '').trim() || fallbackTeamName || 'team';

  const copyPrompt = () => {
    try {
      void navigator.clipboard?.writeText(custom.prompt).then(
        () => toast.success($t('components.dashboard.sections.teams.millforge.millforge-custom-tab.copyPrompt.1')),
        () => toast.info($t('components.dashboard.sections.teams.millforge.millforge-custom-tab.copyPrompt.2')),
      );
    } catch {
      toast.info($t('components.dashboard.sections.teams.millforge.millforge-custom-tab.copyPrompt.3'));
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="millforge-custom-members" className="text-xs font-semibold text-muted-foreground">
            {$t('components.dashboard.sections.teams.millforge.millforge-custom-tab.MillforgeCustomTab.1')}
          </Label>
          <Textarea
            id="millforge-custom-members"
            className="min-h-14 text-xs"
            rows={2}
            placeholder={$t('components.dashboard.sections.teams.millforge.millforge-custom-tab.MillforgeCustomTab.2')}
            value={custom.members}
            onChange={(event) => set({ members: event.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="millforge-custom-tasks" className="text-xs font-semibold text-muted-foreground">
            {$t('components.dashboard.sections.teams.millforge.millforge-custom-tab.MillforgeCustomTab.3')}
          </Label>
          <Textarea
            id="millforge-custom-tasks"
            className="min-h-14 text-xs"
            rows={2}
            placeholder={$t('components.dashboard.sections.teams.millforge.millforge-custom-tab.MillforgeCustomTab.4')}
            value={custom.task_types}
            onChange={(event) => set({ task_types: event.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="millforge-custom-runtime" className="text-xs font-semibold text-muted-foreground">
            {$t('components.dashboard.sections.teams.millforge.millforge-custom-tab.MillforgeCustomTab.5')}
          </Label>
          <Combobox
            id="millforge-custom-runtime"
            value={custom.runtime}
            options={RUNTIME_CANDIDATES}
            onChange={(runtime) => set({ runtime })}
            placeholder="qwenpaw"
            inputClassName="text-xs"
            ariaLabel={$t('components.dashboard.sections.teams.millforge.millforge-custom-tab.MillforgeCustomTab.6')}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="millforge-custom-team" className="text-xs font-semibold text-muted-foreground">
            {$t('components.dashboard.sections.teams.millforge.millforge-custom-tab.MillforgeCustomTab.7')}
          </Label>
          <Input
            id="millforge-custom-team"
            className="h-9 text-xs"
            placeholder={$t('components.dashboard.sections.teams.millforge.millforge-custom-tab.MillforgeCustomTab.8')}
            value={custom.team_name}
            onChange={(event) => set({ team_name: event.target.value })}
          />
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="millforge-custom-pains" className="text-xs font-semibold text-muted-foreground">
          {$t('components.dashboard.sections.teams.millforge.millforge-custom-tab.MillforgeCustomTab.9')}
        </Label>
        <Textarea
          id="millforge-custom-pains"
          className="min-h-16 text-xs"
          rows={3}
          placeholder={$t('components.dashboard.sections.teams.millforge.millforge-custom-tab.MillforgeCustomTab.10')}
          value={custom.pains}
          onChange={(event) => set({ pains: event.target.value })}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          className="h-9"
          data-testid="millforge-prompt"
          disabled={!pack || custom.promptBusy}
          onClick={() => void genPrompt()}
        >
          {custom.promptBusy ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          ) : null}
          {$t('components.dashboard.sections.teams.millforge.millforge-custom-tab.MillforgeCustomTab.11')}
        </Button>
        <span className="text-xs text-muted-foreground">
          {$t('components.dashboard.sections.teams.millforge.millforge-custom-tab.MillforgeCustomTab.12')}
        </span>
      </div>

      {custom.promptError ? (
        <Alert variant="destructive">
          <AlertCircle className="size-4" aria-hidden="true" />
          <AlertTitle>{$t('components.dashboard.sections.teams.millforge.millforge-custom-tab.MillforgeCustomTab.13')}</AlertTitle>
          <AlertDescription className="break-all font-mono text-xs">
            {custom.promptError}
          </AlertDescription>
        </Alert>
      ) : null}

      {custom.prompt ? (
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-muted-foreground">{$t('components.dashboard.sections.teams.millforge.millforge-custom-tab.MillforgeCustomTab.14')}</span>
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={copyPrompt}>
              <Copy className="size-3" aria-hidden="true" />
              {$t('components.dashboard.sections.teams.millforge.millforge-custom-tab.MillforgeCustomTab.15')}
            </Button>
          </div>
          <pre className="max-h-64 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">
            {custom.prompt}
          </pre>
        </div>
      ) : null}

      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-muted-foreground">
            {$t('components.dashboard.sections.teams.millforge.millforge-custom-tab.MillforgeCustomTab.16')}
          </span>
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            data-testid="millforge-parse"
            disabled={!pack || custom.parseBusy}
            onClick={() => void parseJson()}
          >
            {custom.parseBusy ? (
              <Loader2 className="size-3 animate-spin" aria-hidden="true" />
            ) : null}
            {$t('components.dashboard.sections.teams.millforge.millforge-custom-tab.MillforgeCustomTab.17')}
          </Button>
          {parseTeam ? (
            <Button
              size="sm"
              className="h-7 text-xs"
              data-testid="millforge-compile-json"
              disabled={!pack || compiling}
              onClick={() => void compileWithTeamJson(teamName, parseTeam)}
            >
              {compiling ? (
                <Loader2 className="size-3 animate-spin" aria-hidden="true" />
              ) : null}
              {$t('components.dashboard.sections.teams.millforge.millforge-custom-tab.MillforgeCustomTab.18')}
            </Button>
          ) : null}
        </div>
        <Textarea
          aria-label={$t('components.dashboard.sections.teams.millforge.millforge-custom-tab.MillforgeCustomTab.19')}
          className="min-h-24 font-mono text-xs"
          rows={5}
          placeholder={$t('components.dashboard.sections.teams.millforge.millforge-custom-tab.MillforgeCustomTab.20')}
          value={custom.jsonText}
          onChange={(event) =>
            set({ jsonText: event.target.value, parseError: '', parseResult: null })
          }
        />
        {custom.parseError ? (
          <Alert variant="destructive" className="py-2">
            <AlertCircle className="size-4" aria-hidden="true" />
            <AlertTitle>{$t('components.dashboard.sections.teams.millforge.millforge-custom-tab.MillforgeCustomTab.21')}</AlertTitle>
            <AlertDescription className="break-all font-mono text-xs">
              {custom.parseError}
            </AlertDescription>
          </Alert>
        ) : null}
        {parseErrors.length > 0 ? (
          <Alert variant="destructive" className="py-2">
            <AlertCircle className="size-4" aria-hidden="true" />
            <AlertTitle>{$t('components.dashboard.sections.teams.millforge.millforge-custom-tab.MillforgeCustomTab.22', parseErrors.length)}</AlertTitle>
            <AlertDescription>
              <ul className="list-disc pl-4 font-mono text-xs">
                {parseErrors.map((error, index) => (
                  <li key={`${error.path}-${index}`}>
                    {error.path} — {error.message}
                  </li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        ) : null}
        {parseTeam ? (
          <p className="flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="size-3" aria-hidden="true" />
            {$t('components.dashboard.sections.teams.millforge.millforge-custom-tab.MillforgeCustomTab.23', roleCount)}
          </p>
        ) : null}
      </div>
    </div>
  );
}
