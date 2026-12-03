'use client';

// B4 worker channel matrix (consumes the merged #1219 68800348 + #1269 e75da919, 10 endpoints;
// route layer in api/agentteams/workers/[name]/channels/[...rest]/route.ts).
// Authoritative sources for contract shapes (read from the merged versions):
//   - AgentTeams docs/design/worker-channels-api.md (10 routes/permission table/PUT semantics/version gate)
//   - QwenPaw server: config.py route shapes + pydantic models + conflict.py
//   - QwenPaw console render layer (Control/Channels: builtin channel forms are hardcoded per channel,
//     /schemas covers plugin channels only; conflict-check precheck before save is gated on enabled)
//   GET /channels → Record<channel, config+isBuiltin> (credentials not redacted; isBuiltin=API metadata, must be stripped before PUT)
//   GET /types → string[]; GET /schemas → plugin-registered channels only (builtins have no config_fields → use templates)
//   PUT /{channel} → body=full channel config → 200 + header X-AgentTeams-MinIO-Persisted (true/false/skipped)
//   GET /{channel}/health → {channel, status: healthy|unhealthy|disabled, detail}
//   GET /{channel}/qrcode → {qrcode_img: base64PNG, poll_token}；status?token= → {status, credentials}
//     (the scan button shows only for the five QRCODE_AUTH_HANDLERS channels wechat/wecom/dingtalk/feishu/qq)
//   POST /{channel}/restart → {channel, status: restarted, detail}
//   POST /{channel}/conflict-check → {conflict, agents:[{agent_id,agent_name}]} (2.2.x only;
//     2.0.x workers answer 404 themselves = version gate, passed through as is → precheck failure doesn't block saving, same semantics as console)
// builtin channel forms = lib/channel-field-templates.ts (single data table + generic renderer, field set = pydantic as source of truth).
// Degradation: Controller lacks the endpoint / qwenpaw lacks the channel router → 404 → placeholder banner (dual-source version gate).

import { NativeSelect } from '@/components/ui/native-select';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Loader2,
  QrCode,
  RefreshCw,
  RotateCw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  buildChannelFields,
  IS_BUILTIN_KEY,
  type ChannelFieldSpec,
} from '@/lib/channel-field-templates';
import { $t } from '@/lib/i18n';

type LocalizedText = string | Record<string, string>;

function localize(t: LocalizedText | undefined): string {
  if (t == null) return '';
  if (typeof t === 'string') return t;
  return t.zh ?? t['zh-CN'] ?? t.en ?? t['en-US'] ?? Object.values(t)[0] ?? '';
}

interface ChannelField {
  name: string;
  label?: LocalizedText;
  type: ChannelFieldSpec['type'];
  required?: boolean;
  placeholder?: LocalizedText;
  help?: LocalizedText;
  options?: string[];
}

interface ChannelSchema {
  label: string;
  description: string;
  config_fields: ChannelField[];
}

type ChannelsMap = Record<string, Record<string, unknown>>;
type HealthInfo = { channel: string; status: 'healthy' | 'unhealthy' | 'disabled'; detail?: string };
type ConflictAgent = { agent_id: string; agent_name: string };

type LoadState = 'loading' | 'ready' | 'unavailable' | 'error';

interface QrState {
  channel: string;
  img: string;
  token: string;
  status: 'waiting' | 'success' | 'fail' | 'expired';
  credentials: Record<string, string>;
}

const base = (workerName: string) => `/api/agentteams/workers/${encodeURIComponent(workerName)}/channels`;

// QR login exists only for these 5 channels (read from QwenPaw QRCODE_AUTH_HANDLERS,
// qrcode_auth_handler.py:826; other channels have no handler → the qrcode endpoint always 404s)
const QR_CHANNELS = new Set(['wechat', 'wecom', 'dingtalk', 'feishu', 'qq']);

