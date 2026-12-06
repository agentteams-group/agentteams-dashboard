'use client';

// B7 worker Coding CLI panel (consumes #1360):
//   · probe / settings redaction / sentinel *** / async install polling / six scenario presets
//   · 404 → placeholder banner (neutral wording, no upstream change numbers exposed)
//   · 502 container unreachable / 503 not embedded → error banner
//   · 403 write rejected → whole panel read-only

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  CODING_CLI_IDS,
  CODING_CLI_PRESETS,
  isRedacted,
  localizedText,
  type CodingCliId,
  type CodingCliPreset,
  type CodingCliProbeItem,
  type InstallTask,
  type SettingsObject,
  type SettingsValue,
} from '@/lib/coding-cli-presets';
import type { WorkerRuntime } from '@/lib/agentteams-api';
import { WorkerQwenCodeBridgeCard } from './worker-qwen-code-bridge-card';
import { $t } from '@/lib/i18n';

type LoadState = 'loading' | 'ready' | 'unavailable' | 'error';

const CLI_LABEL: Record<CodingCliId, string> = {
  'qwen-code': 'Qwen Code',
  opencode: 'OpenCode',
  qoder: 'Qoder',
};

const SENTINEL = '***';
const POLL_MS = 1500;
const POLL_MAX_MS = 5 * 60 * 1000;

function httpDetail(status: number, body: { error?: string; message?: string } | null): string {
  if (status === 503) return $t('components.dashboard.sections.workers.worker-coding-cli-panel.httpDetail.1');
  if (status === 502) return $t('components.dashboard.sections.workers.worker-coding-cli-panel.httpDetail.2');
  if (typeof body?.message === 'string' && body.message) return body.message;
  if (typeof body?.error === 'string' && body.error) return body.error;
  return `HTTP ${status}`;
}

async function readError(res: Response): Promise<string> {
  let body: { error?: string; message?: string } | null = null;
  try {
    body = (await res.json()) as { error?: string; message?: string };
  } catch {
    // non-JSON
  }
  return httpDetail(res.status, body);
}

function ingestProbeItem(item: unknown, into: Map<string, CodingCliProbeItem>) {
  if (!item || typeof item !== 'object') return;
  const o = item as Record<string, unknown>;
  const auth = o.auth as { configured?: boolean } | undefined;
  const id = typeof o.id === 'string' ? o.id : typeof o.name === 'string' ? o.name : '';
  if (!id) return;
  into.set(id, {
    id: id as CodingCliId,
    installed: o.installed === true,
    version: typeof o.version === 'string' ? o.version : undefined,
    auth_configured:
      auth?.configured === true || o.auth_configured === true || o.authConfigured === true,
  });
}

function normalizeProbe(body: unknown): CodingCliProbeItem[] {
  const byId = new Map<string, CodingCliProbeItem>();
  if (Array.isArray(body)) {
    body.forEach((item) => ingestProbeItem(item, byId));
  } else if (body && typeof body === 'object') {
    const o = body as Record<string, unknown>;
    if (Array.isArray(o.clis)) o.clis.forEach((item) => ingestProbeItem(item, byId));
    else if (Array.isArray(o.items)) o.items.forEach((item) => ingestProbeItem(item, byId));
    else {
      for (const [k, v] of Object.entries(o)) {
        if (v && typeof v === 'object') ingestProbeItem({ id: k, ...(v as object) }, byId);
      }
    }
  }
  // Whitelist remap: unknown CLI ids are silently dropped; the panel shows only qwen-code / opencode / qoder.
  return CODING_CLI_IDS.map((id) => {
    const found = byId.get(id);
    return {
      id,
      installed: found?.installed === true,
      version: found?.version,
      auth_configured: found?.auth_configured === true,
    };
  });
}

function getModelName(settings: SettingsObject): string {
  const model = settings.model;
  if (typeof model === 'string') return model;
  if (model && typeof model === 'object' && !Array.isArray(model) && !isRedacted(model)) {
    const name = (model as SettingsObject).name;
    if (typeof name === 'string') return name;
  }
  return '';
}

/** QwenCode top-level voiceModel (voice/transcription model); any non-string counts as unset. */
function getVoiceModel(settings: SettingsObject): string {
  const value = settings.voiceModel;
  return typeof value === 'string' ? value : '';
}

