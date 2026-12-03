'use client';

// First-launch backend setup (F1). Rendered INSTEAD OF the login form when
// the dashboard has no usable backend addresses yet (standalone docker
// install without env configuration).
//
// Pre-login writes are token-gated and repeatable (F1e): the token comes
// from the server log ("one-time backend setup token") or the
// DASHBOARD_SETUP_TOKEN env var — unless the installer disabled the gate
// (DASHBOARD_SETUP_TOKEN_ENFORCE=0, F1f3), in which case the token field
// is hidden and saving is plain. After the config is saved the login page
// appears and this screen can never be reached again from a logged-out
// browser (level-3 session updates go through the settings dialog, F1b).
//
// Per-address credentials (plugin SettingsTabShared parity): every address
// slot carries an auth mode — the service's own auth (服务自身认证; plain URL entry, no extra header)
// / Basic auth / Bearer Token (public-gateway Basic or API-key door). Saved
// secrets are NEVER echoed back into the inputs: a stored credential shows
// as the "已保存 · 留空保持" (saved, leave blank to keep) placeholder and an empty submit inherits the
// saved value server-side; switching back to the service's own auth drops it.
// MinIO is the exception: S3 requests sign with Access Key / Secret Key
// (AGENTTEAMS_FS_ACCESS_KEY / _SECRET_KEY), so its slots show an
// explanatory note instead of the auth selector.
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, XCircle } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiUrl } from '@/lib/api-base';
import {
  BACKEND_LABELS,
  BACKEND_NAMES,
  EMBEDDED_DEFAULTS,
  REQUIRED_BACKENDS,
  type BackendName,
} from '@/lib/backend-names';
import { LanguageSwitcher } from '@/components/language-switcher';
import { $t } from '@/lib/i18n';

// Server address-entry shape (duplicated as TYPES only — the server module is
// never imported into this client bundle). Secrets arrive as '***'.
type ServerAuth =
  | { type: 'basic'; username: string; password: string }
  | { type: 'bearer'; token: string };
type ServerEntry = string | { url: string; auth?: ServerAuth };
type ServerAddrs = { internal?: ServerEntry; external?: ServerEntry };

const REDACTED_SECRET = '***';

/** After a successful save we leave this page, and the setup token only lives in in-memory state -> reopening
 * ?setup=1 leaves the token empty; since PR-91 anonymous GET returns only the gate shape (not the saved topology),
 * so all addresses are blank. Put the token in sessionStorage (tab-scoped, gone when the browser closes, no
 * long-term retention), read it back on mount, and let the token-driven prefill below refetch saved entries. */
const SETUP_TOKEN_STORAGE_KEY = 'agentteams.setupToken';

