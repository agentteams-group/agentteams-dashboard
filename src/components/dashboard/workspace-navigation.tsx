'use client';

import { tr } from '@/lib/tr';
import { translateBundledPluginCopy } from '@/lib/plugins/bundled-copy';
import { useDashboardLocale } from '@/lib/dashboard-locale';
import { useEffect, useId, useState, type Ref } from 'react';
import { Activity, Bot, ChevronDown, Hammer, Home, Library, Settings, Users } from 'lucide-react';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import type { RoomInfo } from './sections/chat/room-info';
import { isNavItemVisible, navItems, type DeploymentMode } from './nav-items';
import { usePluginMenuItems } from '@/lib/plugins/extension-store';
import { pluginSectionId } from '@/lib/plugins/types';

export const OBSERVABILITY_PLUGIN_IDS: readonly string[] = ['monitor-panel'];

export const workspaceMenus = [
  { id: 'overview', label: '首页', icon: Home, sections: ['overview'] },
  { id: 'chat', get label() { return tr('助手'); }, icon: Bot, sections: ['chat', 'platform-assistant-settings'] },
  { id: 'my-teams', get label() { return tr('我的团队'); }, icon: Users, sections: ['my-teams'] },
  { id: 'workbench', get label() { return tr('工作台'); }, icon: Hammer, sections: ['tasks', 'artifacts', 'coding-runs'] },
  { id: 'models', get label() { return tr('资产中心'); }, icon: Library, sections: ['models', 'tools', 'skills', 'knowledge', 'files'] },
  { id: 'resources', get label() { return tr('成员与团队'); }, icon: Users, sections: ['resources', 'workers', 'humans', 'teams'] },
  { id: 'tracing', get label() { return tr('观测与治理'); }, icon: Activity, sections: ['plugin-route:monitor-panel/monitor', 'tracing', 'audit'] },
];

export function workspaceMenuFor(section: string) {
  if (section === 'loops') return { id: 'settings', label: tr('设置'), icon: Settings, sections: ['loops'] };
  return workspaceMenus.find(menu => menu.sections.includes(section));
}

interface WorkspaceNavigationProps {
  conversationListRef?: Ref<HTMLDivElement>;
  activeSection: string;
  countMap: Record<string, number>;
  sectionsWithNotifications: Set<string>;
  onNavClick: (_section: string) => void;
  collapsed?: boolean;
  mode?: DeploymentMode | null;
  onExpandSidebar?: () => void;
  agentRooms?: RoomInfo[];
}

