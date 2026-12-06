'use client';

// "QwenPaw × QwenCode bridge" install/update row inside the QwenCode card of the Coding CLI panel.
//
// Matches the workbench QwenCodeBridgeSection (release-1669) item by item: status label +
// channel select (stable/beta/alpha, default stable) + version dropdown + a single install/update/downgrade
// button — no button rendered per version. Pure logic is in @/lib/qwen-code-bridge (unit-testable).
//
// Visibility: rendered only for the QwenPaw runtime (otherwise the whole block is absent, no disabled placeholder).
// Data plane: GET /millforge/index (index, module key qwenpaw-qwencode-bridge) +
// GET /workers/{name}/plugins (installed, plugin id qwen-code-bridge) +
// POST /workers/{name}/plugins/install (install).

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Loader2, RefreshCw } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { agentteamsApi, type WorkerRuntime } from '@/lib/agentteams-api';
import { ApiError, formatErrorMessage } from '@/lib/api-error';
import {
  BRIDGE_CHANNELS,
  BRIDGE_DEFAULT_CHANNEL,
  BRIDGE_MODULE_KEY,
  BRIDGE_REF,
  BRIDGE_REPO,
  BRIDGE_SOURCE,
  bridgeDirection,
  bridgeHasAction,
  bridgeInstallBody,
  bridgeInstallErrorText,
  bridgeInstalledVersion,
  bridgeModuleFromIndex,
  bridgeOptions,
  bridgeState,
  bridgeVersions,
  showQwenCodeBridge,
  type BridgeChannel,
  type BridgeModule,
  type BridgeState,
} from '@/lib/qwen-code-bridge';
import { toast } from 'sonner';
import { $t } from '@/lib/i18n';

type Props = {
  workerName: string;
  runtime?: WorkerRuntime;
  /** Notify the parent after successful install/update (drawer refreshes detail). */
  onChanged?: () => void;
};