function readStoredSetupToken(): string {
  try {
    return window.sessionStorage.getItem(SETUP_TOKEN_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

function rememberSetupToken(value: string): void {
  try {
    if (value) window.sessionStorage.setItem(SETUP_TOKEN_STORAGE_KEY, value);
  } catch {
    /* Privacy mode / storage unavailable: degrade to typing the token by hand */
  }
}

function forgetSetupToken(): void {
  try {
    window.sessionStorage.removeItem(SETUP_TOKEN_STORAGE_KEY);
  } catch {
    /* Same as above */
  }
}

interface BackendStatus {
  configured: boolean;
  candidates: string[];
}

interface SetupStatusResponse {
  configured: boolean;
  /** F1f3: false when the installer disabled the pre-login token gate
   * (DASHBOARD_SETUP_TOKEN_ENFORCE=0) — the token field is hidden. */
  setupTokenRequired?: boolean;
  /** Address mode (matches the workbench plugin): auto/lan/wan; missing in old responses = auto. */
  addressMode?: 'auto' | 'lan' | 'wan';
  /** PR-91 review: absent in the anonymous (pre-login, no token) response —
   * the saved topology is only served to a session or ?token= holder. */
  backends?: Record<BackendName, BackendStatus>;
  /** Per-address entries (redacted; secrets are '***'): used to restore auth mode and the "saved" placeholder. */
  entries?: Record<BackendName, ServerAddrs>;
  /** Old string projection (returned only in session responses): { name: { internal?, external? } }.
   * Old/anonymous responses without entries can only fill slots from this. */
  config?: Record<string, { internal?: string; external?: string }>;
  /** Address currently in effect in the working cache ("currently active" badge). */
  effective?: Partial<Record<BackendName, string>>;
  embedded: {
    defaults: Record<BackendName, string | undefined>;
    healthy: Record<BackendName, boolean> | null;
  };
}

type TestState =
  | { status: 'idle' }
  | { status: 'testing' }
  | { status: 'ok'; detail: string }
  | { status: 'auth'; detail: string }
  | { status: 'fail'; detail: string };

const EMPTY_TEST: TestState = { status: 'idle' };

/** Auth mode draft. stored = the server already has credentials of this type for this address (secrets not echoed; leaving
 * the input blank = unchanged); reset when the type changes (prevents type A's stored flag carrying into type B). */
type AuthType = 'none' | 'basic' | 'bearer';

interface SlotDraft {
  url: string;
  type: AuthType;
  username: string;
  password: string;
  token: string;
  stored: boolean;
}

const EMPTY_SLOT: SlotDraft = {
  url: '',
  type: 'none',
  username: '',
  password: '',
  token: '',
  stored: false,
};

interface BackendForm {
  internal: SlotDraft;
  external: SlotDraft;
}

function emptyForm(): Record<BackendName, BackendForm> {
  return Object.fromEntries(
    BACKEND_NAMES.map((name) => [
      name,
      { internal: { ...EMPTY_SLOT }, external: { ...EMPTY_SLOT } },
    ]),
  ) as Record<BackendName, BackendForm>;
}

/** Server entry -> edit draft. Redacted value '***' does not go into the input (only sets the stored flag). */
function entryToDraft(entry: ServerEntry | undefined): SlotDraft {
  if (entry && typeof entry === 'object') {
    const auth = entry.auth;
    if (auth?.type === 'basic') {
      return {
        ...EMPTY_SLOT,
        url: entry.url,
        type: 'basic',
        username: auth.username ?? '',
        stored: true,
      };
    }
    if (auth?.type === 'bearer') {
      return { ...EMPTY_SLOT, url: entry.url, type: 'bearer', stored: true };
    }
    return { ...EMPTY_SLOT, url: entry.url };
  }
  return { ...EMPTY_SLOT, url: typeof entry === 'string' ? entry : '' };
}

/** Draft -> submitted entry (plugin buildAuthEntry semantics):
 * - secret filled -> explicit credentials;
 * - secret blank and already stored -> send '***' placeholder; the server inherits the old secret by slot;
 * - incomplete credentials -> degrade to a URL-only entry (honest: never save half a credential). */
function draftToEntry(draft: SlotDraft): ServerEntry | undefined {
  const url = draft.url.trim();
  if (!url) return undefined;
  if (draft.type === 'basic' && draft.username.trim()) {
    const password = draft.password.trim();
    if (password) {
      return { url, auth: { type: 'basic', username: draft.username.trim(), password } };
    }
    if (draft.stored) {
      return {
        url,
        auth: { type: 'basic', username: draft.username.trim(), password: REDACTED_SECRET },
      };
    }
  }
  if (draft.type === 'bearer') {
    const token = draft.token.trim();
    if (token) return { url, auth: { type: 'bearer', token } };
    if (draft.stored) return { url, auth: { type: 'bearer', token: REDACTED_SECRET } };
  }
  return url;
}

/** Server response -> form prefill: only fill empty slots, never overwrite addresses the user typed.
 *
 * Slot identity may only come from data given per slot: when `entries` exists use **only entries**,
 * and empty slots stay empty. `candidates` is a compacted list with empty slots removed (when only the external one is saved
 * candidates[0] = external address); filling by index would guess the external address into the internal slot
 * (defect observed 2026-11-07).
 *
 * Only when `entries` is missing (old / anonymous response) fall back to legacy: first read
 * `data.config[name][slot]` by slot, and only when both slots are empty use candidates by position. */
function applyPrefill(
  data: SetupStatusResponse,
  prev: Record<BackendName, BackendForm>,
): Record<BackendName, BackendForm> {
  return Object.fromEntries(
    BACKEND_NAMES.map((name) => {
      const entries = data.entries?.[name];
      const legacy = data.config?.[name];
      const candidates = data.backends?.[name]?.candidates ?? [];
      const next: BackendForm = {
        internal: { ...prev[name].internal },
        external: { ...prev[name].external },
      };
      const slots = ['internal', 'external'] as const;
      for (const slot of slots) {
        if (next[slot].url.trim()) continue;
        if (entries) {
          const entry = entries[slot];
          if (entry) next[slot] = entryToDraft(entry);
          continue;
        }
        const legacyUrl = legacy?.[slot];
        if (legacyUrl) next[slot] = { ...EMPTY_SLOT, url: legacyUrl };
      }
      // Positional filling is only the last resort, used only when both slots are empty: once either slot has an
      // address (user input / entries / legacy), the positional correspondence can no longer be trusted.
      if (!entries && !next.internal.url.trim() && !next.external.url.trim()) {
        slots.forEach((slot, idx) => {
          const url = candidates[idx] ?? '';
          if (url) next[slot] = { ...EMPTY_SLOT, url };
        });
      }
      return [name, next];
    }),
  ) as Record<BackendName, BackendForm>;
}

export function BackendSetupPage({ onDone, reconfigure = false }: { onDone: () => void; reconfigure?: boolean }) {

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<Record<BackendName, BackendForm>>(() => emptyForm());
  const [embeddedHealthy, setEmbeddedHealthy] = useState(false);
  const [token, setToken] = useState('');
  const [tokenRequired, setTokenRequired] = useState(true);
  const [addressMode, setAddressMode] = useState<'auto' | 'lan' | 'wan'>('auto');
  const [effective, setEffective] = useState<Partial<Record<BackendName, string>>>({});
  const [tests, setTests] = useState<Record<string, TestState>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** Notice for save succeeded but protocol probe failed (stored as https; user must confirm). */
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(apiUrl('/api/agentteams/setup/backends'), { credentials: 'same-origin' })
      .then((res) => res.json().catch(() => null))
      .then((data: SetupStatusResponse | null) => {
        if (cancelled || !data) {
          if (!cancelled) {
            setLoading(false);
            setLoadError($t('components.setup.backend-setup-page.BackendSetupPage.1'));
          }
          return;
        }
        setForm((prev) => applyPrefill(data, prev));
        setEffective(data.effective ?? {});
        setEmbeddedHealthy(
          !!data.embedded?.healthy &&
            REQUIRED_BACKENDS.every((name) => data.embedded.healthy?.[name] === true),
        );
        setTokenRequired(data.setupTokenRequired ?? true);
        if (data.addressMode === 'lan' || data.addressMode === 'wan' || data.addressMode === 'auto') {
          setAddressMode(data.addressMode);
        }
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setLoading(false);
          setLoadError($t('components.setup.backend-setup-page.BackendSetupPage.2'));
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // When ?setup=1 is reopened, read the last successfully saved setup token back into state: the
  // token-driven prefill below uses it with Authorization to refetch saved entries (previously this page only
  // filled them when the user typed the token, so reopening was blank).
  useEffect(() => {
    const saved = readStoredSetupToken();
    if (saved) setToken((prev) => prev || saved);
  }, []);

  // PR-91 review: the saved topology is no longer served pre-login. Once
  // the operator enters the setup token (reconfigure mode), refetch with
  // it — same owner gate as the pre-login write — and prefill the saved
  // addresses + auth mode (only empty slots: never overwrite what the user
  // typed).
  useEffect(() => {
    if (!reconfigure || !tokenRequired) return;
    const trimmed = token.trim();
    if (!trimmed) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      // F-7: prefer Authorization Bearer so the token doesn't leak into
      // server access logs / browser history. The server also accepts ?token=
      // (one-cycle compatibility) but new code paths use the header.
      fetch(apiUrl('/api/agentteams/setup/backends'), {
        credentials: 'same-origin',
        headers: { Authorization: `Bearer ${trimmed}` },
      })
        .then((res) => res.json().catch(() => null))
        .then((data: SetupStatusResponse | null) => {
          if (cancelled || !data) return;
          if (!data.backends && !data.entries) {
            // Server returns no topology = token not accepted (PR-91: anonymous gets only the gate shape): drop
            // the expired token so the next reopen does not waste another attempt.
            forgetSetupToken();
            return;
          }
          rememberSetupToken(trimmed);
          setForm((prev) => applyPrefill(data, prev));
          if (data.effective) setEffective(data.effective);
        })
        .catch(() => {
          /* wrong token / transient — the user keeps typing manually */
        });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [token, reconfigure, tokenRequired]);

  // F-3 / requirements 2.1-2.3: when embedded probes say every REQUIRED_BACKEND is
  // healthy, auto-fill the form on first render. Skipped in reconfigure mode
  // (the operator has already saved; the token-driven refetch above owns the
  // prefill) and skipped if the operator already typed anything (we never
  // overwrite a non-empty field with a default).
  const [autoFilled, setAutoFilled] = useState(false);
  useEffect(() => {
    if (autoFilled || reconfigure) return;
    if (!embeddedHealthy) return;
    setForm((prev) => {
      const anyFilled = BACKEND_NAMES.some(
        (name) => prev[name].internal.url.trim() !== '' || prev[name].external.url.trim() !== '',
      );
      if (anyFilled) return prev;
      return Object.fromEntries(
        BACKEND_NAMES.map((name) => [
          name,
          {
            internal: { ...EMPTY_SLOT, url: EMBEDDED_DEFAULTS[name] ?? '' },
            external: { ...EMPTY_SLOT },
          },
        ]),
      ) as Record<BackendName, BackendForm>;
    });
    setAutoFilled(true);
  }, [autoFilled, embeddedHealthy, reconfigure]);

  const setSlot = (name: BackendName, slot: 'internal' | 'external', patch: Partial<SlotDraft>) => {
    setForm((prev) => ({
      ...prev,
      [name]: { ...prev[name], [slot]: { ...prev[name][slot], ...patch } },
    }));
    setTests((prev) => ({ ...prev, [`${name}:${slot}`]: EMPTY_TEST }));
  };

  // F1c: one test per backend — probes the filled slots together (plugin
  // config_test parity): per-address rows in the two-layer model (✅ usable /
  // ⚠️ connected but needs auth / ❌ classified error).
  const runTest = useCallback(
    async (name: BackendName) => {
      const internal = form[name].internal.url.trim();
      const external = form[name].external.url.trim();
      if (!internal && !external) return;
      const filled = [
        { slot: 'internal' as const, url: internal },
        { slot: 'external' as const, url: external },
      ].filter((e) => e.url !== '');
      setTests((prev) => ({
        ...prev,
        ...Object.fromEntries(filled.map((e) => [`${name}:${e.slot}`, { status: 'testing' as const }])),
      }));
      try {
        const res = await fetch(apiUrl('/api/agentteams/setup/backends/test'), {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            // PR-91 review: the probe is token-gated pre-login (same door as
            // the save) — the endpoint is no longer an unauthenticated
            // fetch proxy.
            token: token.trim() || undefined,
            // Send draft credentials with the probe: addresses behind a gate (public Basic/API key door) can only be
            // measured for real reachability with the credentials just typed in the form; the '***' echoed for stored secrets
            // is treated by the server as "keep using the stored credentials" and is never sent as a password.
            backends: {
              [name]: {
                internal: internal ? draftToEntry(form[name].internal) : undefined,
                external: external ? draftToEntry(form[name].external) : undefined,
              },
            },
            addressMode,
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          results?: Record<
            string,
            Array<{
              url: string;
              ok: boolean;
              httpOk: boolean;
              ms: number | null;
              detail: string;
              /** Raw value entered without protocol (filled back into the input once the server resolves a definite protocol). */
              resolvedFrom?: string;
            }>
          >;
        } | null;
        const rows = data?.results?.[name] ?? [];
        // Protocol-less addresses (host:port) are resolved by the server preferring https; fill the result back into
        // the input so the user sees the protocol actually in effect instead of guessing.
        const findRow = (url: string) => rows.find((r) => r.url === url || r.resolvedFrom === url);
        const backfilled = { ...form, [name]: { ...form[name] } };
        let touched = false;
        for (const { slot, url } of filled) {
          const row = findRow(url);
          if (row && row.url !== url) {
            backfilled[name][slot] = { ...backfilled[name][slot], url: row.url };
            touched = true;
          }
        }
        if (touched) setForm(backfilled);
        setTests((prev) => {
          const next = { ...prev };
          for (const { slot, url } of filled) {
            const row = findRow(url);
            if (!row) {
              next[`${name}:${slot}`] = { status: 'fail', detail: $t('components.setup.backend-setup-page.BackendSetupPage.3') };
              continue;
            }
            if (row.ok && row.httpOk) {
              next[`${name}:${slot}`] = { status: 'ok', detail: `${row.ms ?? '-'}ms · ${row.detail}` };
            } else if (row.ok) {
              next[`${name}:${slot}`] = {
                status: row.detail.includes($t('components.setup.backend-setup-page.BackendSetupPage.4')) ? 'auth' : 'fail',
                detail: row.detail,
              };
            } else {
              next[`${name}:${slot}`] = { status: 'fail', detail: row.detail };
            }
          }
          return next;
        });
      } catch (err) {
        setTests((prev) => ({
          ...prev,
          ...Object.fromEntries(filled.map((e) => [`${name}:${e.slot}`, { status: 'fail' as const, detail: err instanceof Error ? err.message : $t('components.setup.backend-setup-page.BackendSetupPage.5') }])),
        }));
      }
    },
    // Post-merge review Block 5: token was missing from the deps — entering
    // the address first and the token second left a stale-closure token
    // (empty → pre-login probe 403 → "no test result").
    [form, token, addressMode],
  );

  const applyEmbeddedDefaults = () => {
    setForm(
      Object.fromEntries(
        BACKEND_NAMES.map((name) => [
          name,
          {
            internal: { ...EMPTY_SLOT, url: EMBEDDED_DEFAULTS[name] ?? '' },
            external: { ...EMPTY_SLOT },
          },
        ]),
      ) as Record<BackendName, BackendForm>,
    );
    setTests({});
  };

  /** We leave this page after a successful save: F1g: first strip the ?setup=1 deep link, then onDone() (one
   * reload), otherwise the reloaded page reads ?setup=1 again, forceSetup stays true and the user is
   * stuck here with only the "返回登录页" (back to login) escape hatch (install-verify 9/9 acceptance). */
  const finishSetup = () => {
    if (window.location.search) {
      window.history.replaceState(null, '', window.location.pathname + window.location.hash);
    }
    onDone();
  };

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    setSaveNotice(null);
    const backends: Record<string, { internal?: ServerEntry; external?: ServerEntry }> = {};
    for (const name of BACKEND_NAMES) {
      const internal = draftToEntry(form[name].internal);
      const external = draftToEntry(form[name].external);
      if (internal || external) {
        backends[name] = {
          ...(internal ? { internal } : {}),
          ...(external ? { external } : {}),
        };
      }
    }
    try {
      const res = await fetch(apiUrl('/api/agentteams/setup/backends'), {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: token.trim(), backends }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        /** Server protocol resolution result (backend -> slot -> address with protocol). */
        resolved?: Record<string, { internal?: string; external?: string }>;
        /** Notice given when both probes fail and it was stored as https. */
        warnings?: Array<{ backend?: string; slot?: 'internal' | 'external'; warning?: string }>;
      };
      if (res.ok && data.ok) {
        // Successful save = token valid: keep a copy in sessionStorage so reopening ?setup=1 can
        // fetch saved addresses with Authorization (anonymous GET returns no topology).
        rememberSetupToken(token.trim());
        // Protocol-less addresses (host:port) were resolved by the server to a definite protocol: fill the input,
        // so the user sees the address actually stored.
        if (data.resolved) {
          const next = { ...form };
          for (const [name, slots] of Object.entries(data.resolved)) {
            if (!(name in next)) continue;
            const key = name as BackendName;
            next[key] = { ...next[key] };
            for (const slot of ['internal', 'external'] as const) {
              const url = slots[slot];
              if (url) next[key][slot] = { ...next[key][slot], url };
            }
          }
          setForm(next);
        }
        if (data.warnings && data.warnings.length > 0) {
          // The service cannot be probed right now: saved as https, the safe default (never silently store http), but
          // going straight to the login page would likely still fail (plaintext to a TLS port = 400). Stay here and
          // explain the direction for the user to confirm.
          setSaveNotice($t('components.setup.backend-setup-page.save.1'));
          return;
        }
        finishSetup();
        return;
      }
      const messages: Record<string, string> = {
        'token-required': $t('components.setup.backend-setup-page.save.2'),
        'invalid-token': $t('components.setup.backend-setup-page.save.3'),
        'already-configured': $t('components.setup.backend-setup-page.save.4'),
      };
      const error = data.error ?? '';
      // Token not accepted -> drop the stored copy so the next reopen does not keep using a bad token.
      if (error === 'invalid-token' || error === 'token-required') forgetSetupToken();
      setSaveError(messages[error] || error || $t('components.setup.backend-setup-page.save.5', res.status));
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : $t('components.setup.backend-setup-page.save.6'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <Card className="max-w-md">
          <CardHeader>
            <CardTitle>{$t('components.setup.backend-setup-page.BackendSetupPage.6')}</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" onClick={() => window.location.reload()}>
              <RefreshCw className="mr-2 size-4" />
              {$t('components.setup.backend-setup-page.BackendSetupPage.7')}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-start justify-center bg-muted/30 p-4 md:p-8">
      <LanguageSwitcher className="fixed right-4 top-4" />
      <Card className="w-full max-w-2xl">
        <CardHeader className="relative">
          <LanguageSwitcher className="absolute right-4 top-4 h-9 w-9" />
          <CardTitle className="text-lg">{reconfigure ? $t('components.setup.backend-setup-page.BackendSetupPage.8') : $t('components.setup.backend-setup-page.BackendSetupPage.9')}</CardTitle>
          <CardDescription>
            {$t('components.setup.backend-setup-page.BackendSetupPage.14', reconfigure
              ? $t('components.setup.backend-setup-page.BackendSetupPage.12', tokenRequired ? $t('components.setup.backend-setup-page.BackendSetupPage.10') : $t('components.setup.backend-setup-page.BackendSetupPage.11'))
              : $t('components.setup.backend-setup-page.BackendSetupPage.13'))}
          </CardDescription>
          {reconfigure && (
            <button
              type="button"
              onClick={() => {
                // A client-side router.push('/') changes the URL but keeps
                // this same-route component mounted; Home's mount effect
                // (which reads ?setup=1 and forceSetup) never runs again,
                // so the setup screen stays visible. A full replace clears
                // the query and remounts Home as the login gate.
                window.location.replace(`${process.env.NEXT_PUBLIC_BASE_PATH || ''}/`);
              }}
              className="self-start text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              {$t('components.setup.backend-setup-page.BackendSetupPage.15')}
            </button>
          )}
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Address mode (matches workbench plugin): auto = internal first, switch to external on failure; fixed modes do not switch. */}
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="address-mode" className="text-sm font-medium">
              {$t('components.setup.backend-setup-page.BackendSetupPage.16')}
            </label>
            <select
              id="address-mode"
              value={addressMode}
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'auto' || v === 'lan' || v === 'wan') setAddressMode(v);
              }}
              className="h-9 rounded-md border bg-background px-2 text-sm"
            >
              <option value="auto">{$t('components.setup.backend-setup-page.BackendSetupPage.17')}</option>
              <option value="lan">{$t('components.setup.backend-setup-page.BackendSetupPage.18')}</option>
              <option value="wan">{$t('components.setup.backend-setup-page.BackendSetupPage.19')}</option>
            </select>
          </div>
          {embeddedHealthy && (
            <div className="flex items-center justify-between rounded-md border bg-muted/50 px-3 py-2">
              <span className="text-sm">{$t('components.setup.backend-setup-page.BackendSetupPage.20')}</span>
              <Button size="sm" variant="outline" onClick={applyEmbeddedDefaults}>
                {$t('components.setup.backend-setup-page.BackendSetupPage.21')}
              </Button>
            </div>
          )}

          <div className="space-y-4">
            {BACKEND_NAMES.map((name) => {
              const hasAny = !!(form[name].internal.url.trim() || form[name].external.url.trim());
              const isTesting = ['internal', 'external'].some(
                (slot) => (tests[`${name}:${slot}`] ?? EMPTY_TEST).status === 'testing',
              );
              const effectiveUrl = effective[name];
              return (
                <div key={name} className="rounded-md border p-3">
                  <div className="mb-2 flex flex-wrap items-center gap-2 text-sm font-medium">
                    {BACKEND_LABELS[name]}
                    {REQUIRED_BACKENDS.includes(name) && (
                      <span className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                        {$t('components.setup.backend-setup-page.BackendSetupPage.22')}
                      </span>
                    )}
                    {effectiveUrl && (
                      <span
                        className="max-w-64 truncate rounded bg-emerald-50 px-1.5 py-0.5 text-xs font-normal text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                        title={$t('components.setup.backend-setup-page.BackendSetupPage.23', effectiveUrl)}
                      >
                        {$t('components.setup.backend-setup-page.BackendSetupPage.24', effectiveUrl)}
                      </span>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      className="ml-auto h-7 text-xs"
                      disabled={!hasAny || isTesting}
                      onClick={() => runTest(name)}
                    >
                      {isTesting ? <Loader2 className="size-3.5 animate-spin" /> : $t('components.setup.backend-setup-page.BackendSetupPage.25')}
                    </Button>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    {(['internal', 'external'] as const).map((slot) => {
                      const key = `${name}:${slot}`;
                      const test = tests[key] ?? EMPTY_TEST;
                      const draft = form[name][slot];
                      const slotLabel = slot === 'internal' ? $t('components.setup.backend-setup-page.BackendSetupPage.26') : $t('components.setup.backend-setup-page.BackendSetupPage.27');
                      return (
                        <div key={slot} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                            <span className="shrink-0">{slotLabel}</span>
                            <span className="inline-flex items-center gap-1 min-w-0">
                              {test.status === 'ok' && (
                                <>
                                  <CheckCircle2 className="size-3.5 text-green-600 shrink-0" />
                                  <span className="truncate">{test.detail}</span>
                                </>
                              )}
                              {test.status === 'auth' && (
                                <>
                                  <AlertTriangle className="size-3.5 text-amber-500 shrink-0" />
                                  <span className="truncate">{test.detail}</span>
                                </>
                              )}
                              {test.status === 'fail' && (
                                <>
                                  <XCircle className="size-3.5 text-red-600 shrink-0" />
                                  <span className="truncate max-w-56" title={test.detail}>
                                    {test.detail}
                                  </span>
                                </>
                              )}
                            </span>
                          </div>
                          <Input
                            value={draft.url}
                            onChange={(e) => setSlot(name, slot, { url: e.target.value })}
                            placeholder={$t('components.setup.backend-setup-page.BackendSetupPage.28')}
                            spellCheck={false}
                          />
                          {/* Auth mode + credentials (secrets never echoed: placeholder when stored, leave blank to keep).
                              MinIO exception: S3 signs with Access Key/Secret Key, so no Basic/Bearer. */}
                          {name === 'minio' ? (
                            <p className="text-xs text-muted-foreground">
                              {$t('components.setup.backend-setup-page.BackendSetupPage.29')}
                            </p>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                aria-label={$t('components.setup.backend-setup-page.BackendSetupPage.30', slotLabel)}
                                value={draft.type}
                                onChange={(e) =>
                                  setSlot(name, slot, {
                                    type: e.target.value as AuthType,
                                    stored: false,
                                  })
                                }
                                className="h-8 rounded-md border bg-background px-2 text-xs"
                              >
                                <option value="none">{$t('components.setup.backend-setup-page.BackendSetupPage.31')}</option>
                                <option value="basic">{$t('components.setup.backend-setup-page.BackendSetupPage.32')}</option>
                                <option value="bearer">{$t('components.setup.backend-setup-page.BackendSetupPage.43')}</option>
                              </select>
                              {draft.type === 'basic' && (
                                <>
                                  <Input
                                    className="h-8 min-w-24 flex-1 text-xs"
                                    value={draft.username}
                                    onChange={(e) => setSlot(name, slot, { username: e.target.value })}
                                    placeholder={$t('components.setup.backend-setup-page.BackendSetupPage.33')}
                                    spellCheck={false}
                                    autoComplete="off"
                                  />
                                  <Input
                                    className="h-8 min-w-24 flex-1 text-xs"
                                    type="password"
                                    value={draft.password}
                                    onChange={(e) => setSlot(name, slot, { password: e.target.value })}
                                    placeholder={draft.stored ? $t('components.setup.backend-setup-page.BackendSetupPage.34') : $t('components.setup.backend-setup-page.BackendSetupPage.35')}
                                    spellCheck={false}
                                    autoComplete="new-password"
                                  />
                                </>
                              )}
                              {draft.type === 'bearer' && (
                                <Input
                                  className="h-8 min-w-24 flex-1 text-xs"
                                  type="password"
                                  value={draft.token}
                                  onChange={(e) => setSlot(name, slot, { token: e.target.value })}
                                  placeholder={draft.stored ? $t('components.setup.backend-setup-page.BackendSetupPage.36') : 'Bearer token'}
                                  spellCheck={false}
                                  autoComplete="new-password"
                                />
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {tokenRequired && (
            <div className="space-y-1">
              <div className="text-sm font-medium">{reconfigure ? $t('components.setup.backend-setup-page.BackendSetupPage.44') : $t('components.setup.backend-setup-page.BackendSetupPage.37')}</div>
              <Input
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder={$t('components.setup.backend-setup-page.BackendSetupPage.38')}
                spellCheck={false}
              />
              <p className="text-xs text-muted-foreground">
                {reconfigure
                  ? $t('components.setup.backend-setup-page.BackendSetupPage.39')
                  : $t('components.setup.backend-setup-page.BackendSetupPage.40')}
              </p>
            </div>
          )}

          {saveError && <p className="text-sm text-red-600">{saveError}</p>}

          {saveNotice && (
            <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
              <span>{saveNotice}</span>
              <button type="button" onClick={finishSetup} className="ml-2 underline">
                {$t('components.setup.backend-setup-page.BackendSetupPage.41')}
              </button>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button onClick={save} disabled={saving}>
              {saving && <Loader2 className="mr-2 size-4 animate-spin" />}
              {$t('components.setup.backend-setup-page.BackendSetupPage.42')}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
