'use client';

import { useEffect, useState } from 'react';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { apiUrl } from '@/lib/api-base';
import { EntryCertificate, NetworkGuide } from "./settings/entry-certificate";
import { ConnectionStatus } from './connection-status';
import { useDeploymentMode } from '@/hooks/use-deployment-mode';
import { useVersion } from '@/hooks/use-agentteams-version';
import { toast } from 'sonner';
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
  Link2, Files, MessageCircle, FlaskConical, ChevronRight,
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
import { TaskFileSettings } from './settings/task-file-settings';
import { ThemeTab } from './settings/theme-tab';
import { PluginsTab } from './settings/plugins-tab';
import { BackendTab } from './settings/backend-tab';
import { SpeechSettings } from './settings/speech-settings';
import { ClientConfigTab } from './settings/client-config-tab';
import { ChatInputSettings } from './settings/chat-input-settings';
import { SpeechInputPreferences } from './settings/speech-input-preferences';
import { TimezonePreference } from './settings/timezone-preference';
import { UpdateTab } from './settings/update-tab';
import { ExperimentalTab } from './settings/experimental-tab';

// Empty default means "use the server-side AGENTTEAMS_CONTROLLER_URL" so the same
// image works in embedded (localhost) and Kubernetes (in-cluster) modes.
const DEFAULT_URL =
  (typeof process !== 'undefined' && process.env.NEXT_PUBLIC_AGENTTEAMS_CONTROLLER_URL) ||
  '';