function collectRedacted(
  obj: SettingsObject,
  path: string[] = [],
): Array<{ path: string[]; has_value: boolean }> {
  // Recurse only into plain objects; redacted keys inside arrays go to the JSON patch area.
  const out: Array<{ path: string[]; has_value: boolean }> = [];
  for (const [key, value] of Object.entries(obj)) {
    const next = [...path, key];
    if (isRedacted(value)) out.push({ path: next, has_value: value.has_value });
    else if (value && typeof value === 'object' && !Array.isArray(value)) {
      out.push(...collectRedacted(value as SettingsObject, next));
    }
  }
  return out;
}

function assignPath(target: SettingsObject, path: string[], value: SettingsValue) {
  let cursor = target;
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i];
    const child = cursor[key];
    if (!child || typeof child !== 'object' || Array.isArray(child) || isRedacted(child)) {
      cursor[key] = {};
    }
    cursor = cursor[key] as SettingsObject;
  }
  cursor[path[path.length - 1]] = value;
}

function mergePatch(target: SettingsObject, patch: SettingsObject) {
  for (const [key, value] of Object.entries(patch)) {
    const current = target[key];
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      !isRedacted(value) &&
      current &&
      typeof current === 'object' &&
      !Array.isArray(current) &&
      !isRedacted(current)
    ) {
      mergePatch(current as SettingsObject, value as SettingsObject);
    } else {
      target[key] = value;
    }
  }
}

function hasRedactedPlaceholder(value: SettingsValue): boolean {
  if (isRedacted(value)) return true;
  if (Array.isArray(value)) return value.some((item) => hasRedactedPlaceholder(item));
  if (value && typeof value === 'object') {
    return Object.values(value).some((item) => hasRedactedPlaceholder(item));
  }
  return false;
}

function previewJson(settings: SettingsObject): string {
  return JSON.stringify(
    settings,
    (_key, value) => {
      if (isRedacted(value)) return value.has_value ? '***' : null;
      return value;
    },
    2,
  );
}

