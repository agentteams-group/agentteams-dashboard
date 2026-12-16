import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useSectionStore } from '@/lib/section-store';
import { useExtensionStore } from '@/lib/plugins/extension-store';
import { makePluginRecord, usePluginRegistry } from '@/lib/plugins/registry';
import { manifest } from '@/plugins/wen-tian/manifest';
import { ExperimentalTab } from './experimental-tab';

beforeEach(() => {
  useAgentTeamsStore.setState({ userLevel: 3, settingsOpen: true });
  useSectionStore.setState({ activeSection: 'chat' });
  useExtensionStore.getState().clear();
  usePluginRegistry.setState({ records: {} });
});

afterEach(cleanup);

it('opens the existing automation page and closes settings', () => {
  render(<ExperimentalTab />);
  fireEvent.click(screen.getByRole('button', { name: '自动化' }));
  expect(useSectionStore.getState().activeSection).toBe('loops');
  expect(useAgentTeamsStore.getState().settingsOpen).toBe(false);
});

it('keeps bundled diagnostics reachable without duplicating observability or sidebar plugins', () => {
  const registry = usePluginRegistry.getState();
  registry.upsertRecord(makePluginRecord(manifest, { kind: 'bundled' }));
  registry.upsertRecord(makePluginRecord({ ...manifest, id: 'monitor-panel' }, { kind: 'bundled' }));
  registry.upsertRecord(makePluginRecord({ ...manifest, id: 'external-plugin' }, { kind: 'url', manifestUrl: 'https://example.test/plugin.json' }));
  const extensions = useExtensionStore.getState();
  extensions.add('menuItems', 'wen-tian', { id: 'diagnose', label: '问天诊断', target: { type: 'plugin-route', routeId: 'diagnose' } });
  extensions.add('menuItems', 'monitor-panel', { id: 'monitor', label: '监控面板', target: { type: 'plugin-route', routeId: 'monitor' } });
  extensions.add('menuItems', 'external-plugin', { id: 'home', label: '外部插件', target: { type: 'plugin-route', routeId: 'home' } });

  render(<ExperimentalTab />);
  expect(screen.queryByRole('button', { name: '监控面板' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '外部插件' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '问天诊断' }));
  expect(useSectionStore.getState().activeSection).toBe('plugin-route:wen-tian/diagnose');
  expect(useAgentTeamsStore.getState().settingsOpen).toBe(false);
});
