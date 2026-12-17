'use client';

import { Button } from '@/components/ui/button';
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
      <Button variant="outline" onClick={() => navigateFromSettings('loops')}>自动化</Button>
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
