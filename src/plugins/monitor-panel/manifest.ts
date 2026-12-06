import type { PluginManifest } from '@/lib/plugins/types';
import { $t } from '@/lib/i18n';

/**
 * Example plugin manifest (bundled).
 * The same fields work in a standalone plugin.json served over HTTP —
 * see tools/create-dashboard-plugin for the scaffold.
 */
export const manifest: PluginManifest = {
  id: 'monitor-panel',
  get name() { return $t('plugins.monitor-panel.manifest.manifest.1'); },
  version: '1.0.0',
  get description() { return $t('plugins.monitor-panel.manifest.manifest.2'); },
  author: 'AgentTeams',
  entry: { dashboard: 'index.tsx' },
  dashboardVersion: '>=0.2.0',
  extensionPoints: ['sidebar-menu', 'route', 'dashboard-widget'],
  permissions: ['network'],
};