export function WorkspaceNavigation({ activeSection, countMap, sectionsWithNotifications, onNavClick, collapsed, mode, onExpandSidebar, conversationListRef }: WorkspaceNavigationProps) {
  const { locale, t } = useDashboardLocale();
  const userLevel = useAgentTeamsStore(state => state.userLevel);
  const taskBoardVisible = useAgentTeamsStore(state => state.taskBoardVisible);
  const pluginMenus = usePluginMenuItems();
  const [expandedMenus, setExpandedMenus] = useState<Record<string, boolean>>({});
  const id = useId();
  useEffect(() => {
    const activeMenu = workspaceMenuFor(activeSection);
    if (activeMenu) setExpandedMenus(previous => previous[activeMenu.id] ? previous : { ...previous, [activeMenu.id]: true });
  }, [activeSection]);

  return (
    <nav aria-label={t('主要功能')} className="space-y-1 px-3 py-3">
      {workspaceMenus.map(menu => {
        const label = t(menu.label);
        const active = menu.sections.includes(activeSection);
        const items = menu.sections.flatMap<{ id: string; label: string }>(section => {
          const item = navItems.find(entry => entry.id === section);
          if (item) return item.id !== 'chat' && item.id !== 'my-teams' && item.id !== 'resources' && isNavItemVisible(item, mode, taskBoardVisible, userLevel) ? [{ id: item.id, label: t(item.label) }] : [];
          // These bundled pages read administrator-only resources. Contributions
          // disappear when their plugin is disabled, so no dead link is added.
          if (userLevel < 3) return [];
          const plugin = pluginMenus.find(({ pluginId, contribution }) => contribution.target.type === 'plugin-route' && pluginSectionId(pluginId, contribution.target.routeId) === section);
          return plugin ? [{ id: section, label: translateBundledPluginCopy(plugin.pluginId, plugin.contribution.label, t) }] : [];
        });
        const conversationList = !!conversationListRef && (menu.id === 'chat' || menu.id === 'my-teams');
        const grouped = menu.id !== 'chat' && menu.id !== 'my-teams' && menu.id !== 'overview';
        const expanded = !collapsed && (expandedMenus[menu.id] ?? active);
        const showConversationList = conversationList && activeSection === menu.id && expanded;
        const count = ['chat', 'my-teams'].includes(menu.id) ? countMap[menu.id] ?? 0 : 0;
        const notification = menu.sections.some(section => sectionsWithNotifications.has(section));
        const Icon = menu.icon;
        return (
          <div key={menu.id}>
            <button type="button" aria-label={label} title={label}
              aria-current={active ? (collapsed || !grouped ? 'page' : 'true') : undefined}
              aria-expanded={conversationList ? showConversationList : grouped ? expanded : undefined} aria-controls={showConversationList || grouped && !collapsed ? `${id}-${menu.id}` : undefined}
              data-nav-section={menu.id} data-nav-group={menu.id}
              onClick={() => {
                if (grouped) {
                  setExpandedMenus(previous => ({ ...previous, [menu.id]: collapsed || !expanded }));
                  if (collapsed) onExpandSidebar?.();
                  return;
                }
                if (conversationList) {
                  setExpandedMenus(previous => ({ ...previous, [menu.id]: collapsed || activeSection !== menu.id || !expanded }));
                  if (collapsed) onExpandSidebar?.();
                  if (activeSection === menu.id && !collapsed) return;
                }
                onNavClick(menu.id);
              }}
              className={`relative flex min-h-9 w-full items-center gap-2.5 py-1.5 rounded-lg text-sm font-medium transition-colors focus-visible:outline-1 focus-visible:outline-ring ${collapsed ? 'justify-center px-0' : 'px-3'} ${active && (!grouped || collapsed) ? 'bg-[#F1F2F2] text-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`}>
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              {!collapsed && <span className="min-w-0 flex-1 text-left leading-tight">{label}</span>}
              {count > 0 && <span className={`rounded-full bg-primary/10 px-1.5 text-xs text-primary ${collapsed ? 'absolute right-0 top-0' : 'ml-auto'}`}>{count > 99 ? '99+' : count}</span>}
              {notification && !active && count === 0 && <span aria-label={t('有新动态')} className="ml-auto size-2 rounded-full bg-primary" />}
              {(grouped || conversationList) && !collapsed && <ChevronDown aria-hidden="true" className={`ml-auto size-4 shrink-0 transition-transform ${(grouped ? expanded : showConversationList) ? '' : '-rotate-90'}`} />}
            </button>
            {showConversationList && (
              <div id={`${id}-${menu.id}`} role="group" aria-label={menu.id === 'chat' ? t('助手列表') : t('团队列表')} ref={conversationListRef} className="ml-4 mt-1 max-h-[min(20rem,45dvh)] overflow-y-auto border-l border-border pl-2 custom-scrollbar" />
            )}
            {grouped && !collapsed && (
              <div id={`${id}-${menu.id}`} role="group" aria-label={locale === 'en' ? `${label} pages` : t('{1}分类', { 1: String(label) })} hidden={!expanded} className="ml-5 mt-0.5 space-y-0.5 pl-3">
                {items.map(item => (
                  <button key={item.id} type="button" aria-label={item.label} data-nav-section={item.id} aria-current={activeSection === item.id ? 'page' : undefined}
                    title={item.label}
                    onClick={() => onNavClick(item.id)}
                    className={`relative flex h-9 min-h-9 w-full items-center gap-2 rounded-md px-3 text-left text-sm transition-colors focus-visible:outline-1 focus-visible:outline-ring ${activeSection === item.id ? 'bg-[#F1F2F2] font-medium text-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`}>
                    <span className="min-w-0 truncate">{item.label}</span>
                    {(countMap[item.id] ?? 0) > 0 && <span className="ml-auto text-xs tabular-nums">{countMap[item.id] > 99 ? '99+' : countMap[item.id]}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}
