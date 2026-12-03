'use client';

import { useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Puzzle,
  Loader2,
  Trash2,
  RefreshCw,
  DownloadCloud,
  Upload,
  FileJson,
  AlertTriangle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { selectPluginList, usePluginRegistry } from '@/lib/plugins/registry';
import { pluginManager } from '@/lib/plugins/manager';
import { apiUrl } from '@/lib/api-base';
import {
  EXTENSION_POINT_LABELS,
  type ExtensionPointId,
  type PluginRecord,
} from '@/lib/plugins/types';
import { $t } from '@/lib/i18n';

/**
 * Settings → 插件 tab: install / enable / disable / uninstall plugins and
 * inspect their status.
 */

const STATUS_LABELS: Record<PluginRecord['status'], string> = {
  get installed() { return $t('components.dashboard.settings.plugins-tab.STATUS_LABELS.1'); },
  get enabled() { return $t('components.dashboard.settings.plugins-tab.STATUS_LABELS.2'); },
  get active() { return $t('components.dashboard.settings.plugins-tab.STATUS_LABELS.3'); },
  get disabled() { return $t('components.dashboard.settings.plugins-tab.STATUS_LABELS.4'); },
  get error() { return $t('components.dashboard.settings.plugins-tab.STATUS_LABELS.5'); },
};

export function PluginsTab() {
  const records = usePluginRegistry((s) => s.records);
  const disabledIds = usePluginRegistry((s) => s.disabledIds);
  const ready = usePluginRegistry((s) => s.ready);
  const [installUrl, setInstallUrl] = useState('');
  const [installing, setInstalling] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const plugins = selectPluginList({ records });

  const handleInstall = async () => {
    const url = installUrl.trim();
    if (!url) return;
    setInstalling(true);
    try {
      const record = await pluginManager.installFromUrl(url);
      toast.success($t('components.dashboard.settings.plugins-tab.handleInstall.1', record.manifest.name));
      setInstallUrl('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : $t('components.dashboard.settings.plugins-tab.handleInstall.2'));
    } finally {
      setInstalling(false);
    }
  };

  const handleUploadPackage = async (file: File) => {
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch(apiUrl('/api/dashboard/plugins'), {
        method: 'POST',
        credentials: 'same-origin',
        body: form,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || $t('components.dashboard.settings.plugins-tab.handleUploadPackage.1', res.status));
      }
      if (!data?.manifestUrl) {
        throw new Error($t('components.dashboard.settings.plugins-tab.handleUploadPackage.2'));
      }
      const record = await pluginManager.installFromUrl(data.manifestUrl, { persist: false });
      toast.success($t('components.dashboard.settings.plugins-tab.handleUploadPackage.3', record.manifest.name));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : $t('components.dashboard.settings.plugins-tab.handleUploadPackage.4'));
    }
  };

  const handleDownloadManifest = (record: PluginRecord) => {
    const manifest = record.manifest;
    const blob = new Blob([JSON.stringify(manifest, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${manifest.id}-${manifest.version}.plugin.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success($t('components.dashboard.settings.plugins-tab.handleDownloadManifest.1', manifest.name));
  };

  const handleToggle = async (record: PluginRecord, nextEnabled: boolean) => {
    setBusyId(record.manifest.id);
    try {
      if (nextEnabled) {
        await pluginManager.enable(record.manifest.id);
        const after = usePluginRegistry.getState().records[record.manifest.id];
        if (after?.status === 'error') {
          toast.error($t('components.dashboard.settings.plugins-tab.handleToggle.2', after.error ?? $t('components.dashboard.settings.plugins-tab.handleToggle.1')));
        } else {
          toast.success($t('components.dashboard.settings.plugins-tab.handleToggle.3', record.manifest.name));
        }
      } else {
        await pluginManager.disable(record.manifest.id);
        toast.success($t('components.dashboard.settings.plugins-tab.handleToggle.4', record.manifest.name));
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleUninstall = async (record: PluginRecord) => {
    setBusyId(record.manifest.id);
    try {
      await pluginManager.uninstall(record.manifest.id);
      toast.success($t('components.dashboard.settings.plugins-tab.handleUninstall.1', record.manifest.name));
    } finally {
      setBusyId(null);
    }
  };

  const handleReload = async (record: PluginRecord) => {
    setBusyId(record.manifest.id);
    try {
      await pluginManager.reload(record.manifest.id);
      toast.success($t('components.dashboard.settings.plugins-tab.handleReload.1', record.manifest.name));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Install from URL */}
      <div className="space-y-2">
        <Label className="flex items-center gap-2">
          <DownloadCloud className="w-3.5 h-3.5" />
          {$t('components.dashboard.settings.plugins-tab.PluginsTab.1')}
        </Label>
        <div className="flex gap-2">
          <Input
            value={installUrl}
            onChange={(e) => setInstallUrl(e.target.value)}
            placeholder="https://example.com/my-plugin/plugin.json"
            className="flex-1"
          />
          <Button onClick={() => void handleInstall()} disabled={installing || !installUrl.trim()}>
            {installing ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : null}
            {$t('components.dashboard.settings.plugins-tab.PluginsTab.2')}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {$t('components.dashboard.settings.plugins-tab.PluginsTab.3')}
        </p>
      </div>

      {/* Upload plugin package (zip) */}
      <div className="space-y-2">
        <Label className="flex items-center gap-2">
          <Upload className="w-3.5 h-3.5" />
          {$t('components.dashboard.settings.plugins-tab.PluginsTab.4')}
        </Label>
        <div className="flex gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".zip,application/zip"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleUploadPackage(file);
              e.target.value = '';
            }}
          />
          <Button
            variant="outline"
            className="flex-1"
            onClick={() => fileInputRef.current?.click()}
          >
            <FileJson className="w-3.5 h-3.5 mr-1" />
            {$t('components.dashboard.settings.plugins-tab.PluginsTab.5')}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {$t('components.dashboard.settings.plugins-tab.PluginsTab.6')}
        </p>
      </div>

      {/* Plugin list */}
      <div className="space-y-2">
        <Label className="flex items-center gap-2">
          <Puzzle className="w-3.5 h-3.5" />
          {$t('components.dashboard.settings.plugins-tab.PluginsTab.7', plugins.length)}
        </Label>

        {!ready && (
          <p className="text-xs text-muted-foreground flex items-center gap-1.5">
            <Loader2 className="w-3 h-3 animate-spin" />
            {$t('components.dashboard.settings.plugins-tab.PluginsTab.8')}
          </p>
        )}

        {plugins.length === 0 && ready && (
          <p className="text-xs text-muted-foreground">{$t('components.dashboard.settings.plugins-tab.PluginsTab.9')}</p>
        )}

        {plugins.map((record) => {
          const { manifest } = record;
          const enabled = !disabledIds.includes(manifest.id);
          const busy = busyId === manifest.id;
          return (
            <div
              key={manifest.id}
              className="rounded-lg border p-3 space-y-2"
              data-testid={`plugin-row-${manifest.id}`}
            >
              <div className="flex items-center gap-2">
                <span className="font-medium text-sm flex-1 truncate">
                  {manifest.name}
                  <span className="text-xs text-muted-foreground ml-2">
                    v{manifest.version}
                  </span>
                </span>
                <Badge
                  variant={record.status === 'error' ? 'destructive' : 'outline'}
                  className="text-xs"
                >
                  {STATUS_LABELS[record.status]}
                </Badge>
                <Badge variant="secondary" className="text-xs">
                  {record.source.kind === 'bundled' ? $t('components.dashboard.settings.plugins-tab.PluginsTab.10') : 'URL'}
                </Badge>
                <Switch
                  checked={enabled}
                  disabled={busy}
                  onCheckedChange={(next) => void handleToggle(record, next)}
                  aria-label={$t('components.dashboard.settings.plugins-tab.PluginsTab.11', manifest.name)}
                />
              </div>

              {manifest.description && (
                <p className="text-xs text-muted-foreground">{manifest.description}</p>
              )}

              <div className="flex flex-wrap items-center gap-1">
                {(manifest.extensionPoints ?? []).map((point) => (
                  <Badge key={point} variant="outline" className="text-xs px-1 h-4">
                    {EXTENSION_POINT_LABELS[point as ExtensionPointId] ?? point}
                  </Badge>
                ))}
                <span className="ml-auto flex gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => handleDownloadManifest(record)}
                    title={$t('components.dashboard.settings.plugins-tab.PluginsTab.12')}
                  >
                    <DownloadCloud className="w-3.5 h-3.5" />
                  </Button>
                  {record.source.kind === 'url' && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      disabled={busy}
                      onClick={() => void handleReload(record)}
                      title={$t('components.dashboard.settings.plugins-tab.PluginsTab.13')}
                    >
                      {busy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                    </Button>
                  )}
                  {record.source.kind === 'url' && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-destructive"
                      disabled={busy}
                      onClick={() => void handleUninstall(record)}
                      title={$t('components.dashboard.settings.plugins-tab.PluginsTab.14')}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </span>
              </div>

              {record.status === 'error' && record.error && (
                <p className="text-xs text-destructive flex items-start gap-1">
                  <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" />
                  <span className="break-all">{record.error}</span>
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
