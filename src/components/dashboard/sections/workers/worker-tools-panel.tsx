'use client';

// B6 worker built-in tools panel (consumes #1255; upstream merged to main, issue #1254):
//   · Declarative single-field PATCH — toggling a Switch immediately sends {enabled}/{asyncExecution},
//     idempotent and retryable (upstream reads before writing; no change = 200 no-op with zero upstream writes)
//   · requiresConfig only shows a badge — tool config values may contain credentials,
//     stripped at the upstream proxy boundary; this layer never shows config content (fail-closed decision stands)
//   · 404 (old Controller without #1255 / L2 cross-team W8 anti-probing hide, indistinguishable)
//     → placeholder banner; 400 (non-qwenpaw runtime) / 502 / 503 → error banner + retry
//   · PATCH 403 (team Leader read-only / L2 unauthorized write) → whole panel becomes read-only
//     (the authorizer is authoritative; frontend locking is only UX)

import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Check, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { WorkerToolIcon } from './tool-icons';
import { $t } from '@/lib/i18n';

interface ToolEntry {
  name: string;
  enabled: boolean;
  description?: string;
  asyncExecution?: boolean;
  requiresConfig?: boolean;
}

type LoadState = 'loading' | 'ready' | 'unavailable' | 'error';
type ToolField = 'enabled' | 'asyncExecution';

