'use client';

import { useState } from 'react';
import { useMatrixStore } from '@/lib/matrix-store';
import {
  loadClientConfig,
  updateClientConfig,
  validateClientAddress,
} from '@/lib/client-config-store';
import { apiUrl } from '@/lib/api-base';
import { AlertCircle, CheckCircle2, LogOut, Save, ShieldAlert } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { $t } from '@/lib/i18n';

const SPLIT = (text: string): string[] =>
  text.split('\n').map((s) => s.trim()).filter(Boolean);

/**
 * F7 "客户端" settings tab — visible only in stateless deployments
 * (DASHBOARD_STATELESS=1; the dialog probes /api/agentteams/mode).
 *
 * Holds the browser-side credential surface: the Matrix account (from the
 * persisted matrix-store, plugin config.json 1:1) with the S4
 * "revoke this device" action, and the at_cfg address lists (Matrix
 * homeservers / Controller URLs / optional L1 controller token / SGLang).
 *
 * No test/validate button: the browser cannot probe the backends directly
 * (CORS) and the server refuses ad-hoc SSRF — the login flow and the first
 * data call are the natural validation, with actionable errors.
 */
export function ClientConfigTab() {
  const matrix = useMatrixStore();
  // Hydrate the form from localStorage via lazy initializers (synchronous on
  // first render — no effect, no empty→value flash; the tab remounts on
  // every settings-dialog open, so the initial read is always fresh).
  const [matrixUrls, setMatrixUrls] = useState(() => loadClientConfig()?.matrix_homeservers.join('\n') ?? '');
  const [controllerUrls, setControllerUrls] = useState(() => loadClientConfig()?.controller_urls.join('\n') ?? '');
  const [controllerToken, setControllerToken] = useState(() => loadClientConfig()?.controller_token ?? '');
  const [sglangEnabled, setSglangEnabled] = useState(() => loadClientConfig()?.sglang.enabled ?? false);
  const [sglangUrls, setSglangUrls] = useState(() => loadClientConfig()?.sglang.urls.join('\n') ?? '');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  const handleSave = () => {
    setError(null);
    setSaved(false);
    const mUrls = SPLIT(matrixUrls);
    const cUrls = SPLIT(controllerUrls);
    const sUrls = sglangEnabled ? SPLIT(sglangUrls) : [];
    for (const url of mUrls) {
      const err = validateClientAddress(url, 'matrix');
      if (err) { setError($t('components.dashboard.settings.client-config-tab.handleSave.1', url, err)); return; }
    }
    for (const url of [...cUrls, ...sUrls]) {
      const err = validateClientAddress(url, 'controller');
      if (err) { setError($t('components.dashboard.settings.client-config-tab.handleSave.2', url, err)); return; }
    }
    updateClientConfig({
      matrix_homeservers: mUrls,
      controller_urls: cUrls,
      controller_token: controllerToken.trim(),
      sglang: { enabled: sglangEnabled, urls: sUrls },
    });
    setSaved(true);
  };

  const handleRevokeDevice = async () => {
    if (!matrix.deviceId) {
      setRevokeError($t('components.dashboard.settings.client-config-tab.handleRevokeDevice.1'));
      return;
    }
    if (!window.confirm($t('components.dashboard.settings.client-config-tab.handleRevokeDevice.2'))) return;
    setRevoking(true);
    setRevokeError(null);
    try {
      const res = await fetch(apiUrl('/api/matrix/delete-devices'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${matrix.accessToken}`,
        },
        body: JSON.stringify({ homeserver: matrix.homeserver, deviceId: matrix.deviceId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || $t('components.dashboard.settings.client-config-tab.handleRevokeDevice.3', res.status));
      }
      // Token is dead server-side now — wipe the browser credential (the
      // canonical clear also invalidates in-flight /sync loops) and go back
      // to the entry page (stateless login).
      matrix.logout();
      window.location.replace(`${process.env.NEXT_PUBLIC_BASE_PATH || ''}/`);
    } catch (err: unknown) {
      setRevokeError(err instanceof Error ? err.message : $t('components.dashboard.settings.client-config-tab.handleRevokeDevice.4'));
    } finally {
      setRevoking(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* ── Matrix account (persisted, plugin config.json 1:1) ───────── */}
      <section className="space-y-2">
        <h3 className="text-sm font-medium">{$t('components.dashboard.settings.client-config-tab.ClientConfigTab.1')}</h3>
        {matrix.isLoggedIn && matrix.userId ? (
          <div className="space-y-3 rounded-md border p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="space-y-1">
                <div className="text-sm font-mono">{matrix.userId}</div>
                <div className="text-xs text-muted-foreground">
                  {$t('components.dashboard.settings.client-config-tab.ClientConfigTab.3', matrix.homeserver || '—', matrix.deviceId ? $t('components.dashboard.settings.client-config-tab.ClientConfigTab.2', matrix.deviceId) : '')}
                </div>
              </div>
              <Badge variant="outline" className="shrink-0">{$t('components.dashboard.settings.client-config-tab.ClientConfigTab.4')}</Badge>
            </div>
            <div className="flex items-center justify-between gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleRevokeDevice}
                disabled={revoking || !matrix.deviceId}
                className="text-destructive hover:text-destructive"
              >
                <LogOut className="w-3.5 h-3.5 mr-1.5" />
                {revoking ? $t('components.dashboard.settings.client-config-tab.ClientConfigTab.5') : $t('components.dashboard.settings.client-config-tab.ClientConfigTab.6')}
              </Button>
            </div>
            {revokeError && (
              <div className="flex items-center gap-2 text-destructive text-xs">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                <span>{revokeError}</span>
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            {$t('components.dashboard.settings.client-config-tab.ClientConfigTab.7')}
          </p>
        )}
      </section>

      {/* ── Address lists (at_cfg) ────────────────────────────────────── */}
      <section className="space-y-3">
        <h3 className="text-sm font-medium">{$t('components.dashboard.settings.client-config-tab.ClientConfigTab.8')}</h3>
        <div className="space-y-1">
          <Label htmlFor="cfg-matrix-urls">{$t('components.dashboard.settings.client-config-tab.ClientConfigTab.9')}</Label>
          <textarea
            id="cfg-matrix-urls"
            rows={2}
            value={matrixUrls}
            onChange={(e) => setMatrixUrls(e.target.value)}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
            placeholder={$t('components.dashboard.settings.client-config-tab.ClientConfigTab.10')}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="cfg-controller-urls">
            {$t('components.dashboard.settings.client-config-tab.ClientConfigTab.11')}
          </Label>
          <textarea
            id="cfg-controller-urls"
            rows={2}
            value={controllerUrls}
            onChange={(e) => setControllerUrls(e.target.value)}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
            placeholder={$t('components.dashboard.settings.client-config-tab.ClientConfigTab.12')}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="cfg-controller-token">{$t('components.dashboard.settings.client-config-tab.ClientConfigTab.13')}</Label>
          <Input
            id="cfg-controller-token"
            type="password"
            value={controllerToken}
            onChange={(e) => setControllerToken(e.target.value)}
            placeholder={$t('components.dashboard.settings.client-config-tab.ClientConfigTab.14')}
          />
          <p className="text-xs text-muted-foreground">
            {$t('components.dashboard.settings.client-config-tab.ClientConfigTab.15')}
          </p>
        </div>
        <div className="space-y-1">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={sglangEnabled}
              onChange={(e) => setSglangEnabled(e.target.checked)}
              className="rounded border-input"
            />
            {$t('components.dashboard.settings.client-config-tab.ClientConfigTab.16')}
          </label>
          {sglangEnabled && (
            <textarea
              rows={2}
              value={sglangUrls}
              onChange={(e) => setSglangUrls(e.target.value)}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
              placeholder={$t('components.dashboard.settings.client-config-tab.ClientConfigTab.17')}
            />
          )}
        </div>
        {error && (
          <div className="flex items-center gap-2 text-destructive text-xs">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        <Button size="sm" onClick={handleSave}>
          <Save className="w-4 h-4 mr-1.5" />
          {$t('components.dashboard.settings.client-config-tab.ClientConfigTab.18')}
        </Button>
        {saved && (
          <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 text-xs">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>{$t('components.dashboard.settings.client-config-tab.ClientConfigTab.19')}</span>
          </div>
        )}
      </section>
    </div>
  );
}
