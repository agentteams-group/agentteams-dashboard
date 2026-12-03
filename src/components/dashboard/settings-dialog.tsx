'use client';

import { useEffect, useState } from 'react';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { apiUrl } from '@/lib/api-base';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import {
  Wifi,
  WifiOff,
  Loader2,
  RotateCcw,
  Clock,
  Cpu,
  Server,
  History,
  Palette,
  Puzzle,
} from 'lucide-react';
import { useInfrastructure } from '@/hooks/use-agentteams-infrastructure';
import { ThemeTab } from './settings/theme-tab';
import { PluginsTab } from './settings/plugins-tab';
import { BackendTab } from './settings/backend-tab';
import { SpeechSettings } from './settings/speech-settings';
import { ClientConfigTab } from './settings/client-config-tab';
import { ChatConnectionSettings } from './settings/chat-connection-settings';
import { ChatInputSettings } from './settings/chat-input-settings';
import { UpdateTab } from './settings/update-tab';
import { ManagementTab } from './settings/management-tab';
import { $t, getLocale } from '@/lib/i18n';

// Empty default means "use the server-side AGENTTEAMS_CONTROLLER_URL" so the same
// image works in embedded (localhost) and Kubernetes (in-cluster) modes.
const DEFAULT_URL =
  (typeof process !== 'undefined' && process.env.NEXT_PUBLIC_AGENTTEAMS_CONTROLLER_URL) ||
  '';