export function WorkerToolsPanel({
  workerName,
  runtime,
}: {
  workerName: string;
  /** Worker runtime; drives the tool icon map (unknown/empty → group icon, no emoji fallback). */
  runtime?: string;
}) {
  const [state, setState] = useState<LoadState>('loading');
  const [tools, setTools] = useState<ToolEntry[]>([]);
  const [loadError, setLoadError] = useState('');
  const [readOnly, setReadOnly] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [patchMsg, setPatchMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const listUrl = `/api/agentteams/workers/${encodeURIComponent(workerName)}/tools`;

  const load = useCallback(async () => {
    // Initial value is already 'loading'; during retry keep the old error banner until the response returns (same as B5 convention)
    try {
      const res = await fetch(listUrl, { cache: 'no-store' });
      if (res.status === 404) {
        setState('unavailable');
        return;
      }
      if (!res.ok) {
        let detail = `HTTP ${res.status}`;
        try {
          const body = (await res.json()) as { error?: string; message?: string };
          if (typeof body?.message === 'string' && body.message) detail = body.message;
          else if (typeof body?.error === 'string' && body.error) detail = body.error;
        } catch {
          // non-JSON body
        }
        setState('error');
        setLoadError(detail);
        return;
      }
      const data = (await res.json()) as { tools?: ToolEntry[] };
      setTools(Array.isArray(data.tools) ? data.tools : []);
      setState('ready');
    } catch (err) {
      setState('error');
      setLoadError(err instanceof Error ? err.message : $t('components.dashboard.sections.workers.worker-tools-panel.WorkerToolsPanel.1'));
    }
  }, [listUrl]);

  // load's catch branch calls setState — invoke deferred by one macrotask,
  // so the effect's synchronous phase never enters load's setState chain (react-hooks/set-state-in-effect, same as B5 convention)
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const patch = useCallback(
    async (tool: string, field: ToolField, value: boolean) => {
      if (busy || readOnly) return;
      const key = `${tool}.${field}`;
      setBusy(key);
      setPatchMsg(null);
      // Optimistic update + rollback on failure
      setTools((prev) => prev.map((t) => (t.name === tool ? { ...t, [field]: value } : t)));
      try {
        const res = await fetch(`${listUrl}/${encodeURIComponent(tool)}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ [field]: value }),
        });
        if (res.status === 403) {
          setTools((prev) =>
            prev.map((t) => (t.name === tool ? { ...t, [field]: !value } : t)),
          );
          setReadOnly(true);
          setPatchMsg({ kind: 'err', text: $t('components.dashboard.sections.workers.worker-tools-panel.WorkerToolsPanel.2') });
          return;
        }
        if (!res.ok) {
          let detail = `HTTP ${res.status}`;
          try {
            const body = (await res.json()) as { error?: string; message?: string };
            if (typeof body?.message === 'string' && body.message) detail = body.message;
            else if (typeof body?.error === 'string' && body.error) detail = body.error;
          } catch {
            // non-JSON body
          }
          setTools((prev) =>
            prev.map((t) => (t.name === tool ? { ...t, [field]: !value } : t)),
          );
          setPatchMsg({ kind: 'err', text: $t('components.dashboard.sections.workers.worker-tools-panel.WorkerToolsPanel.3', detail) });
          return;
        }
        // 200 (including no-op): defensively sync when the updated entry is returned; non-JSON is not treated as failure
        try {
          const data = (await res.json()) as Partial<ToolEntry> | null;
          if (data && typeof data === 'object' && 'name' in data) {
            const entry = data as ToolEntry;
            setTools((prev) =>
              prev.map((t) => (t.name === entry.name ? { ...t, ...entry } : t)),
            );
          }
        } catch {
          // non-JSON response
        }
        setPatchMsg({
          kind: 'ok',
          text:
            field === 'enabled'
              ? $t('components.dashboard.sections.workers.worker-tools-panel.WorkerToolsPanel.6', tool, value ? $t('components.dashboard.sections.workers.worker-tools-panel.WorkerToolsPanel.4') : $t('components.dashboard.sections.workers.worker-tools-panel.WorkerToolsPanel.5'))
              : $t('components.dashboard.sections.workers.worker-tools-panel.WorkerToolsPanel.9', tool, value ? $t('components.dashboard.sections.workers.worker-tools-panel.WorkerToolsPanel.7') : $t('components.dashboard.sections.workers.worker-tools-panel.WorkerToolsPanel.8')),
        });
      } catch (err) {
        setTools((prev) =>
          prev.map((t) => (t.name === tool ? { ...t, [field]: !value } : t)),
        );
        setPatchMsg({ kind: 'err', text: err instanceof Error ? err.message : $t('components.dashboard.sections.workers.worker-tools-panel.WorkerToolsPanel.10') });
      } finally {
        setBusy(null);
      }
    },
    [busy, listUrl, readOnly],
  );

  if (state === 'loading') {
    return (
      <div className="flex items-center gap-2 pt-2 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        {$t('components.dashboard.sections.workers.worker-tools-panel.WorkerToolsPanel.11')}
      </div>
    );
  }

  if (state === 'unavailable') {
    return (
      <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          {$t('components.dashboard.sections.workers.worker-tools-panel.WorkerToolsPanel.12')}
        </span>
      </div>
    );
  }

  if (state === 'error') {
    return (
      <div className="flex items-center gap-2 rounded-md border border-red-300 bg-red-50 p-2.5 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="flex-1">{$t('components.dashboard.sections.workers.worker-tools-panel.WorkerToolsPanel.13', loadError)}</span>
        <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => void load()}>
          <RefreshCw className="mr-1 h-3 w-3" aria-hidden="true" />
          {$t('components.dashboard.sections.workers.worker-tools-panel.WorkerToolsPanel.14')}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2 pt-2">
      <div className="flex items-center justify-between">
        <p className="text-muted-foreground">{$t('components.dashboard.sections.workers.worker-tools-panel.WorkerToolsPanel.15')}</p>
        <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => void load()}>
          <RefreshCw className="mr-1 h-3 w-3" aria-hidden="true" />
          {$t('components.dashboard.sections.workers.worker-tools-panel.WorkerToolsPanel.16')}
        </Button>
      </div>

      {readOnly && (
        <div className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{$t('components.dashboard.sections.workers.worker-tools-panel.WorkerToolsPanel.17')}</span>
        </div>
      )}

      <div className="space-y-1">
        {tools.map((t) => (
          <div
            key={t.name}
            className="flex items-center gap-2 rounded-md border border-border/60 px-2 py-1.5"
          >
            <WorkerToolIcon
              name={t.name}
              runtime={runtime}
              className="size-4 text-muted-foreground"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate font-mono text-xs">{t.name}</span>
                {t.requiresConfig && (
                  <Badge variant="secondary" className="h-4 px-1 text-xs">
                    {$t('components.dashboard.sections.workers.worker-tools-panel.WorkerToolsPanel.18')}
                  </Badge>
                )}
              </div>
              {t.description && (
                <p className="truncate text-xs text-muted-foreground" title={t.description}>
                  {t.description}
                </p>
              )}
            </div>
            {busy === `${t.name}.enabled` && (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
            )}
            <div className="flex shrink-0 items-center gap-3">
              <label className="flex items-center gap-1 text-xs text-muted-foreground">
                {$t('components.dashboard.sections.workers.worker-tools-panel.WorkerToolsPanel.19')}
                <Switch
                  checked={t.enabled}
                  disabled={readOnly || busy !== null}
                  onCheckedChange={(v) => void patch(t.name, 'enabled', v)}
                  aria-label={$t('components.dashboard.sections.workers.worker-tools-panel.WorkerToolsPanel.20', t.name)}
                />
              </label>
              <label className="flex items-center gap-1 text-xs text-muted-foreground">
                {$t('components.dashboard.sections.workers.worker-tools-panel.WorkerToolsPanel.21')}
                <Switch
                  checked={t.asyncExecution ?? false}
                  disabled={readOnly || busy !== null}
                  onCheckedChange={(v) => void patch(t.name, 'asyncExecution', v)}
                  aria-label={$t('components.dashboard.sections.workers.worker-tools-panel.WorkerToolsPanel.22', t.name)}
                />
              </label>
            </div>
          </div>
        ))}
        {tools.length === 0 && (
          <p className="px-2 py-1 text-xs text-muted-foreground">{$t('components.dashboard.sections.workers.worker-tools-panel.WorkerToolsPanel.23')}</p>
        )}
      </div>

      {patchMsg && (
        <span
          className={`flex items-center gap-1 text-xs ${
            patchMsg.kind === 'ok'
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-red-600 dark:text-red-400'
          }`}
        >
          {patchMsg.kind === 'ok' ? (
            <Check className="h-3 w-3" aria-hidden="true" />
          ) : (
            <AlertCircle className="h-3 w-3" aria-hidden="true" />
          )}
          {patchMsg.text}
        </span>
      )}
    </div>
  );
}