export function SettingsPage() {
  const {
    controllerUrl,
    setControllerUrl,
    isConnected,
    isChecking,
    connectionError,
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

  const { mode } = useDeploymentMode();
  const { data: version } = useVersion();
  const { data: infrastructure } = useInfrastructure();

  const [tempUrl, setTempUrl] = useState(controllerUrl);
  const [speechConfigRevision, setSpeechConfigRevision] = useState(0);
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

  useEffect(() => {
    // Pause reconnect while editing the connection, including direct links.
    useAgentTeamsStore.setState({ settingsOpen: true });
    return () => { useAgentTeamsStore.setState({ settingsOpen: false }); };
  }, []);

  const handleSave = () => {
    setControllerUrl(tempUrl);
    toast.success('连接设置已保存');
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
          setTestResult({ success: false, latency, error: '响应异常', timestamp: Date.now() });
        }
      } else {
        setTestResult({ success: false, latency, error: `HTTP ${res.status}`, timestamp: Date.now() });
      }
    } catch (err) {
      const latency = Math.round(performance.now() - start);
      const message = err instanceof Error ? err.message : '连接失败';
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
    <section aria-label="设置" className="mx-auto w-full max-w-6xl py-3 sm:py-6">
      <h1 className="sr-only">设置</h1>
      <Tabs defaultValue="connection" className="w-full gap-3">
          <TabsList aria-label="设置分类" data-settings-tabs="" className="grid h-auto w-full shrink-0 grid-cols-4 gap-x-1 rounded-none border-b bg-transparent p-0 sm:h-auto md:flex md:flex-wrap md:gap-x-4">
            {([
              ['connection', '连接', Link2],
              ['files', '任务文件', Files],
              ['chat', '聊天', MessageCircle],
              ['client', '客户端', Cpu],
              ['backends', '后端', Server],
              ['theme', '外观', Palette],
              ['plugins', '插件', Puzzle],
              ['updates', '更新', History],
              ['experimental', '实验性', FlaskConical],
            ] as const).map(([id, label, Icon]) => (id !== 'client' || isStateless) && (id !== 'files' || isL1) && (
              <TabsTrigger key={id} value={id}
                className="h-11 min-w-0 gap-1 rounded-none border-0 border-b-2 border-transparent px-1 max-sm:flex-col max-sm:gap-0 max-sm:text-xs hover:text-emerald-700 focus-visible:ring-inset data-[state=active]:border-emerald-600 data-[state=active]:bg-transparent data-[state=active]:text-emerald-700 data-[state=active]:shadow-none md:h-12 md:min-w-fit md:gap-2 md:px-3 dark:data-[state=active]:border-emerald-400 dark:data-[state=active]:bg-transparent dark:data-[state=active]:text-emerald-400">
                <Icon className="size-4" />{label}
              </TabsTrigger>
            ))}
          </TabsList>

          {isL1 && <TabsContent value="files" className="py-4"><TaskFileSettings /></TabsContent>}
          <TabsContent value="chat" className="space-y-4 py-4">
            <ChatInputSettings />
            <TimezonePreference />
            <div className="space-y-3 rounded-lg border p-4">
              <SpeechInputPreferences key={speechConfigRevision} className="space-y-3" />
              {isL1 && (
                <SpeechSettings canManage onSaved={() => setSpeechConfigRevision(revision => revision + 1)} />
              )}
            </div>
          </TabsContent>

          <TabsContent value="updates" className="py-4">
            <UpdateTab />
          </TabsContent>

          {isStateless && (
            <TabsContent value="client" className="py-4">
              <ClientConfigTab />
            </TabsContent>
          )}

          <TabsContent value="connection" className="space-y-8 py-4">
            {isL1 && <EntryCertificate />}
            <section aria-label="服务地址">
              <h2 className="mb-2 text-xl font-semibold">服务地址</h2>
              <details className="group/service border-b">
                <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 py-3 text-sm hover:text-primary [&::-webkit-details-marker]:hidden">
                  <Server className="size-4 shrink-0" />
                  <span className="shrink-0 font-medium">Controller 地址</span>
                  <span className="ml-auto truncate text-muted-foreground">{connectionError ? '连接异常' : (isL1 && controllerUrl) || '使用默认地址'}</span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open/service:rotate-90" />
                </summary>
                <div className="max-w-3xl space-y-4 py-4 sm:pl-7">
                  {/* Controller URL — L1 only (F1b): the per-request ?controllerUrl=
                      override is ignored server-side for non-admin sessions, so the
                      field is hidden for them instead of silently mis-tested. */}
                  {isL1 ? (
                    <div className="space-y-2">
                      <Label htmlFor="controller-url">Controller 地址</Label>
                      <div className="flex gap-2">
                        <Input
                          id="controller-url"
                          value={tempUrl}
                          onChange={(e) => { setTempUrl(e.target.value); setTestResult(null); }}
                          placeholder="留空以使用服务端配置 (AGENTTEAMS_CONTROLLER_URL)"
                          className="flex-1"
                        />
                        <Button variant="outline" size="icon" onClick={handleReset} title="重置为默认">
                          <RotateCcw className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      后端地址由管理员（L1）在「后端」页统一配置；当前身份不支持按请求覆盖 Controller 地址。
                    </p>
                  )}

                  {/* Connection Status */}
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-muted-foreground">连接状态：</span>
                    <ConnectionStatus isConnected={isConnected} mode={mode} versionString={version?.controller} />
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
                      <span className="text-sm text-muted-foreground">连接延迟：</span>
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
                        上次连接: {new Date(lastConnectedAt).toLocaleTimeString('zh-CN')}
                      </span>
                    </div>
                  )}

                  {/* Auto Reconnect */}
                  <div className="flex items-center justify-between">
                    <div>
                      <Label>自动重连</Label>
                      <p className="text-xs text-muted-foreground">断开连接时自动尝试重连（全局生效）</p>
                    </div>
                    <Switch
                      aria-label="自动重连"
                      checked={autoReconnect}
                      onCheckedChange={setAutoReconnect}
                    />
                  </div>

                  {/* Reconnect Interval */}
                  {autoReconnect && (
                    <div className="space-y-2 pl-1">
                      <Label className="text-xs text-muted-foreground">重连间隔 (秒)</Label>
                      <Input
                        aria-label="重连间隔（秒）"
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
                        <Label className="text-sm">连接历史</Label>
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
                              {new Date(attempt.timestamp).toLocaleTimeString('zh-CN')}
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
                  {/* Test Result */}
                  {testResult && (
                    <div className="shrink-0 rounded-lg border p-3 space-y-1">
                      <div className="flex items-center gap-2">
                        {testResult.success ? (
                          <Badge variant="default" className="gap-1">
                            <Wifi className="w-3 h-3" />
                            测试成功
                          </Badge>
                        ) : (
                          <Badge variant="destructive" className="gap-1">
                            <WifiOff className="w-3 h-3" />
                            测试失败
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
                        测试地址: {tempUrl} · {new Date(testResult.timestamp).toLocaleTimeString('zh-CN')}
                      </p>
                    </div>
                  )}

                    <div className="flex justify-end gap-2">
                      <Button variant="outline" onClick={handleTest} disabled={isTesting}>
                        {isTesting ? (
                          <Loader2 className="w-4 h-4 mr-1 animate-spin" />
                        ) : (
                          <Wifi className="w-4 h-4 mr-1" />
                        )}
                        测试连接
                      </Button>
                      {isL1 && <Button onClick={handleSave}>保存</Button>}
                    </div>
                </div>
              </details>
              <details className="group/service border-b">
                <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 py-3 text-sm hover:text-primary [&::-webkit-details-marker]:hidden">
                  <MessageCircle className="size-4 shrink-0" />
                  <span className="shrink-0 font-medium">Matrix 地址</span>
                  <span className="ml-auto truncate text-muted-foreground">{homeserverUrl || (isConnected ? '未获取到地址' : '等待连接')}</span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open/service:rotate-90" />
                </summary>
                <div className="max-w-3xl space-y-4 py-4 sm:pl-7">
                  {/* Matrix Homeserver URL */}
                  <div className="space-y-2">
                    <Label className="flex items-center gap-2">
                      <Server className="w-3.5 h-3.5" />
                      Matrix Homeserver
                    </Label>
                    {homeserverUrl ? (
                      <Input
                        aria-label="Matrix Homeserver"
                        value={homeserverUrl}
                        readOnly
                        className="bg-muted text-muted-foreground"
                      />
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        {isConnected ? '未从基础设施 API 获取到 Homeserver 地址' : '连接 Controller 后自动获取'}
                      </p>
                    )}
                  </div>
                </div>
              </details>
            </section>
            {isL1 && <NetworkGuide />}
          </TabsContent>

          <TabsContent value="backends" className="space-y-6 py-4">
            <BackendTab />
          </TabsContent>

          <TabsContent value="theme" className="py-4">
            <ThemeTab />
          </TabsContent>

          <TabsContent value="plugins" className="py-4">
            <div className="space-y-6">
              <PluginsTab />
            </div>
          </TabsContent>

          <TabsContent value="experimental" className="py-4">
            <ExperimentalTab />
          </TabsContent>
        </Tabs>

    </section>
  );
}
