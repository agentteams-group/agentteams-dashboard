import type { DashboardTranslator } from '@/lib/dashboard-locale';

export function translateBundledPluginCopy(pluginId: string, message: string, t: DashboardTranslator) {
  return pluginId === 'monitor-panel' || pluginId === 'wen-tian' ? t(message) : message;
}
