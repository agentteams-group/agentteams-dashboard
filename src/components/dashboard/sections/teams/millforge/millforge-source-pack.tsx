'use client';

// Millforge source switch + pack selection — Segmented (GitHub/GitCode/custom; the URL input shows
// only for custom) + derived resolved_url + "import / update" (POST /millforge/import,
// ref defaults to main); switching persists immediately via PUT /millforge/source; no pack → inline import guidance.

import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, RefreshCw } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { MillforgeCore, MillforgeSourceSeg } from './use-millforge-core';
import { $t } from '@/lib/i18n';

const SEGMENTS: { value: MillforgeSourceSeg; label: string }[] = [
  { value: 'github', label: 'GitHub' },
  { value: 'gitcode', label: 'GitCode' },
  { value: 'custom', get label() { return $t('components.dashboard.sections.teams.millforge.millforge-source-pack.SEGMENTS.1'); } },
];

export function MillforgeSourcePack({ core }: { core: MillforgeCore }) {
  const {
    source,
    sourceError,
    seg,
    changeSeg,
    persistRepo,
    persistCustomUrl,
    ref,
    setRef,
    importing,
    importMsg,
    doImport,
    packs,
    packsLoading,
    packsError,
    pack,
    setPack,
    activePack,
  } = core;

  // Local draft for the text input (PUT only on blur/Enter — avoids per-keystroke persistence).
  const [repoDraft, setRepoDraft] = useState('');
  const [urlDraft, setUrlDraft] = useState('');
  useEffect(() => {
    setRepoDraft(source?.repo || '');
  }, [source?.repo]);
  useEffect(() => {
    setUrlDraft(source?.custom_url || '');
  }, [source?.custom_url]);

  const hasPack = packs.length > 0;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex overflow-hidden rounded-md border" role="group" aria-label={$t('components.dashboard.sections.teams.millforge.millforge-source-pack.MillforgeSourcePack.1')}>
          {SEGMENTS.map((segment) => (
            <button
              key={segment.value}
              type="button"
              aria-pressed={seg === segment.value}
              onClick={() => changeSeg(segment.value)}
              className={`min-h-9 px-2.5 text-xs transition-colors ${
                seg === segment.value
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-transparent hover:bg-muted'
              }`}
            >
              {segment.label}
            </button>
          ))}
        </div>
        {seg === 'custom' ? (
          <Input
            aria-label={$t('components.dashboard.sections.teams.millforge.millforge-source-pack.MillforgeSourcePack.2')}
            className="h-9 min-w-0 flex-[2_1_240px] text-xs"
            placeholder={$t('components.dashboard.sections.teams.millforge.millforge-source-pack.MillforgeSourcePack.3')}
            value={urlDraft}
            onChange={(event) => setUrlDraft(event.target.value)}
            onBlur={() => {
              if (urlDraft.trim() !== (source?.custom_url || '')) persistCustomUrl(urlDraft.trim());
            }}
          />
        ) : (
          <Input
            aria-label={$t('components.dashboard.sections.teams.millforge.millforge-source-pack.MillforgeSourcePack.4')}
            className="h-9 min-w-0 flex-[2_1_240px] text-xs"
            placeholder={$t('components.dashboard.sections.teams.millforge.millforge-source-pack.MillforgeSourcePack.5')}
            value={repoDraft}
            onChange={(event) => setRepoDraft(event.target.value)}
            onBlur={() => {
              if (repoDraft.trim() !== (source?.repo || '')) persistRepo(repoDraft.trim());
            }}
          />
        )}
        <Input
          aria-label={$t('components.dashboard.sections.teams.millforge.millforge-source-pack.MillforgeSourcePack.6')}
          className="h-9 w-28 text-xs"
          placeholder="ref"
          value={ref}
          onChange={(event) => setRef(event.target.value)}
        />
        <Button
          size="sm"
          className="h-9"
          data-testid="millforge-import"
          disabled={importing}
          onClick={() => void doImport()}
        >
          {importing ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="size-3.5" aria-hidden="true" />
          )}
          {hasPack ? $t('components.dashboard.sections.teams.millforge.millforge-source-pack.MillforgeSourcePack.7') : $t('components.dashboard.sections.teams.millforge.millforge-source-pack.MillforgeSourcePack.8')}
        </Button>
      </div>

      {source?.resolved_url ? (
        <p className="truncate font-mono text-xs text-muted-foreground">
          {$t('components.dashboard.sections.teams.millforge.millforge-source-pack.MillforgeSourcePack.9', source.resolved_url)}
        </p>
      ) : null}

      {sourceError ? (
        <Alert variant="destructive">
          <AlertCircle className="size-4" aria-hidden="true" />
          <AlertTitle>{$t('components.dashboard.sections.teams.millforge.millforge-source-pack.MillforgeSourcePack.10')}</AlertTitle>
          <AlertDescription className="break-all font-mono text-xs">{sourceError}</AlertDescription>
        </Alert>
      ) : null}

      {importMsg ? (
        <Alert variant={importMsg.ok ? 'default' : 'destructive'}>
          {importMsg.ok ? (
            <CheckCircle2 className="size-4" aria-hidden="true" />
          ) : (
            <AlertCircle className="size-4" aria-hidden="true" />
          )}
          <AlertDescription className="break-all text-xs">{importMsg.text}</AlertDescription>
        </Alert>
      ) : null}

      {packsError ? (
        <Alert variant="destructive">
          <AlertCircle className="size-4" aria-hidden="true" />
          <AlertTitle>{$t('components.dashboard.sections.teams.millforge.millforge-source-pack.MillforgeSourcePack.11')}</AlertTitle>
          <AlertDescription className="break-all font-mono text-xs">{packsError}</AlertDescription>
        </Alert>
      ) : null}

      {hasPack ? (
        <div className="space-y-1">
          <Label htmlFor="millforge-pack" className="text-xs font-semibold text-muted-foreground">
            {$t('components.dashboard.sections.teams.millforge.millforge-source-pack.MillforgeSourcePack.12')}
          </Label>
          <Select value={pack || undefined} onValueChange={setPack}>
            <SelectTrigger id="millforge-pack" className="h-9 w-full text-xs">
              <SelectValue placeholder={$t('components.dashboard.sections.teams.millforge.millforge-source-pack.MillforgeSourcePack.13')} />
            </SelectTrigger>
            <SelectContent>
              {packs.map((candidate) => (
                <SelectItem key={candidate.pack} value={candidate.pack} className="text-xs">
                  {candidate.pack}
                  {candidate.meta?.commit ? ` · ${String(candidate.meta.commit).slice(0, 7)}` : ''}
                  {candidate.parse_error ? $t('components.dashboard.sections.teams.millforge.millforge-source-pack.MillforgeSourcePack.14') : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {activePack ? (
            <p className="truncate text-xs text-muted-foreground">
              {activePack.meta?.url
                ? `${activePack.meta.url}${activePack.meta.ref ? ` · ref ${activePack.meta.ref}` : ''}`
                : ''}
              {activePack.meta?.imported_at ? $t('components.dashboard.sections.teams.millforge.millforge-source-pack.MillforgeSourcePack.15', activePack.meta.imported_at) : ''}
              {activePack.parse_error ? $t('components.dashboard.sections.teams.millforge.millforge-source-pack.MillforgeSourcePack.16', activePack.parse_error) : ''}
            </p>
          ) : null}
        </div>
      ) : !packsLoading ? (
        <Alert>
          <AlertCircle className="size-4" aria-hidden="true" />
          <AlertDescription className="text-xs">
            {$t('components.dashboard.sections.teams.millforge.millforge-source-pack.MillforgeSourcePack.18', packsError ? '' : $t('components.dashboard.sections.teams.millforge.millforge-source-pack.MillforgeSourcePack.17'))}
          </AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}
