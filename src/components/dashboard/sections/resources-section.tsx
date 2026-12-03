'use client';

import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { $t } from '@/lib/i18n';

const WorkersSection = lazy(() => import('./workers-section').then(m => ({ default: m.WorkersSection })));
const TeamsSection = lazy(() => import('./teams-section').then(m => ({ default: m.TeamsSection })));
const ManagersSection = lazy(() => import('./managers-section').then(m => ({ default: m.ManagersSection })));
const HumansSection = lazy(() => import('./humans-section').then(m => ({ default: m.HumansSection })));

type ResourceTab = 'workers' | 'teams' | 'humans' | 'managers';

interface ResourceTabDef {
  id: ResourceTab;
  /** Visible to admins (same semantics as nav-items minLevel:3, M19). */
  minLevel?: 3;
}

const TABS: ResourceTabDef[] = [
  { id: 'workers' },
  { id: 'teams' },
  { id: 'humans', minLevel: 3 },
  { id: 'managers', minLevel: 3 },
];

/** Parse the initial tab from the third segment of the layered hash (#console/resources/humans → humans). */
function tabFromHash(): ResourceTab {
  if (typeof window === 'undefined') return 'workers';
  const segments = window.location.hash.slice(1).split('?')[0].split('/').filter(Boolean);
  const last = segments[2];
  return TABS.some((t) => t.id === last) ? (last as ResourceTab) : 'workers';
}

/**
 * Agent directory (PRD F7.1 resource consolidation): Workers / Teams / Humans / Managers
 * Compatible with old resource-container deep links; category navigation is unified on the left. Existing sections mounted as is (no features removed:
 * skill assignment, runtime config, channel matrix, tool approval, env vars all retained);
 * old deep links #console/resources/<tab> go straight to the corresponding tab.
 */
export function ResourcesSection() {
  const userLevel = useAgentTeamsStore((s) => s.userLevel);
  const [tab, setTab] = useState<ResourceTab>(() => tabFromHash());

  // Follow external deep links (browser back/forward): sync the tab on hashchange.
  useEffect(() => {
    const onHashChange = () => setTab(tabFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const visibleTabs = useMemo(
    () => TABS.filter((t) => !t.minLevel || userLevel >= t.minLevel),
    [userLevel],
  );

  const activeTab: ResourceTab = visibleTabs.some((t) => t.id === tab) ? tab : 'workers';

  return (
    <div className="space-y-4">
      <Suspense
        fallback={
          <div className="py-16 text-center text-sm text-muted-foreground">{$t('components.dashboard.sections.resources-section.ResourcesSection.1')}</div>
        }
      >
        {activeTab === 'workers' && <WorkersSection />}
        {activeTab === 'teams' && <TeamsSection />}
        {activeTab === 'humans' && <HumansSection />}
        {activeTab === 'managers' && <ManagersSection />}
      </Suspense>
    </div>
  );
}