const STATUS_LABEL: Record<BridgeState, string> = {
  get 'not-installed'() { return $t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.STATUS_LABEL.1'); },
  get 'update-available'() { return $t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.STATUS_LABEL.2'); },
  get 'up-to-date'() { return $t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.STATUS_LABEL.3'); },
  get ahead() { return $t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.STATUS_LABEL.4'); },
  get 'no-versions'() { return $t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.STATUS_LABEL.5'); },
};

const STATUS_CLASS: Record<BridgeState, string> = {
  'not-installed': 'border-transparent bg-muted text-muted-foreground',
  'update-available': 'border-transparent bg-status-waiting/15 text-status-waiting',
  'up-to-date': 'border-transparent bg-status-done/15 text-status-done',
  ahead: 'border-transparent bg-status-info/15 text-status-info',
  'no-versions': 'border-transparent bg-muted text-muted-foreground',
};

/** Non-qwenpaw renders nothing: the outer layer only decides; state/requests live in the inner component. */
export function WorkerQwenCodeBridgeCard(props: Props) {
  if (!showQwenCodeBridge(props.runtime)) return null;
  return <QwenCodeBridgeBody workerName={props.workerName} onChanged={props.onChanged} />;
}

function QwenCodeBridgeBody({ workerName, onChanged }: Omit<Props, 'runtime'>) {
  const [channel, setChannel] = useState<BridgeChannel>(BRIDGE_DEFAULT_CHANNEL);
  const [module, setModule] = useState<BridgeModule | null>(null);
  const [indexLoading, setIndexLoading] = useState(true);
  const [indexError, setIndexError] = useState('');
  const [installed, setInstalled] = useState<string | null>(null);
  const [pluginsNote, setPluginsNote] = useState('');
  const [selectedVersion, setSelectedVersion] = useState('');
  const [busy, setBusy] = useState(false);
  const [installError, setInstallError] = useState('');
  const aliveRef = useRef(true);
  const indexReqRef = useRef(0);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const loadPlugins = useCallback(async () => {
    try {
      const plugins = await agentteamsApi.getWorkerPlugins(workerName);
      if (!aliveRef.current) return;
      setPluginsNote('');
      setInstalled(bridgeInstalledVersion(plugins));
    } catch (err) {
      if (!aliveRef.current) return;
      setInstalled(null);
      setPluginsNote(
        err instanceof ApiError && (err.status === 404 || err.status === 403)
          ? $t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.1')
          : $t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.2', formatErrorMessage(err)),
      );
    }
  }, [workerName]);

  const loadIndex = useCallback(async (target: BridgeChannel) => {
    const reqId = indexReqRef.current + 1;
    indexReqRef.current = reqId;
    setIndexLoading(true);
    setIndexError('');
    try {
      const index = await agentteamsApi.getMillforgeIndex({
        source: BRIDGE_SOURCE,
        repo: BRIDGE_REPO,
        ref: BRIDGE_REF,
        channel: target,
      });
      if (!aliveRef.current || reqId !== indexReqRef.current) return;
      setModule(bridgeModuleFromIndex(index));
    } catch (err) {
      if (!aliveRef.current || reqId !== indexReqRef.current) return;
      setModule(null);
      setIndexError(formatErrorMessage(err, $t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.3')));
    } finally {
      if (aliveRef.current && reqId === indexReqRef.current) setIndexLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPlugins();
  }, [loadPlugins]);

  // Channel switch: refetch that channel's index and reset version selection (no whole-card reload).
  useEffect(() => {
    setSelectedVersion('');
    setInstallError('');
    void loadIndex(channel);
  }, [channel, loadIndex]);

  const versions = bridgeVersions(module);
  const state = bridgeState({ installedVersion: installed, versions, latest: module?.latest });
  const options = bridgeOptions(versions, installed);
  const defaultVersion = options.find((option) => option.defaultSelected)?.version ?? '';
  const activeVersion =
    options.find((option) => option.version === selectedVersion && !option.disabled)?.version ??
    defaultVersion;
  const target = versions.find((version) => version.version === activeVersion) ?? null;
  const direction = bridgeDirection(activeVersion, installed);
  const actionLabel =
    direction === 'update' ? $t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.4') : direction === 'downgrade' ? $t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.5') : $t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.6');
  const selectable = options.some((option) => !option.disabled);

  const doInstall = async () => {
    if (!target || busy) return;
    setBusy(true);
    setInstallError('');
    const currentDirection = bridgeDirection(target.version, installed);
    try {
      await agentteamsApi.installWorkerPlugin(workerName, bridgeInstallBody(target, channel));
      if (!aliveRef.current) return;
      setInstalled(target.version);
      toast.success(
        currentDirection === 'update'
          ? $t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.doInstall.1', target.version)
          : currentDirection === 'downgrade'
            ? $t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.doInstall.2', target.version)
            : $t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.doInstall.3', target.version),
      );
      onChanged?.();
      // After a successful write, refetch the installed list; if refresh fails keep this install's version and refetch on next expand.
      try {
        const plugins = await agentteamsApi.getWorkerPlugins(workerName);
        if (aliveRef.current) {
          setInstalled(bridgeInstalledVersion(plugins) ?? target.version);
        }
      } catch {
        // Keep the optimistic value
      }
    } catch (err) {
      if (!aliveRef.current) return;
      const status = err instanceof ApiError ? err.status : 0;
      const text = bridgeInstallErrorText(status, err instanceof Error ? err.message : '');
      setInstallError(text);
      toast.error(text);
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  };

  return (
    <Card className="gap-0 py-0" aria-label={$t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.7')}>
      <CardContent className="space-y-2 p-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold">{$t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.8')}</span>
          <span className="truncate font-mono text-xs text-muted-foreground">
            {BRIDGE_MODULE_KEY}
          </span>
          <span className="ml-auto flex items-center gap-1">
            {indexLoading ? (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                {$t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.9')}
              </span>
            ) : (
              <Badge className={`text-xs ${STATUS_CLASS[state]}`} aria-label={$t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.10')}>
                {state === 'ahead' && installed
                  ? $t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.11', installed)
                  : STATUS_LABEL[state]}
              </Badge>
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">{$t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.12')}</span>
          <Select
            value={channel}
            onValueChange={(value) => setChannel(value as BridgeChannel)}
            disabled={busy}
          >
            <SelectTrigger size="sm" className="min-w-28 text-xs" aria-label={$t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.13')}>
              {/* Pass children directly: Radix won't backfill the selected item text if the dropdown was never opened */}
              <SelectValue>{channel}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {BRIDGE_CHANNELS.map((item) => (
                <SelectItem key={item} value={item} className="text-xs">
                  {item}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="ghost"
            size="sm"
            className="px-3 text-xs"
            disabled={busy || indexLoading}
            onClick={() => void loadIndex(channel)}
          >
            <RefreshCw className="mr-1 h-3 w-3" aria-hidden="true" />
            {$t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.14')}
          </Button>
        </div>

        {!indexLoading && state === 'ahead' && (
          <p className="text-xs text-muted-foreground">
            {$t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.15')}{installed}{$t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.16', module?.latest ?? '—')}
          </p>
        )}

        {!indexLoading && state === 'no-versions' && (
          <p className="text-xs text-muted-foreground">
            {installed ? $t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.17', installed) : $t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.18')}
          </p>
        )}

        {indexError && (
          <Alert variant="destructive" className="p-2">
            <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <AlertTitle className="flex flex-wrap items-center gap-2 text-xs">
              {$t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.19')}
              <Button
                variant="outline"
                size="sm"
                className="px-3 text-xs"
                disabled={busy || indexLoading}
                onClick={() => void loadIndex(channel)}
              >
                {$t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.20')}
              </Button>
            </AlertTitle>
            <AlertDescription className="text-xs">{indexError}</AlertDescription>
          </Alert>
        )}

        {pluginsNote && <p className="text-xs text-muted-foreground">{pluginsNote}</p>}

        {!indexLoading && bridgeHasAction(state) && selectable && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Select
              value={activeVersion || undefined}
              onValueChange={setSelectedVersion}
              disabled={busy}
            >
              <SelectTrigger size="sm" className="w-full text-xs sm:flex-1" aria-label={$t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.21')}>
                <SelectValue placeholder={$t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.22')}>
                  {activeVersion || undefined}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {options.map((option) => (
                  <SelectItem
                    key={option.version}
                    value={option.version}
                    disabled={option.disabled}
                    className="text-xs"
                  >
                    {option.current
                      ? $t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.23', option.version)
                      : option.disabled
                        ? $t('components.dashboard.sections.workers.worker-qwen-code-bridge-card.QwenCodeBridgeBody.24', option.version)
                        : option.version}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              className="h-11 w-full text-sm sm:w-auto"
              disabled={busy || !activeVersion}
              aria-busy={busy}
              onClick={() => void doInstall()}
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Check className="h-4 w-4" aria-hidden="true" />
              )}
              {actionLabel}
              {target ? ` ${target.version}` : ''}
            </Button>
          </div>
        )}

        {installError && (
          <p className="flex items-start gap-2 text-xs text-destructive">
            <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
            {installError}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