export function WorkerCodingCliPanel({
  workerName,
  runtime,
  modelAliases = [],
  onChanged,
}: {
  workerName: string;
  /** Worker runtime: the "QwenPaw × QwenCode bridge" on the QwenCode card renders only for qwenpaw. */
  runtime?: WorkerRuntime;
  /** Model alias candidates (same source as Worker model editing; empty = pure free input). */
  modelAliases?: readonly string[];
  /** Notify the parent after the bridge module is installed/updated (drawer refreshes details). */
  onChanged?: () => void;
}) {
  const [state, setState] = useState<LoadState>('loading');
  const [items, setItems] = useState<CodingCliProbeItem[]>([]);
  const [loadError, setLoadError] = useState('');
  const [readOnly, setReadOnly] = useState(false);
  const [selected, setSelected] = useState<CodingCliId>('qwen-code');
  const [settings, setSettings] = useState<SettingsObject | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [modelName, setModelName] = useState('');
  const [voiceModel, setVoiceModel] = useState('');
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [versionTag, setVersionTag] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [appliedPreset, setAppliedPreset] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<CodingCliPreset | null>(null);
  const [jsonPatch, setJsonPatch] = useState('');
  const [uninstallTarget, setUninstallTarget] = useState<CodingCliId | null>(null);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelledRef = useRef(false);
  const settingsReqRef = useRef(0);

  const base = `/api/agentteams/workers/${encodeURIComponent(workerName)}/coding-cli`;

  const stopPoll = useCallback(() => {
    if (pollRef.current) {
      clearTimeout(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  useEffect(() => {
    cancelledRef.current = false;
    return () => {
      cancelledRef.current = true;
      stopPoll();
    };
  }, [stopPoll]);

  const load = useCallback(async () => {
    try {
      const res = await fetch(base, { cache: 'no-store' });
      if (cancelledRef.current) return;
      if (res.status === 404) {
        setState('unavailable');
        return;
      }
      if (!res.ok) {
        setLoadError(await readError(res));
        setState('error');
        return;
      }
      const json = (await res.json()) as unknown;
      setItems(normalizeProbe(json));
      setState('ready');
    } catch (err) {
      if (cancelledRef.current) return;
      setState('error');
      setLoadError(err instanceof Error ? err.message : $t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.1'));
    }
  }, [base]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const loadSettings = useCallback(
    async (cli: CodingCliId) => {
      const reqId = ++settingsReqRef.current;
      setSelected(cli);
      setSettingsOpen(true);
      setSettings(null);
      setModelName('');
      setVoiceModel('');
      setSecrets({});
      setJsonPatch('');
      try {
        const res = await fetch(`${base}/${encodeURIComponent(cli)}/settings`, { cache: 'no-store' });
        if (cancelledRef.current || reqId !== settingsReqRef.current) return;
        if (res.status === 404) {
          setState('unavailable');
          return;
        }
        if (res.status === 403) {
          setReadOnly(true);
          setSettingsOpen(false);
          setMsg({ kind: 'err', text: $t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.2') });
          return;
        }
        if (!res.ok) {
          const text = await readError(res);
          if (cancelledRef.current || reqId !== settingsReqRef.current) return;
          setSettingsOpen(false);
          setMsg({ kind: 'err', text });
          return;
        }
        const json = (await res.json()) as SettingsObject;
        if (cancelledRef.current || reqId !== settingsReqRef.current) return;
        const value = json && typeof json === 'object' ? json.settings ?? json : {};
        const config =
          value && typeof value === 'object' && !Array.isArray(value)
            ? (value as SettingsObject)
            : {};
        setSettings(config);
        setModelName(getModelName(config));
        setVoiceModel(getVoiceModel(config));
        setSecrets({});
      } catch (err) {
        if (cancelledRef.current || reqId !== settingsReqRef.current) return;
        setSettingsOpen(false);
        setMsg({ kind: 'err', text: err instanceof Error ? err.message : $t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.3') });
      }
    },
    [base],
  );

  const saveSettings = useCallback(async () => {
    if (!settings || busy || readOnly) return;
    const diff: SettingsObject = {};
    if (modelName !== getModelName(settings)) {
      assignPath(diff, ['model', 'name'], modelName);
    }
    // QwenCode voice model (top-level voiceModel): blank and never set → do not write to disk (the key
    // does not appear in the file); clearing an existing value → empty string = clear the override (controller settings PUT only
    // deep-merges and has no key deletion semantics, same as plugin 16.142).
    if (selected === 'qwen-code') {
      const currentVoice = getVoiceModel(settings);
      if (voiceModel.trim() === '') {
        if (currentVoice) assignPath(diff, ['voiceModel'], '');
      } else if (voiceModel !== currentVoice) {
        assignPath(diff, ['voiceModel'], voiceModel);
      }
    }
    for (const field of collectRedacted(settings)) {
      const key = field.path.join('.');
      const typed = (secrets[key] ?? '').trim();
      if (typed) assignPath(diff, field.path, typed);
      else if (field.has_value) assignPath(diff, field.path, SENTINEL);
    }
    const patchText = jsonPatch.trim();
    if (patchText) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(patchText) as unknown;
      } catch {
        setMsg({ kind: 'err', text: $t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.4') });
        return;
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setMsg({ kind: 'err', text: $t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.5') });
        return;
      }
      if (hasRedactedPlaceholder(parsed as SettingsObject)) {
        setMsg({ kind: 'err', text: $t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.6') });
        return;
      }
      mergePatch(diff, parsed as SettingsObject);
    }
    if (Object.keys(diff).length === 0) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`${base}/${encodeURIComponent(selected)}/settings`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(diff),
      });
      if (res.status === 403) {
        setReadOnly(true);
        setMsg({ kind: 'err', text: $t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.7') });
        return;
      }
      if (!res.ok) {
        setMsg({ kind: 'err', text: await readError(res) });
        return;
      }
      setMsg({ kind: 'ok', text: $t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.8') });
      await loadSettings(selected);
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : $t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.9') });
    } finally {
      setBusy(false);
    }
  }, [base, busy, jsonPatch, loadSettings, modelName, readOnly, secrets, selected, settings, voiceModel]);

  const pollTask = useCallback(
    async (cli: CodingCliId, taskId: string) => {
      const tick = async (): Promise<'stop' | 'continue'> => {
        if (cancelledRef.current) return 'stop';
        try {
          const res = await fetch(
            `${base}/${encodeURIComponent(cli)}/install/${encodeURIComponent(taskId)}`,
            { cache: 'no-store' },
          );
          if (cancelledRef.current) return 'stop';
          if (!res.ok) {
            setMsg({ kind: 'err', text: await readError(res) });
            return 'stop';
          }
          const task = (await res.json()) as InstallTask;
          if (cancelledRef.current) return 'stop';
          const state = task.state ?? task.status;
          if (state === 'done') {
            setMsg({ kind: 'ok', text: $t('components.dashboard.sections.workers.worker-coding-cli-panel.tick.1', CLI_LABEL[cli]) });
            await load();
            return 'stop';
          }
          if (state === 'failed') {
            const stderr = task.stderr_tail ?? task.stderr;
            const extra =
              typeof stderr === 'string' && stderr
                ? stderr
                : typeof task.exit_code === 'number'
                  ? $t('components.dashboard.sections.workers.worker-coding-cli-panel.tick.2', task.exit_code)
                  : $t('components.dashboard.sections.workers.worker-coding-cli-panel.tick.3');
            setMsg({ kind: 'err', text: extra });
            return 'stop';
          }
          return 'continue';
        } catch (err) {
          if (cancelledRef.current) return 'stop';
          setMsg({ kind: 'err', text: err instanceof Error ? err.message : $t('components.dashboard.sections.workers.worker-coding-cli-panel.tick.4') });
          return 'stop';
        }
      };
      if ((await tick()) === 'stop') {
        setBusy(false);
        return;
      }
      const started = Date.now();
      stopPoll();
      const schedule = () => {
        pollRef.current = setTimeout(() => {
          void (async () => {
            if (cancelledRef.current) {
              setBusy(false);
              return;
            }
            if (Date.now() - started > POLL_MAX_MS) {
              stopPoll();
              setBusy(false);
              setMsg({ kind: 'err', text: $t('components.dashboard.sections.workers.worker-coding-cli-panel.schedule.1') });
              return;
            }
            const result = await tick();
            if (result === 'stop') {
              setBusy(false);
              return;
            }
            schedule();
          })();
        }, POLL_MS);
      };
      schedule();
    },
    [base, load, stopPoll],
  );

  const runInstall = useCallback(
    async (cli: CodingCliId, action: 'install' | 'uninstall') => {
      if (busy || readOnly) return;
      setSelected(cli);
      setBusy(true);
      setMsg(null);
      try {
        const body: { action: 'install' | 'uninstall'; version?: string } = { action };
        const tag = versionTag.trim();
        if (action === 'install' && tag) body.version = tag;
        const res = await fetch(`${base}/${encodeURIComponent(cli)}/install`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (res.status === 403) {
          setReadOnly(true);
          setBusy(false);
          setMsg({ kind: 'err', text: $t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.10') });
          return;
        }
        if (res.status === 409) {
          setBusy(false);
          setMsg({ kind: 'err', text: $t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.11') });
          return;
        }
        if (res.status !== 202) {
          setBusy(false);
          setMsg({ kind: 'err', text: await readError(res) });
          return;
        }
        const accepted = (await res.json()) as { task_id?: string };
        if (!accepted.task_id) {
          setBusy(false);
          setMsg({ kind: 'err', text: $t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.12') });
          return;
        }
        await pollTask(cli, accepted.task_id);
      } catch (err) {
        setBusy(false);
        setMsg({ kind: 'err', text: err instanceof Error ? err.message : $t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.13') });
      }
    },
    [base, busy, pollTask, readOnly, versionTag],
  );

  const applyPreset = useCallback(
    async (preset: CodingCliPreset) => {
      if (busy || readOnly) return;
      const patch = preset.settings_patch ?? {};
      if (Object.keys(patch).length === 0) {
        setAppliedPreset(preset.id);
        setSuggestion(preset);
        setMsg({ kind: 'ok', text: $t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.14', localizedText(preset.name)) });
        return;
      }
      setBusy(true);
      setMsg(null);
      try {
        const res = await fetch(`${base}/${encodeURIComponent(selected)}/settings`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(patch),
        });
        if (res.status === 403) {
          setReadOnly(true);
          setMsg({ kind: 'err', text: $t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.15') });
          return;
        }
        if (!res.ok) {
          setMsg({ kind: 'err', text: await readError(res) });
          return;
        }
        setAppliedPreset(preset.id);
        setSuggestion(preset);
        setMsg({ kind: 'ok', text: $t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.16', localizedText(preset.name)) });
        if (settingsOpen) await loadSettings(selected);
      } catch (err) {
        setMsg({ kind: 'err', text: err instanceof Error ? err.message : $t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.17') });
      } finally {
        setBusy(false);
      }
    },
    [base, busy, loadSettings, readOnly, selected, settingsOpen],
  );

  if (state === 'loading') {
    return (
      <div className="flex items-center gap-2 pt-2 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        {$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.18')}
      </div>
    );
  }

  if (state === 'unavailable') {
    return (
      <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.19')}</span>
      </div>
    );
  }

  if (state === 'error') {
    return (
      <div className="flex items-center gap-2 rounded-md border border-red-300 bg-red-50 p-2.5 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="flex-1">{$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.20', loadError)}</span>
        <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => void load()}>
          <RefreshCw className="mr-1 h-3 w-3" aria-hidden="true" />
          {$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.21')}
        </Button>
      </div>
    );
  }

  const redacted = settings ? collectRedacted(settings) : [];
  const selectedInstalled = items.some((cli) => cli.id === selected && cli.installed);

  return (
    <div className="space-y-2 pt-2">
      <div className="flex items-center justify-between">
        <p className="text-muted-foreground">{$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.22')}</p>
        <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => void load()}>
          <RefreshCw className="mr-1 h-3 w-3" aria-hidden="true" />
          {$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.23')}
        </Button>
      </div>

      {readOnly && (
        <p className="text-xs text-amber-700 dark:text-amber-300">{$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.24')}</p>
      )}

      <div className="space-y-1.5">
        {items.map((cli) => (
          <div
            key={cli.id}
            className={`rounded-md border px-2 py-1.5 ${
              selected === cli.id ? 'border-primary/60' : 'border-border/60'
            }`}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                className="font-mono text-xs"
                aria-label={$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.25', CLI_LABEL[cli.id])}
                aria-pressed={selected === cli.id}
                onClick={() => {
                  settingsReqRef.current += 1;
                  setSelected(cli.id);
                  setSettingsOpen(false);
                  setSettings(null);
                  setJsonPatch('');
                }}
              >
                {CLI_LABEL[cli.id]}
              </button>
              <Badge variant="secondary" className="h-4 px-1 text-xs">
                {cli.installed ? cli.version || $t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.26') : $t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.27')}
              </Badge>
              {cli.auth_configured && (
                <Badge variant="secondary" className="h-4 px-1 text-xs">
                  {$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.28')}
                </Badge>
              )}
              {cli.auth_configured && !cli.installed && (
                <span className="text-xs text-amber-700 dark:text-amber-300">
                  {$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.29')}
                </span>
              )}
              <span className="ml-auto flex items-center gap-1">
                {cli.installed ? (
                  <>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-xs"
                      disabled={busy || readOnly}
                      aria-label={$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.30', CLI_LABEL[cli.id])}
                      onClick={() => void loadSettings(cli.id)}
                    >
                      {$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.31')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-xs"
                      disabled={busy || readOnly}
                      aria-label={$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.32', CLI_LABEL[cli.id])}
                      onClick={() => setUninstallTarget(cli.id)}
                    >
                      {$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.33')}
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-xs"
                    disabled={busy || readOnly}
                    aria-label={$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.34', CLI_LABEL[cli.id])}
                    onClick={() => void runInstall(cli.id, 'install')}
                  >
                    {$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.35')}
                  </Button>
                )}
              </span>
            </div>
          </div>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <span className="text-xs text-muted-foreground">{$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.36')}</span>
        <Input
          value={versionTag}
          onChange={(e) => setVersionTag(e.target.value)}
          className="h-7 max-w-[10rem] text-xs"
          placeholder={$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.37')}
          disabled={readOnly}
        />
      </div>

      {/* After the QwenCode card is expanded, before settings: QwenPaw × QwenCode bridge install/update */}
      {selected === 'qwen-code' && (
        <WorkerQwenCodeBridgeCard
          workerName={workerName}
          runtime={runtime}
          onChanged={onChanged}
        />
      )}

      {settingsOpen && !settings && (
        <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.38')}</p>
      )}

      {settingsOpen && settings && (
        <div className="space-y-1.5 rounded-md border border-border/60 p-2">
          <p className="text-xs text-muted-foreground">{CLI_LABEL[selected]} settings</p>
          <label className="block text-xs text-muted-foreground">
            {$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.39')}
            <Combobox
              value={modelName}
              options={modelAliases}
              onChange={setModelName}
              placeholder={$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.40')}
              ariaLabel={$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.41')}
              className="mt-0.5"
              disabled={readOnly}
            />
          </label>
          {/* Voice: QwenCode-only top-level voiceModel (matches plugin 16.142).
           * Separate group card, not mixed with model/key; touch target h-11 (44px), narrow screens
           * min-w-0 + w-full without horizontal overflow, light/dark via theme tokens. */}
          {selected === 'qwen-code' && (
            <div className="min-w-0 space-y-1 rounded-md border border-border/60 bg-muted/20 p-2">
              <p className="text-xs font-medium">{$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.42')}</p>
              <p className="text-xs text-muted-foreground">
                {$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.43')}
              </p>
              <label className="block min-w-0 text-xs text-muted-foreground">
                {$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.44')}
                <Input
                  value={voiceModel}
                  onChange={(e) => setVoiceModel(e.target.value)}
                  className="mt-0.5 h-11 w-full min-w-0 text-sm"
                  placeholder={$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.45')}
                  aria-label={$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.46')}
                  disabled={readOnly}
                />
              </label>
            </div>
          )}
          {redacted.map((field) => {
            const key = field.path.join('.');
            return (
              <label key={key} className="block text-xs text-muted-foreground">
                {key}
                {field.has_value ? $t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.47') : ''}
                <Input
                  type="password"
                  value={secrets[key] ?? ''}
                  onChange={(e) => setSecrets((prev) => ({ ...prev, [key]: e.target.value }))}
                  className="mt-0.5 h-7 text-xs"
                  placeholder={field.has_value ? $t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.48') : ''}
                  disabled={readOnly}
                />
              </label>
            );
          })}
          <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.49')}</p>
          <pre
            className="max-h-40 overflow-auto rounded bg-muted/40 p-2 font-mono text-xs"
            aria-label={$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.50')}
          >
            {previewJson(settings)}
          </pre>
          <label className="block text-xs text-muted-foreground">
            {$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.51')}
            <Textarea
              value={jsonPatch}
              onChange={(e) => setJsonPatch(e.target.value)}
              className="mt-0.5 min-h-16 font-mono text-xs"
              placeholder='{"mcp":{"enabled":true}}'
              disabled={readOnly}
            />
          </label>
          <Button
            size="sm"
            className="h-7 text-xs"
            disabled={busy || readOnly}
            onClick={() => void saveSettings()}
          >
            {$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.52')}
          </Button>
        </div>
      )}

      <div className="space-y-1">
        <p className="text-xs text-muted-foreground">
          {$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.53', CLI_LABEL[selected])}
        </p>
        {!selectedInstalled && (
          <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.54')}</p>
        )}
        <div className="flex flex-wrap gap-1">
          {CODING_CLI_PRESETS.map((preset) => (
            <Button
              key={preset.id}
              variant={appliedPreset === preset.id ? 'default' : 'outline'}
              size="sm"
              className="h-6 px-2 text-xs"
              disabled={busy || readOnly || !selectedInstalled}
              onClick={() => void applyPreset(preset)}
            >
              {localizedText(preset.name)}
            </Button>
          ))}
        </div>
      </div>

      {suggestion && (
        <div className="space-y-1 rounded-md border border-border/60 p-2 text-xs">
          <p className="text-muted-foreground">{$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.55')}</p>
          {suggestion.toolchain.shared_volume && (
            <p>{$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.56', suggestion.toolchain.shared_volume)}</p>
          )}
          {suggestion.toolchain.install && (
            <p>{$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.57', localizedText(suggestion.toolchain.install))}</p>
          )}
          {suggestion.toolchain.env && Object.keys(suggestion.toolchain.env).length > 0 && (
            <p>{$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.58', Object.keys(suggestion.toolchain.env).join(', '))}</p>
          )}
          {suggestion.toolchain.note && (
            <p>{$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.59', localizedText(suggestion.toolchain.note))}</p>
          )}
          {suggestion.mcp.suggested.length > 0 && (
            <p>{$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.61', suggestion.mcp.suggested.join($t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.60')))}</p>
          )}
          {suggestion.artifacts?.note && <p>{$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.62', suggestion.artifacts.note)}</p>}
          {suggestion.arch_note && (
            <p>{$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.63', localizedText(suggestion.arch_note))}</p>
          )}
        </div>
      )}

      {msg && (
        <span
          className={`flex items-center gap-1 text-xs ${
            msg.kind === 'ok'
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-red-600 dark:text-red-400'
          }`}
        >
          {msg.kind === 'ok' ? (
            <Check className="h-3 w-3" aria-hidden="true" />
          ) : (
            <AlertCircle className="h-3 w-3" aria-hidden="true" />
          )}
          {msg.text}
        </span>
      )}

      <AlertDialog
        open={uninstallTarget !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setUninstallTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.64')}</AlertDialogTitle>
            <AlertDialogDescription>
              {$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.65', uninstallTarget ? CLI_LABEL[uninstallTarget] : '')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.66')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={() => {
                if (!uninstallTarget) return;
                const cli = uninstallTarget;
                setUninstallTarget(null);
                void runInstall(cli, 'uninstall');
              }}
            >
              {$t('components.dashboard.sections.workers.worker-coding-cli-panel.WorkerCodingCliPanel.67')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
