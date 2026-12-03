'use client';

import Image from 'next/image';
import { PanelLeftClose, PanelLeftOpen, Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { WorkspaceNavigation } from './workspace-navigation';
import type { DeploymentMode } from './nav-items';
import type { RoomInfo } from './sections/chat/room-info';
import { $t } from '@/lib/i18n';

interface SidebarProps {
  agentRooms?: RoomInfo[];
  activeSection: string;
  countMap: Record<string, number>;
  sectionsWithNotifications: Set<string>;
  collapsed: boolean;
  onNavClick: (_sectionId: string) => void;
  onToggleCollapse: () => void;
  mode?: DeploymentMode | null;
}

export function Sidebar({ agentRooms, activeSection, countMap, sectionsWithNotifications, collapsed, onNavClick, onToggleCollapse, mode }: SidebarProps) {
  const userLevel = useAgentTeamsStore(state => state.userLevel);
  const openSettings = useAgentTeamsStore(state => state.openSettings);
  return (
    <aside aria-label={$t('components.dashboard.sidebar.Sidebar.1')} className={`hidden min-h-0 shrink-0 flex-col border-r border-border bg-sidebar md:flex ${collapsed ? 'w-16' : 'w-[232px]'}`}>
      <div className={`flex h-14 shrink-0 items-center gap-2.5 ${collapsed ? 'justify-center' : 'px-4'}`}>
        <Image src={`${process.env.NEXT_PUBLIC_BASE_PATH || ''}/agentteams-logo.svg`} alt="AgentTeams" width={40} height={40} className="shrink-0 rounded-lg" />
        {!collapsed && <div className="min-w-0">
          <span className="block text-base font-semibold tracking-tight">AgentTeams</span>
          <span className="text-xs text-muted-foreground">{userLevel >= 3 ? $t('components.dashboard.sidebar.Sidebar.2') : $t('components.dashboard.sidebar.Sidebar.3')}</span>
        </div>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar">
        <WorkspaceNavigation mode={mode} onExpandSidebar={onToggleCollapse} agentRooms={agentRooms} activeSection={activeSection} countMap={countMap} sectionsWithNotifications={sectionsWithNotifications} collapsed={collapsed} onNavClick={onNavClick} />
      </div>
      <div className="space-y-1 border-t border-border p-3">
        <Button variant="ghost" className={`h-9 min-h-9 w-full gap-2.5 ${collapsed ? 'justify-center px-0' : 'justify-start px-3'}`} onClick={openSettings} aria-label={$t('components.dashboard.sidebar.Sidebar.4')} title={collapsed ? $t('components.dashboard.sidebar.Sidebar.5') : undefined}>
          <Settings className="size-4 shrink-0" />{!collapsed && <span>{$t('components.dashboard.sidebar.Sidebar.6')}</span>}
        </Button>
        <Button variant="ghost" className={`h-9 min-h-9 w-full gap-2.5 text-muted-foreground ${collapsed ? 'justify-center px-0' : 'justify-start px-3'}`} onClick={onToggleCollapse} aria-label={collapsed ? $t('components.dashboard.sidebar.Sidebar.7') : $t('components.dashboard.sidebar.Sidebar.8')} title={collapsed ? $t('components.dashboard.sidebar.Sidebar.9') : $t('components.dashboard.sidebar.Sidebar.10')}>
          {collapsed ? <PanelLeftOpen className="size-4 shrink-0" aria-hidden="true" /> : <PanelLeftClose className="size-4 shrink-0" aria-hidden="true" />}
          {!collapsed && <span>{$t('components.dashboard.sidebar.Sidebar.11')}</span>}
        </Button>
      </div>
    </aside>
  );
}
