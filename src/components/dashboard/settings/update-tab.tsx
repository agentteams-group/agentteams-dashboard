'use client';

import {
  AlertCircle,
  ArrowUpCircle,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useUpdateCheck } from '@/hooks/use-update-check';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { $t, getLocale } from '@/lib/i18n';

/**
 * 「设置 → 更新」tab: shows the page's own build identity and runs the
 * manual update check (stale-page detection + upstream release advisory).
 * Admins (dashboard level 3 = CR L1) additionally get the in-app hot patch
 * action — download the latest release bundle, hot-swap the app files, and
 * let the supervisor restart the process, with the page polling until the
 * new build is live.
 */
export function UpdateTab() {
  const { state, check, applyUpdate, updateContainer, pageBuildId, pageBuiltAt, pageVersion } =
    useUpdateCheck();
  const userLevel = useAgentTeamsStore((s) => s.userLevel);
  const isAdmin = userLevel >= 3;

  return (
    <div className="space-y-5 py-4">
      <div className="space-y-1.5">
        <p className="text-sm font-medium">{$t('components.dashboard.settings.update-tab.UpdateTab.1')}</p>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="outline" className="font-mono text-xs">
            v{pageVersion}
          </Badge>
          <Badge variant="outline" className="font-mono text-xs">
            {pageBuildId.slice(0, 16)}
          </Badge>
          {pageBuiltAt && (
            <span>{$t('components.dashboard.settings.update-tab.UpdateTab.2', new Date(pageBuiltAt).toLocaleString(getLocale()))}</span>
          )}
        </div>
      </div>

      <div className="space-y-3">
        <Button size="sm" onClick={check} disabled={state.phase === 'checking'}>
          {state.phase === 'checking' ? (
            <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
          ) : (
            <RefreshCw className="w-4 h-4 mr-1.5" />
          )}
          {$t('components.dashboard.settings.update-tab.UpdateTab.3')}
        </Button>

        {state.phase === 'uptodate' && (
          <p className="flex items-center gap-1.5 text-sm text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="w-4 h-4" />
            {$t('components.dashboard.settings.update-tab.UpdateTab.4')}
          </p>
        )}

        {state.phase === 'update-available' && (
          <div className="space-y-2 rounded-md border border-amber-500/40 bg-amber-500/5 p-3">
            <p className="flex items-center gap-1.5 text-sm font-medium">
              <ArrowUpCircle className="w-4 h-4 text-amber-500" />
              {$t('components.dashboard.settings.update-tab.UpdateTab.5', state.serverVersion ? ` v${state.serverVersion}` : '')}
            </p>
            <p className="text-xs break-all text-muted-foreground font-mono">
              {$t('components.dashboard.settings.update-tab.UpdateTab.6', state.serverBuildId.slice(0, 16), state.builtAt ? ` · ${new Date(state.builtAt).toLocaleString(getLocale())}` : '')}
            </p>
            <Button size="sm" onClick={applyUpdate}>
              <Download className="w-4 h-4 mr-1.5" />
              {$t('components.dashboard.settings.update-tab.UpdateTab.7')}
            </Button>
          </div>
        )}

        {state.phase === 'upstream-available' && (
          <div className="space-y-2 rounded-md border border-blue-500/40 bg-blue-500/5 p-3">
            <p className="flex items-center gap-1.5 text-sm font-medium">
              <ArrowUpCircle className="w-4 h-4 text-blue-500" />
              {$t('components.dashboard.settings.update-tab.UpdateTab.8', state.latestVersion)}
            </p>
            <p className="text-xs text-muted-foreground">
              {isAdmin
                ? $t('components.dashboard.settings.update-tab.UpdateTab.9')
                : $t('components.dashboard.settings.update-tab.UpdateTab.10')}
            </p>
            {isAdmin && (
              <Button size="sm" onClick={updateContainer}>
                <ArrowUpCircle className="w-4 h-4 mr-1.5" />
                {$t('components.dashboard.settings.update-tab.UpdateTab.11')}
              </Button>
            )}
          </div>
        )}

        {state.phase === 'updating' && (
          <div className="space-y-1 rounded-md border border-amber-500/40 bg-amber-500/5 p-3">
            <p className="flex items-center gap-2 text-sm font-medium">
              <Loader2 className="w-4 h-4 animate-spin text-amber-500" />
              {$t('components.dashboard.settings.update-tab.UpdateTab.12')}
            </p>
            <p className="text-xs text-muted-foreground">
              {$t('components.dashboard.settings.update-tab.UpdateTab.13')}
            </p>
          </div>
        )}

        {state.phase === 'error' && (
          <p className="flex items-center gap-1.5 text-sm text-destructive">
            <AlertCircle className="w-4 h-4" />
            {state.message}
          </p>
        )}
      </div>
    </div>
  );
}
