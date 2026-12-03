'use client';

import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Activity } from 'lucide-react';
import type { DashboardPluginApi } from '@/lib/plugins/types';
import { MonitorPage } from './monitor-page';
import { $t } from '@/lib/i18n';

/**
 * Example plugin: cluster monitoring panel.
 *
 * Demonstrates the three most common extension points:
 *   - sidebar-menu : a "监控面板" entry below the built-in navigation
 *   - route        : a standalone page rendered in the dashboard shell
 *   - dashboard-widget : a compact card on the overview page
 *
 * All data is fetched through the plugin API (api.dashboard.*), never by
 * importing Dashboard internals — exactly how a third-party plugin works.
 */

interface ClusterStatusSnapshot {
  totalWorkers: number;
  totalTeams: number;
  totalHumans: number;
  kubeMode: boolean;
}

function isClusterStatus(value: unknown): value is ClusterStatusSnapshot {
  return typeof value === 'object' && value !== null && 'totalWorkers' in value;
}

// ────────────────────────────────────────────
// Standalone page (extension point: route)
// ────────────────────────────────────────────

function createMonitorPage(api: DashboardPluginApi) {
  return function RuntimeMonitorPage() {
    return <MonitorPage dashboard={api.dashboard} />;
  };
}

// ────────────────────────────────────────────
// Overview widget (extension point: dashboard-widget)
// ────────────────────────────────────────────

function createHealthWidget(api: DashboardPluginApi) {
  return function ClusterHealthWidget() {
    const [status, setStatus] = useState<ClusterStatusSnapshot | null>(null);

    useEffect(() => {
      let cancelled = false;
      api.dashboard
        .getClusterStatus()
        .then((raw) => {
          if (!cancelled && isClusterStatus(raw)) setStatus(raw);
        })
        .catch(() => {
          /* widget must never crash the overview page */
        });
      return () => {
        cancelled = true;
      };
    }, []);

    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-1.5">
            <Activity className="w-4 h-4 text-primary" />
            {$t('plugins.monitor-panel.index.createHealthWidget.1')}
            <Badge variant="outline" className="text-xs ml-auto">
              {$t('plugins.monitor-panel.index.createHealthWidget.2')}
            </Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm">
          {status ? (
            <div className="grid grid-cols-3 gap-2 text-center">
              <div>
                <div className="text-xl font-bold">{status.totalWorkers}</div>
                <div className="text-xs text-muted-foreground">{$t('plugins.monitor-panel.index.createHealthWidget.5')}</div>
              </div>
              <div>
                <div className="text-xl font-bold">{status.totalTeams}</div>
                <div className="text-xs text-muted-foreground">{$t('plugins.monitor-panel.index.createHealthWidget.3')}</div>
              </div>
              <div>
                <div className="text-xl font-bold">{status.totalHumans}</div>
                <div className="text-xs text-muted-foreground">{$t('plugins.monitor-panel.index.createHealthWidget.6')}</div>
              </div>
            </div>
          ) : (
            <p className="text-muted-foreground text-xs">{$t('plugins.monitor-panel.index.createHealthWidget.4')}</p>
          )}
        </CardContent>
      </Card>
    );
  };
}

// ────────────────────────────────────────────
// Plugin lifecycle
// ────────────────────────────────────────────

const unregisterFns: Array<() => void> = [];

export function activate(api: DashboardPluginApi): void {
  const MonitorPage = createMonitorPage(api);
  const ClusterHealthWidget = createHealthWidget(api);

  unregisterFns.push(
    api.registerRoute({
      id: 'monitor',
      title: $t('plugins.monitor-panel.index.activate.1'),
      component: MonitorPage,
    })
  );

  unregisterFns.push(
    api.registerMenuItem({
      id: 'monitor',
      label: $t('plugins.monitor-panel.index.activate.2'),
      icon: 'activity',
      target: { type: 'plugin-route', routeId: 'monitor' },
    })
  );

  unregisterFns.push(
    api.registerWidget({
      id: 'cluster-health',
      title: $t('plugins.monitor-panel.index.activate.3'),
      component: ClusterHealthWidget,
      size: 'md',
    })
  );

  api.log.info($t('plugins.monitor-panel.index.activate.4'));
}

export function deactivate(): void {
  while (unregisterFns.length > 0) {
    const fn = unregisterFns.pop();
    fn?.();
  }
}

const monitorPanelPlugin = { activate, deactivate };

export default monitorPanelPlugin;