export function WorkerChannelsPanel({ workerName }: { workerName: string }) {
  const [state, setState] = useState<LoadState>('loading');
  const [loadError, setLoadError] = useState('');
  const [channels, setChannels] = useState<ChannelsMap>({});
  const [types, setTypes] = useState<string[]>([]);
  const [schemas, setSchemas] = useState<Record<string, ChannelSchema>>({});
  const [health, setHealth] = useState<Record<string, HealthInfo>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [saveMsg, setSaveMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [qr, setQr] = useState<QrState | null>(null);
  const [qrError, setQrError] = useState('');
  const [conflictPrompt, setConflictPrompt] = useState<{
    channel: string;
    agents: ConflictAgent[];
    payload: Record<string, unknown>;
  } | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Used to refresh health inside callbacks (avoids stale closure values). The ref is written in an effect (no ref writes during render).
  const channelsRef = useRef(channels);
  useEffect(() => {
    channelsRef.current = channels;
  }, [channels]);

  const stopPoll = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  useEffect(() => stopPoll, [stopPoll]);

  const loadHealth = useCallback(async (map: ChannelsMap) => {
    const next: Record<string, HealthInfo> = {};
    await Promise.all(
      Object.keys(map)
        .filter((ch) => map[ch]?.enabled === true)
        .map(async (ch) => {
          try {
            const res = await fetch(`${base(workerName)}/${encodeURIComponent(ch)}/health`, { cache: 'no-store' });
            if (res.ok) next[ch] = (await res.json()) as HealthInfo;
          } catch {
            // A single channel's health failure doesn't block the list
          }
        }),
    );
    setHealth(next);
  }, [workerName]);

  const load = useCallback(async () => {
    try {
      const [resCh, resTypes, resSchemas] = await Promise.all([
        fetch(base(workerName), { cache: 'no-store' }),
        fetch(`${base(workerName)}/types`, { cache: 'no-store' }),
        fetch(`${base(workerName)}/schemas`, { cache: 'no-store' }),
      ]);
      if (resCh.status === 404 || resTypes.status === 404 || resSchemas.status === 404) {
        setState('unavailable');
        return;
      }
      if (!resCh.ok || !resTypes.ok || !resSchemas.ok) {
        throw new Error(`HTTP ${[resCh, resTypes, resSchemas].map((r) => r.status).join('/')}`);
      }
      const map = (await resCh.json()) as ChannelsMap;
      const ts = (await resTypes.json()) as string[];
      const sc = (await resSchemas.json()) as Record<string, ChannelSchema>;
      setChannels(map);
      setTypes(ts);
      setSchemas(sc);
      setState('ready');
      void loadHealth(map);
    } catch (err) {
      setState('error');
      setLoadError(err instanceof Error ? err.message : $t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.1'));
    }
  }, [workerName, loadHealth]);

  // Delay by one macrotask (same as B5: avoids entering load's setState chain in the effect's synchronous phase)
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  // ── Edit/save ───────────────────────────────────────────────────
  // Two paths for form fields: /schemas has the channel (plugin channel) → schema-driven;
  // otherwise (builtin channel, server has no config_fields) → template table (channel-field-templates).
  const fieldsFor = useCallback(
    (ch: string): ChannelField[] => {
      const schema = schemas[ch];
      if (schema?.config_fields?.length) return schema.config_fields;
      return buildChannelFields(ch, channels[ch]).map((f) => ({
        ...f,
        label: f.name as LocalizedText,
      }));
    },
    [channels, schemas],
  );

  const openEdit = useCallback(
    (ch: string) => {
      setSaveMsg(null);
      setConflictPrompt(null);
      const cur = { ...(channels[ch] ?? {}) };
      delete cur[IS_BUILTIN_KEY]; // API metadata, not included in the PUT body (same stripping as console)
      setDraft(cur);
      setEditing(ch);
    },
    [channels],
  );

  const setField = useCallback((name: string, value: unknown) => {
    setDraft((d) => ({ ...d, [name]: value }));
  }, []);

  const doPut = useCallback(
    async (payload: Record<string, unknown>) => {
      if (!editing) return;
      setSaving(true);
      setSaveMsg(null);
      try {
        const res = await fetch(`${base(workerName)}/${encodeURIComponent(editing)}`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          let detail = `HTTP ${res.status}`;
          try {
            const body = (await res.json()) as { detail?: string; error?: string; message?: string };
            if (typeof body.detail === 'string' && body.detail) detail = body.detail;
            else if (typeof body.message === 'string' && body.message) detail = body.message;
            else if (typeof body.error === 'string' && body.error) detail = body.error;
          } catch {
            // non-JSON
          }
          setSaveMsg({ kind: 'err', text: $t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.2', detail) });
          return;
        }
        const persisted = res.headers.get('x-agentteams-minio-persisted') ?? 'skipped';
        // Readback verification (same as the plugin): GET after save and compare each key of the sent payload
        // (only sent keys are compared — the server fills defaults for unsent fields, so a full comparison would give false mismatches)
        let readbackNote = '';
        try {
          const rb = await fetch(`${base(workerName)}/${encodeURIComponent(editing)}`, { cache: 'no-store' });
          if (rb.ok) {
            const got = (await rb.json()) as Record<string, unknown>;
            const mismatch = Object.keys(payload).filter(
              (f) => String(payload[f] ?? '') !== String(got[f] ?? ''),
            );
            readbackNote = mismatch.length > 0 ? $t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.3', mismatch.join(', ')) : $t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.4');
          }
        } catch {
          readbackNote = $t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.5');
        }
        const persistNote =
          persisted === 'true' ? $t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.6') : persisted === 'false' ? $t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.7') : $t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.8');
        setSaveMsg({ kind: 'ok', text: $t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.9', readbackNote, persistNote) });
        setChannels((prev) => ({ ...prev, [editing]: { ...prev[editing], ...payload } }));
        setEditing(null);
        void loadHealth({ ...channelsRef.current, [editing]: { ...channelsRef.current[editing], ...payload } });
      } catch (err) {
        setSaveMsg({ kind: 'err', text: err instanceof Error ? err.message : $t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.10') });
      } finally {
        setSaving(false);
      }
    },
    [editing, loadHealth, workerName],
  );

  const handleSave = useCallback(async () => {
    if (!editing || saving) return;
    const payload: Record<string, unknown> = { ...draft };
    delete payload[IS_BUILTIN_KEY];
    // Saving the console channel forces enabled (mirrors console keepConsoleEnabled —
    // prevents turning off the worker's own console channel)
    if (editing === 'console') payload.enabled = true;
    // conflict-check precheck (mirrors console handleSubmit: only checked when enabled;
    // 2.0.x workers lack this route → upstream 404 passthrough = version gate → warn and continue, don't block saving)
    if (payload.enabled === true) {
      try {
        const c = await fetch(`${base(workerName)}/${encodeURIComponent(editing)}/conflict-check`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (c.ok) {
          const body = (await c.json()) as { conflict?: boolean; agents?: ConflictAgent[] };
          if (body.conflict && (body.agents?.length ?? 0) > 0) {
            setConflictPrompt({ channel: editing, agents: body.agents as ConflictAgent[], payload });
            return;
          }
        } else {
          console.warn(`conflict-check unavailable (HTTP ${c.status}); saving without preflight`);
        }
      } catch (err) {
        console.warn('conflict-check failed; saving without preflight', err);
      }
    }
    void doPut(payload);
  }, [draft, doPut, editing, saving, workerName]);

  const confirmConflictSave = useCallback(() => {
    if (!conflictPrompt) return;
    const { payload } = conflictPrompt;
    setConflictPrompt(null);
    void doPut(payload);
  }, [conflictPrompt, doPut]);

  // ── restart ────────────────────────────────────────────────────
  const [restartMsg, setRestartMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const handleRestart = useCallback(
    async (ch: string) => {
      setRestartMsg(null);
      try {
        const res = await fetch(`${base(workerName)}/${encodeURIComponent(ch)}/restart`, { method: 'POST' });
        if (!res.ok) {
          setRestartMsg({ kind: 'err', text: $t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.11', res.status) });
          return;
        }
        const body = (await res.json().catch(() => null)) as { status?: string; detail?: string } | null;
        setRestartMsg({ kind: 'ok', text: $t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.12', body?.status ?? 'restarted') });
        void loadHealth(channelsRef.current);
      } catch (err) {
        setRestartMsg({ kind: 'err', text: err instanceof Error ? err.message : $t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.13') });
      }
    },
    [loadHealth, workerName],
  );

  // ── QR code login (wechat/dingtalk scan flow) ─────────────────
  const handleQrcode = useCallback(async (ch: string) => {
    stopPoll();
    setQr(null);
    setQrError('');
    try {
      const res = await fetch(`${base(workerName)}/${encodeURIComponent(ch)}/qrcode`, { cache: 'no-store' });
      if (res.status === 404) {
        setQrError($t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.14'));
        return;
      }
      if (!res.ok) {
        setQrError($t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.15', res.status));
        return;
      }
      const body = (await res.json()) as { qrcode_img: string; poll_token: string };
      setQr({ channel: ch, img: body.qrcode_img, token: body.poll_token, status: 'waiting', credentials: {} });
      pollRef.current = setInterval(async () => {
        try {
          const s = await fetch(
            `${base(workerName)}/${encodeURIComponent(ch)}/qrcode/status?token=${encodeURIComponent(body.poll_token)}`,
            { cache: 'no-store' },
          );
          if (!s.ok) return;
          const st = (await s.json()) as { status: QrState['status']; credentials: Record<string, string> };
          setQr((prev) => (prev ? { ...prev, status: st.status, credentials: st.credentials ?? {} } : prev));
          if (st.status !== 'waiting') stopPoll();
        } catch {
          // Ignore a single poll failure
        }
      }, 2000);
    } catch (err) {
      setQrError(err instanceof Error ? err.message : $t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.16'));
    }
  }, [stopPoll, workerName]);

  const writeBackCredentials = useCallback(async () => {
    if (!qr || qr.status !== 'success') return;
    const current = { ...(channelsRef.current[qr.channel] ?? {}) };
    delete current[IS_BUILTIN_KEY];
    const merged = { ...current, ...qr.credentials };
    try {
      const res = await fetch(`${base(workerName)}/${encodeURIComponent(qr.channel)}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(merged),
      });
      if (!res.ok) {
        setQrError($t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.17', res.status));
        return;
      }
      setChannels((prev) => ({ ...prev, [qr.channel]: merged }));
      setQr(null);
      setSaveMsg({ kind: 'ok', text: $t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.18') });
    } catch (err) {
      setQrError(err instanceof Error ? err.message : $t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.19'));
    }
  }, [qr, workerName]);

  // ── Render ────────────────────────────────────────────────────
  if (state === 'loading') {
    return (
      <div className="flex items-center gap-2 pt-2 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        {$t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.20')}
      </div>
    );
  }

  if (state === 'unavailable') {
    return (
      <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{$t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.21')}</span>
      </div>
    );
  }

  if (state === 'error') {
    return (
      <div className="flex items-center gap-2 rounded-md border border-red-300 bg-red-50 p-2.5 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="flex-1">{$t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.22', loadError)}</span>
        <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => void load()}>
          <RefreshCw className="mr-1 h-3 w-3" aria-hidden="true" />
          {$t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.23')}
        </Button>
      </div>
    );
  }

  const ordered = types.length > 0
    ? types
    : Object.keys(schemas).concat(Object.keys(channels).filter((c) => !schemas[c]));

  return (
    <div className="space-y-2 pt-2">
      <p className="text-muted-foreground">{$t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.24')}</p>

      <div className="space-y-1">
        {ordered.map((ch) => {
          const cfg = channels[ch] ?? {};
          const schema = schemas[ch];
          const h = health[ch];
          const isEditing = editing === ch;
          const fields = isEditing ? fieldsFor(ch) : [];
          return (
            <div key={ch} className="rounded-md border border-border/60">
              <div className="flex items-center gap-2 px-2 py-1.5">
                <button
                  type="button"
                  className="flex items-center gap-1.5 text-xs hover:underline"
                  onClick={() => {
                    setSaveMsg(null);
                    setRestartMsg(null);
                    if (isEditing) setEditing(null);
                    else openEdit(ch);
                  }}
                >
                  {isEditing ? <ChevronDown className="h-3 w-3" aria-hidden="true" /> : <ChevronRight className="h-3 w-3" aria-hidden="true" />}
                  <span className="font-medium">{schema?.label || ch}</span>
                </button>
                <span className="text-xs text-muted-foreground">{ch}</span>
                <HealthDot info={h} enabled={cfg.enabled === true} />
                <div className="ml-auto flex items-center gap-1">
                  {QR_CHANNELS.has(ch) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 px-1.5 text-xs"
                      onClick={() => void handleQrcode(ch)}
                    >
                      <QrCode className="mr-1 h-3 w-3" aria-hidden="true" />
                      {$t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.25')}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 px-1.5 text-xs"
                    onClick={() => void handleRestart(ch)}
                  >
                    <RotateCw className="mr-1 h-3 w-3" aria-hidden="true" />
                    {$t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.26')}
                  </Button>
                </div>
              </div>
              {isEditing && (
                <div className="space-y-2 border-t border-border/60 p-2">
                  {fields.map((f) => (
                    <label key={f.name} className="block space-y-0.5">
                      <span className="text-xs text-muted-foreground">
                        {localize(f.label) || f.name}
                        {f.required ? ' *' : ''}
                      </span>
                      <FieldControl field={f} value={draft[f.name]} onChange={(v) => setField(f.name, v)} />
                      {f.help ? <span className="block text-xs text-muted-foreground">{localize(f.help)}</span> : null}
                    </label>
                  ))}
                  {conflictPrompt && conflictPrompt.channel === ch && (
                    <div className="space-y-1.5 rounded-md border border-red-300 bg-red-50 p-2 dark:border-red-800 dark:bg-red-950/40">
                      <p className="text-xs text-red-700 dark:text-red-300">
                        {$t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.28', conflictPrompt.agents
                          .map((a) => (a.agent_name && a.agent_name !== a.agent_id ? `${a.agent_name} (${a.agent_id})` : a.agent_id))
                          .join($t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.27')))}
                      </p>
                      <div className="flex items-center gap-2">
                        <Button variant="destructive" size="sm" className="h-7 text-xs" onClick={confirmConflictSave}>
                          {$t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.29')}
                        </Button>
                        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setConflictPrompt(null)}>
                          {$t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.30')}
                        </Button>
                      </div>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <Button size="sm" className="h-7 text-xs" disabled={saving} onClick={() => void handleSave()}>
                      {saving ? <Loader2 className="mr-1 h-3 w-3 animate-spin" aria-hidden="true" /> : <Check className="mr-1 h-3 w-3" aria-hidden="true" />}
                      {$t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.31')}
                    </Button>
                    <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setEditing(null)}>
                      {$t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.32')}
                    </Button>
                  </div>
                </div>
              )}
              {/* QR block rendered at row level (the "scan" button is in the row header and must be visible even when editing isn't expanded) */}
              {qr && qr.channel === ch && (
                <div className="space-y-1 border-t border-border/60 p-2">
                  <img
                    src={`data:image/png;base64,${qr.img}`}
                    alt={$t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.33', ch)}
                    className="h-40 w-40"
                  />
                  <p className="text-xs text-muted-foreground">
                    {qr.status === 'waiting' && $t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.34')}
                    {qr.status === 'success' && $t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.35')}
                    {qr.status === 'fail' && $t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.36')}
                    {qr.status === 'expired' && $t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.37')}
                  </p>
                  {qr.status === 'success' && (
                    <Button size="sm" className="h-7 text-xs" onClick={() => void writeBackCredentials()}>
                      {$t('components.dashboard.sections.workers.worker-channels-panel.WorkerChannelsPanel.38')}
                    </Button>
                  )}
                </div>
              )}
              {qrError && <MsgLine msg={{ kind: 'err', text: qrError }} />}
            </div>
          );
        })}
      </div>

      {/* Message panel rendered at panel level (singleton, below the list — still visible after the edit area closes) */}
      {saveMsg && <MsgLine msg={saveMsg} />}
      {restartMsg && <MsgLine msg={restartMsg} />}
    </div>
  );
}

function HealthDot({ info, enabled }: { info?: HealthInfo; enabled: boolean }) {
  if (!enabled) return <span className="text-xs text-muted-foreground">{$t('components.dashboard.sections.workers.worker-channels-panel.HealthDot.1')}</span>;
  const cls =
    info?.status === 'healthy'
      ? 'bg-emerald-500'
      : info?.status === 'unhealthy'
        ? 'bg-red-500'
        : info?.status === 'disabled'
          ? 'bg-muted-foreground/40'
          : 'bg-amber-400';
  return (
    <span
      title={info?.detail || info?.status || $t('components.dashboard.sections.workers.worker-channels-panel.HealthDot.2')}
      className={`inline-block h-2 w-2 rounded-full ${cls}`}
      aria-label={info?.status || 'checking'}
    />
  );
}

function MsgLine({ msg }: { msg: { kind: 'ok' | 'err'; text: string } }) {
  return (
    <p
      className={`flex items-start gap-1 text-xs ${
        msg.kind === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
      }`}
    >
      {msg.kind === 'ok' ? <Check className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" /> : <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />}
      <span>{msg.text}</span>
    </p>
  );
}

function FieldControl({
  field,
  value,
  onChange,
}: {
  field: ChannelField;
  value: unknown;
  onChange: (_v: unknown) => void;
}) {
  if (field.type === 'switch') {
    return (
      <input
        type="checkbox"
        className="h-4 w-4"
        checked={value === true}
        onChange={(e) => onChange(e.target.checked)}
      />
    );
  }
  if (field.type === 'select') {
    return (
      <NativeSelect
        className="h-8 w-full rounded-md border bg-transparent px-2 text-xs"
        value={String(value ?? '')}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{$t('components.dashboard.sections.workers.worker-channels-panel.FieldControl.1')}</option>
        {(field.options ?? []).map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </NativeSelect>
    );
  }
  if (field.type === 'list') {
    return (
      <Input
        type="text"
        className="h-8 text-xs"
        value={Array.isArray(value) ? value.map((v) => String(v)).join(', ') : String(value ?? '')}
        placeholder={localize(field.placeholder) || $t('components.dashboard.sections.workers.worker-channels-panel.FieldControl.2')}
        onChange={(e) => {
          const t = e.target.value;
          onChange(t.trim() === '' ? [] : t.split(',').map((s) => s.trim()).filter(Boolean));
        }}
      />
    );
  }
  if (field.type === 'json') {
    const text =
      value == null || (typeof value === 'object' && Object.keys(value as object).length === 0)
        ? ''
        : JSON.stringify(value, null, 2);
    return (
      <textarea
        className="h-20 w-full rounded-md border bg-transparent px-2 py-1 font-mono text-xs"
        value={text}
        placeholder={$t('components.dashboard.sections.workers.worker-channels-panel.FieldControl.3')}
        onChange={(e) => {
          const t = e.target.value.trim();
          if (t === '') {
            onChange({});
            return;
          }
          try {
            onChange(JSON.parse(t));
          } catch {
            // Invalid JSON isn't written to the draft (the input display reverts to the last valid value)
          }
        }}
      />
    );
  }
  const type = field.type === 'number' ? 'number' : field.type === 'password' ? 'password' : 'text';
  return (
    <Input
      type={type}
      className="h-8 text-xs"
      value={String(value ?? '')}
      placeholder={localize(field.placeholder)}
      onChange={(e) => onChange(field.type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)}
    />
  );
}
