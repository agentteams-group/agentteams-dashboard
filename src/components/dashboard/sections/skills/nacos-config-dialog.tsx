'use client';

import { useDashboardLocale } from '@/lib/dashboard-locale';
import { useState, useCallback } from 'react';
import { Save, RefreshCw, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { useNacosConfig, useUpdateNacosConfig, useNacosSync } from '@/hooks/use-nacos-config';
import type { NacosConfig } from '@/lib/skill-center-types';

interface NacosConfigDialogProps {
  open: boolean;
  onOpenChange: (_open: boolean) => void;
}

export function NacosConfigDialog({ open, onOpenChange }: NacosConfigDialogProps) {
  const { data: config } = useNacosConfig();

  const configKey = config
    ? JSON.stringify([
        config.registryUrl,
        config.namespace,
        config.alias,
        config.protocol,
        config.apiPrefix,
        config.mode,
        config.username,
        config.password,
      ])
    : 'empty';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <NacosConfigDialogContent
          key={configKey}
          config={config}
          onOpenChange={onOpenChange}
        />
      )}
    </Dialog>
  );
}

interface NacosConfigDialogContentProps {
  config: NacosConfig | null | undefined;
  onOpenChange: (_open: boolean) => void;
}

function NacosConfigDialogContent({ config, onOpenChange }: NacosConfigDialogContentProps) {
  const { t: translate } = useDashboardLocale();
  const updateMutation = useUpdateNacosConfig();
  const syncMutation = useNacosSync();

  const [registryUrl, setRegistryUrl] = useState(config?.registryUrl || '');
  const [namespace, setNamespace] = useState(config?.namespace || 'public');
  const [alias, setAlias] = useState(config?.alias || '');
  const [protocol, setProtocol] = useState<'http' | 'https'>(config?.protocol || 'http');
  const [apiPrefix, setApiPrefix] = useState(config?.apiPrefix ?? '/nacos');
  const [mode, setMode] = useState<'services' | 'skills'>(config?.mode || 'services');
  const [username, setUsername] = useState(config?.username || '');
  const [password, setPassword] = useState(config?.password || '');

  const handleSave = useCallback(async () => {
    await updateMutation.mutateAsync({
      registryUrl,
      namespace,
      alias: alias || undefined,
      protocol,
      apiPrefix: apiPrefix ?? '/nacos',
      mode,
      username: username || undefined,
      password: password || undefined,
    });
  }, [registryUrl, namespace, alias, protocol, apiPrefix, mode, username, password, updateMutation]);

  const handleSync = useCallback(async () => {
    await syncMutation.mutateAsync();
  }, [syncMutation]);

  const handleClose = useCallback(() => {
    onOpenChange(false);
  }, [onOpenChange]);

  const isReady = !!registryUrl && !updateMutation.isPending;

  return (
    <DialogContent className="sm:max-w-lg max-w-[95vw]">
        <DialogHeader>
          <DialogTitle>{translate('Nacos 注册中心配置')}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <Label>{translate('注册中心 URL *')}</Label>
            <Input
              value={registryUrl}
              onChange={(e) => setRegistryUrl(e.target.value)}
              placeholder="nacos://host:port/namespace"
            />
            <p className="text-xs text-muted-foreground">
              {translate('格式：nacos://host:port/namespace')}
            </p>
          </div>

          <div className="space-y-2">
            <Label>{translate('显示别名')}</Label>
            <Input
              value={alias}
              onChange={(e) => setAlias(e.target.value)}
              placeholder={translate('例如：公司 Nacos')}
            />
            <p className="text-xs text-muted-foreground">
              {translate('列表中使用简短别名代替长 URL')}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>{translate('协议')}</Label>
              <Select value={protocol} onValueChange={(v) => setProtocol(v as 'http' | 'https')}>
                <SelectTrigger className="w-full min-w-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="http">HTTP</SelectItem>
                  <SelectItem value="https">HTTPS</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>{translate('模式')}</Label>
              <Select value={mode} onValueChange={(v) => setMode(v as 'services' | 'skills')}>
                <SelectTrigger className="w-full min-w-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="services">{translate('服务发现 (Nacos 2.x)')}</SelectItem>
                  <SelectItem value="skills">{translate('Skill 注册中心 (Nacos 3.2+)')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {mode === 'services' && (
            <div className="space-y-2">
              <Label>{translate('API 路径前缀')}</Label>
              <Input
                value={apiPrefix}
                onChange={(e) => setApiPrefix(e.target.value)}
                placeholder="/nacos"
              />
              <p className="text-xs text-muted-foreground">
                {translate('默认 /nacos，某些部署为 /')}
              </p>
            </div>
          )}

          <div className="space-y-2">
            <Label>{translate('命名空间')}</Label>
            <Input
              value={namespace}
              onChange={(e) => setNamespace(e.target.value)}
              placeholder="public"
            />
          </div>

          <div className="space-y-2">
            <Label>{translate('用户名（可选）')}</Label>
            <Input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="nacos"
            />
          </div>

          <div className="space-y-2">
            <Label>{translate('密码（可选）')}</Label>
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="********"
            />
          </div>

          {config?.lastSyncStatus && (
            <div className="flex items-center gap-2 text-xs">
              <Badge variant={config.lastSyncStatus === 'success' ? 'secondary' : 'destructive'}>
                {config.lastSyncStatus === 'success' ? translate('上次同步成功') : translate('上次同步失败')}
              </Badge>
              {config.lastSyncAt && (
                <span className="text-muted-foreground">
                  {new Date(config.lastSyncAt).toLocaleString('zh-CN')}
                </span>
              )}
            </div>
          )}

          {config?.lastSyncError && (
            <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <p className="whitespace-pre-line">{config.lastSyncError}</p>
            </div>
          )}

          {updateMutation.isError && (
            <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <p>{updateMutation.error?.message ?? translate('保存失败')}</p>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={handleClose}>
            {translate('取消')}
          </Button>
          <Button
            variant="outline"
            onClick={handleSync}
            disabled={syncMutation.isPending || !config}
          >
            {syncMutation.isPending ? (
              <RefreshCw className="h-4 w-4 mr-1 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4 mr-1" />
            )}
            {translate('同步')}
          </Button>
          <Button onClick={handleSave} disabled={!isReady || updateMutation.isPending}>
            {updateMutation.isPending ? (
              <>
                <Save className="mr-2 h-4 w-4 animate-pulse" />
                {translate('保存中...')}
              </>
            ) : (
              <>
                <Save className="mr-2 h-4 w-4" />
                {translate('保存')}
              </>
            )}
          </Button>
        </DialogFooter>
    </DialogContent>
  );
}
