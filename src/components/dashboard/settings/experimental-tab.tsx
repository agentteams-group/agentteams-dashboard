'use client';

import { PluginNavItems } from '@/components/plugins/plugin-nav-items';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useSectionStore } from '@/lib/section-store';
import { OBSERVABILITY_PLUGIN_IDS } from '../workspace-navigation';

function navigateFromSettings(section: string) {
  useAgentTeamsStore.getState().closeSettings();
  useSectionStore.getState().setActiveSection(section);
}

export function ExperimentalTab() {
  const activeSection = useSectionStore(state => state.activeSection);

  return (
    <div className="space-y-4">
      <PluginNavItems
        activeSection={activeSection}
        collapsed={false}
        onNavClick={navigateFromSettings}
        excludePluginIds={OBSERVABILITY_PLUGIN_IDS}
        sourceKind="bundled"
      />
    </div>
  );
}