export function SettingsDialog() {
  const {
    controllerUrl,
    setControllerUrl,
    isConnected,
    isChecking,
    connectionError,
    settingsOpen,
    closeSettings,
    autoReconnect,
    setAutoReconnect,
    reconnectInterval,
    setReconnectInterval,
    connectionLatency,
    lastConnectedAt,
    connectionHistory,
    userLevel,
  } = useAgentTeamsStore();

  // F1b: backend address config (settings tab + the per-request controllerUrl
  // override in the connection test) is an L1 (level 3) capability. Non-admins
  // always hit the deployment-configured controller — the server enforces the
  // same rule in proxy-helper.getControllerUrl (the UI gate is cosmetic only).
  const isL1 = userLevel >= 3;

  const { data: infrastructure } = useInfrastructure();

  const [tempUrl, setTempUrl] = useState(controllerUrl);
  // F7: the "客户端" tab only exists in stateless deployments (the browser
  // credential surface — at_cfg + the Matrix account + device revoke). The
  // probe is the public mode endpoint (no session needed).
  const [isStateless, setIsStateless] = useState(false);
  useEffect(() => {
    fetch(apiUrl('/api/agentteams/mode'), { credentials: 'same-origin' })
      .then((res) => res.json().catch(() => null))
      .then((data) => setIsStateless(data?.authMode === 'stateless'))
      .catch(() => setIsStateless(false));
  }, []);
  const [testResult, setTestResult] = useState<{
    success: boolean;
    latency: number | null;
    error: string | null;
    timestamp: number;
  } | null>(null);
  const [isTesting, setIsTesting] = useState(false);

  const homeserverUrl = infrastructure?.matrix?.homeserver || null;

  const handleOpen = (open: boolean) => {
    if (open) {
      setTempUrl(controllerUrl);
      setTestResult(null);
    } else {
      closeSettings();
    }
  };

  const handleSave = () => {
    setControllerUrl(tempUrl);
    closeSettings();
  };

  // Test connection against tempUrl WITHOUT saving to global state
  const handleTest = async () => {
    setIsTesting(true);
    setTestResult(null);
    const start = performance.now();
    try {
      // Non-admins test the server-configured controller only (their override
      // would be dropped by the server anyway — see proxy-helper.getControllerUrl).
      const testPath = isL1 && tempUrl.trim()
        ? `/api/agentteams/healthz/?controllerUrl=${encodeURIComponent(tempUrl)}`
        : '/api/agentteams/healthz/';
      const res = await fetch(apiUrl(testPath));
      const latency = Math.round(performance.now() - start);
      if (res.ok) {
        const text = await res.text();
        if (text.trim() === 'ok') {
          setTestResult({ success: true, latency, error: null, timestamp: Date.now() });
        } else {
          setTestResult({ success: false, latency, error: $t('components.dashboard.settings-dialog.handleTest.1'), timestamp: Date.now() });
        }
      } else {
        setTestResult({ success: false, latency, error: `HTTP ${res.status}`, timestamp: Date.now() });
      }
    } catch (err) {
      const latency = Math.round(performance.now() - start);
      const message = err instanceof Error ? err.message : $t('components.dashboard.settings-dialog.handleTest.2');
      setTestResult({ success: false, latency, error: message, timestamp: Date.now() });
    } finally {
      setIsTesting(false);
    }
  };

  const handleReset = () => {
    setTempUrl(DEFAULT_URL);
    setTestResult(null);
  };

  return (
    <Dialog open={settingsOpen} onOpenChange={handleOpen}>
      <DialogContent className="flex h-[85dvh] flex-col overflow-hidden sm:max-w-2xl">
        <DialogHeader className="shrink-0">
          <DialogTitle>{$t('components.dashboard.settings-dialog.SettingsDialog.1')}</DialogTitle>
        </DialogHeader>

        <Tabs
          defaultValue="management"
          className="min-h-0 w-full flex-1 overflow-hidden [&>[data-slot=tabs-content]]:min-h-0 [&>[data-slot=tabs-content]]:overflow-y-auto [&>[data-slot=tabs-content]]:overscroll-contain [&>[data-slot=tabs-content]]:[scrollbar-gutter:stable]"
        >
          <TabsList className="h-auto w-full shrink-0 flex-wrap justify-start gap-1 sm:h-auto [&_[data-slot=tabs-trigger]]:h-9">
            <TabsTrigger value="management">{$t('components.dashboard.settings-dialog.SettingsDialog.2')}</TabsTrigger>
            <TabsTrigger value="connection">{$t('components.dashboard.settings-dialog.SettingsDialog.3')}</TabsTrigger>
            <TabsTrigger value="chat">{$t('components.dashboard.settings-dialog.SettingsDialog.4')}</TabsTrigger>
            {isStateless && (
              <TabsTrigger value="client">
                <Cpu className="w-3.5 h-3.5 mr-1" />
                {$t('components.dashboard.settings-dialog.SettingsDialog.5')}
              </TabsTrigger>
            )}
            <TabsTrigger value="backends">
              <Server className="w-3.5 h-3.5 mr-1" />
              {$t('components.dashboard.settings-dialog.SettingsDialog.6')}
            </TabsTrigger>
            <TabsTrigger value="theme">
              <Palette className="w-3.5 h-3.5 mr-1" />
              {$t('components.dashboard.settings-dialog.SettingsDialog.7')}
            </TabsTrigger>
            <TabsTrigger value="plugins">
              <Puzzle className="w-3.5 h-3.5 mr-1" />
              {$t('components.dashboard.settings-dialog.SettingsDialog.8')}
            </TabsTrigger>
            <TabsTrigger value="updates">
              <History className="w-3.5 h-3.5 mr-1" />
              {$t('components.dashboard.settings-dialog.SettingsDialog.9')}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="management" className="py-4">
            <ManagementTab />
          </TabsContent>

          <TabsContent value="chat" className="py-4">
            <ChatInputSettings />
          </TabsContent>

          <TabsContent value="updates" className="py-4">
            <UpdateTab />
          </TabsContent>

          {isStateless && (
            <TabsContent value="client" className="py-4">
              <ClientConfigTab />
            </TabsContent>
          )}

          <TabsContent value="connection" className="space-y-5 py-4">
            <ChatConnectionSettings />
            {/* Controller URL — L1 only (F1b): the per-request ?controllerUrl=
                override is ignored server-side for non-admin sessions, so the
                field is hidden for them instead of silently mis-tested. */}
            {isL1 ? (
              <div className="space-y-2">
                <Label htmlFor="controller-url">{$t('components.dashboard.settings-dialog.SettingsDialog.10')}</Label>
                <div className="flex gap-2">
                  <Input
                    id="controller-url"
                    value={tempUrl}
                    onChange={(e) => { setTempUrl(e.target.value); setTestResult(null); }}
                    placeholder={$t('components.dashboard.settings-dialog.SettingsDialog.11')}
                    className="flex-1"
                  />
                  <Button variant="outline" size="icon" onClick={handleReset} title={$t('components.dashboard.settings-dialog.SettingsDialog.12')}>
                    <RotateCcw className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                {$t('components.dashboard.settings-dialog.SettingsDialog.13')}
              </p>
            )}

            {/* Connection Status */}
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">{$t('components.dashboard.settings-dialog.SettingsDialog.14')}</span>
              {isConnected ? (
                <Badge variant="default" className="gap-1">
                  <Wifi className="w-3 h-3" />
                  {$t('components.dashboard.settings-dialog.SettingsDialog.15')}
                </Badge>
              ) : (
                <Badge variant="destructive" className="gap-1">
                  <WifiOff className="w-3 h-3" />
                  {$t('components.dashboard.settings-dialog.SettingsDialog.16')}
                </Badge>
              )}
              {isChecking && (
                <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
              )}
            </div>

            {connectionError && (
              <p className="text-sm text-destructive">{connectionError}</p>
            )}

            {/* Connection Latency */}
            {isConnected && connectionLatency !== null && (
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground">{$t('components.dashboard.settings-dialog.SettingsDialog.17')}</span>
                <Badge variant="outline" className="text-xs">
                  {connectionLatency}ms
                </Badge>
              </div>
            )}

            {/* Last Connected At */}
            {lastConnectedAt && (
              <div className="flex items-center gap-2">
                <Clock className="w-3.5 h-3.5 text-muted-foreground" />
                <span className="text-xs text-muted-foreground">
                  {$t('components.dashboard.settings-dialog.SettingsDialog.18', new Date(lastConnectedAt).toLocaleTimeString(getLocale()))}
                </span>
              </div>
            )}

            {/* Matrix Homeserver URL */}
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <Server className="w-3.5 h-3.5" />
                {$t('components.dashboard.settings-dialog.SettingsDialog.30')}
              </Label>
              {homeserverUrl ? (
                <Input
                  value={homeserverUrl}
                  readOnly
                  className="bg-muted text-muted-foreground"
                />
              ) : (
                <p className="text-xs text-muted-foreground">
                  {isConnected ? $t('components.dashboard.settings-dialog.SettingsDialog.19') : $t('components.dashboard.settings-dialog.SettingsDialog.20')}
                </p>
              )}
            </div>

            {/* Auto Reconnect */}
            <div className="flex items-center justify-between">
              <div>
                <Label>{$t('components.dashboard.settings-dialog.SettingsDialog.21')}</Label>
                <p className="text-xs text-muted-foreground">{$t('components.dashboard.settings-dialog.SettingsDialog.22')}</p>
              </div>
              <Switch
                checked={autoReconnect}
                onCheckedChange={setAutoReconnect}
              />
            </div>

            {/* Reconnect Interval */}
            {autoReconnect && (
              <div className="space-y-2 pl-1">
                <Label className="text-xs text-muted-foreground">{$t('components.dashboard.settings-dialog.SettingsDialog.23')}</Label>
                <Input
                  type="number"
                  min={5}
                  max={120}
                  value={Math.round(reconnectInterval / 1000)}
                  onChange={(e) => {
                    const secs = parseInt(e.target.value, 10);
                    if (!isNaN(secs) && secs >= 5) {
                      setReconnectInterval(secs * 1000);
                    }
                  }}
                  className="w-24"
                />
              </div>
            )}


            {/* Connection History */}
            {connectionHistory.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <History className="w-3.5 h-3.5 text-muted-foreground" />
                  <Label className="text-sm">{$t('components.dashboard.settings-dialog.SettingsDialog.24')}</Label>
                </div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {connectionHistory.map((attempt, i) => (
                    <div
                      key={i}
                      className="flex items-center gap-2 text-xs p-2 rounded-lg bg-muted/50"
                    >
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          attempt.success ? 'bg-emerald-500' : 'bg-red-500'
                        }`}
                      />
                      <span className="text-muted-foreground shrink-0">
                        {new Date(attempt.timestamp).toLocaleTimeString(getLocale())}
                      </span>
                      <span className="truncate flex-1">{attempt.url}</span>
                      {attempt.latency !== null && (
                        <Badge variant="outline" className="text-xs shrink-0">
                          {attempt.latency}ms
                        </Badge>
                      )}
                      {attempt.error && (
                        <span className="text-destructive truncate shrink-0">{attempt.error}</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </TabsContent>

          <TabsContent value="backends" className="space-y-6 py-4">
            <BackendTab />
            <SpeechSettings canManage={isL1} />
          </TabsContent>

          <TabsContent value="theme" className="py-4">
            <ThemeTab />
          </TabsContent>

          <TabsContent value="plugins" className="py-4">
            <div className="space-y-6">
              <PluginsTab />
            </div>
          </TabsContent>
        </Tabs>

      {/* Test Result */}
      {testResult && (
        <div className="shrink-0 rounded-lg border p-3 space-y-1">
          <div className="flex items-center gap-2">
            {testResult.success ? (
              <Badge variant="default" className="gap-1">
                <Wifi className="w-3 h-3" />
                {$t('components.dashboard.settings-dialog.SettingsDialog.25')}
              </Badge>
            ) : (
              <Badge variant="destructive" className="gap-1">
                <WifiOff className="w-3 h-3" />
                {$t('components.dashboard.settings-dialog.SettingsDialog.26')}
              </Badge>
            )}
            {testResult.latency !== null && (
              <Badge variant="outline" className="text-xs">{testResult.latency}ms</Badge>
            )}
          </div>
          {testResult.error && (
            <p className="text-xs text-destructive">{testResult.error}</p>
          )}
          <p className="text-xs text-muted-foreground">
            {$t('components.dashboard.settings-dialog.SettingsDialog.27', tempUrl, new Date(testResult.timestamp).toLocaleTimeString(getLocale()))}
          </p>
        </div>
      )}

        <DialogFooter className="shrink-0 gap-2">
          <Button variant="outline" onClick={handleTest} disabled={isTesting}>
            {isTesting ? (
              <Loader2 className="w-4 h-4 mr-1 animate-spin" />
            ) : (
              <Wifi className="w-4 h-4 mr-1" />
            )}
            {$t('components.dashboard.settings-dialog.SettingsDialog.28')}
          </Button>
          <Button onClick={handleSave}>{$t('components.dashboard.settings-dialog.SettingsDialog.29')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
