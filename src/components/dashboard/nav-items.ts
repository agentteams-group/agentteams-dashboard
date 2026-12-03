import {
  Activity,
  LayoutDashboard,
  Bot,
  Users,
  UserCheck,
  MessageSquare,
  Brain,
  Sparkles,
  ListTodo,
  ScrollText,
  SquareTerminal,
  RefreshCcw,
  Hammer,
  Wrench,
  FolderOpen,
  type LucideIcon,
} from 'lucide-react';
import { ArtifactsBoxIcon } from '@/components/dashboard/artifacts-box-icon';
import { KnowledgeBookIcon } from '@/components/dashboard/knowledge-book-icon';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import type { NavArea } from '@/lib/nav-hash';
import { $t } from '@/lib/i18n';

export const STORAGE_KEY = 'agentteams-active-section';

export type DeploymentMode = 'embedded' | 'k8s';

/**
 * Workbench IA (PRD §5.2): workbench (collaboration spaces + task center) is the main axis, console
 * (resources + governance + system) is secondary. Grouping is expressed in two levels, "area + groups within area".
 */
export type NavGroup =
  | 'mine'
  | 'space'
  | 'task-center'
  | 'loop'
  | 'resources'
  | 'governance'
  | 'system'
  | 'footer';

/**
 * Pre-Workbench flat grouping (v1.x basics/runtime/resource center), serves only the
 * "classic navigation" switch (PRD §5.4, off by default, kept for one release cycle).
 */
export type LegacyNavGroup = 'core' | 'runtime' | 'resource';

export interface NavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  area: NavArea;
  group: NavGroup;
  /** Classic-navigation grouping; omitted for items with no legacy home. */
  legacyGroup?: LegacyNavGroup;
  /**
   * F7.1 resource convergence: in Workbench mode this item is merged into the target container section
   * (e.g. workers -> second-level tab of resources) and no longer listed in the sidebar; classic navigation
   * and sectionMap keep the original item (no functionality removed, old deep links go directly).
   */
  mergedInto?: 'resources';
  /** Visible in these modes only. Omit = visible everywhere. */
  modes?: DeploymentMode[];
  /** When true, the item is hidden if the matching feature flag is off. */
  hiddenByFlag?: 'taskBoard';
  /**
   * Minimum dashboard rbac level required to see this item (M19).
   * 3 = Admin/L1 only. UI convenience gate; the Controller enforces the
   * real boundary.
   */
  minLevel?: 1 | 2 | 3;
}

export const navItems: NavItem[] = [
  // ── Workbench (primary main line) ──
  // Collaboration spaces: Matrix rooms upgraded to "work units" (F1.1). id is still chat.
  { id: 'chat', get label() { return $t('components.dashboard.nav-items.navItems.1'); }, icon: MessageSquare, area: 'workbench', group: 'space', legacyGroup: 'core' },
  { id: 'my-teams', get label() { return $t('components.dashboard.nav-items.navItems.2'); }, icon: Users, area: 'workbench', group: 'space', legacyGroup: 'core' },
  // Task center (consolidates the former "task board + artifacts + coding execution", none of the 13 items removed).
  // The standalone projects section was merged into the task board's "项目"
  // view, so there is no longer a separate 'projects' nav item.
  { id: 'tasks', get label() { return $t('components.dashboard.nav-items.navItems.3'); }, icon: ListTodo, area: 'workbench', group: 'task-center', legacyGroup: 'runtime', hiddenByFlag: 'taskBoard' },
  // Artifacts (project -> task -> artifact file tree + preview/download). The project view is merged into the task board,
  // data depends on the same Controller project endpoints, so it uses the same taskBoard flag;
  // icon is a hand-drawn SVG box (same spec as lucide).
  { id: 'artifacts', get label() { return $t('components.dashboard.nav-items.navItems.4'); }, icon: ArtifactsBoxIcon, area: 'workbench', group: 'task-center', legacyGroup: 'runtime', hiddenByFlag: 'taskBoard' },
  // Coding execution records (#146 gap 2): one-off coding CLI run records + raw logs (read-only).
  { id: 'coding-runs', get label() { return $t('components.dashboard.nav-items.navItems.5'); }, icon: SquareTerminal, area: 'workbench', group: 'task-center', legacyGroup: 'runtime' },
  // Loops (M3 F5.2-F5.5): definition/publish/reuse hosted by the Dashboard, execution upstream.
  { id: 'loops', get label() { return $t('components.dashboard.nav-items.navItems.6'); }, icon: RefreshCcw, area: 'workbench', group: 'loop' },

  // ── Console (secondary: resources and governance merged) ──
  // Member management: separate Agent, user and team pages; Manager settings are entered from the platform assistant.
  { id: 'resources', get label() { return $t('components.dashboard.nav-items.navItems.7'); }, icon: Users, area: 'console', group: 'resources' },
  { id: 'workers', label: 'Agent', icon: Bot, area: 'console', group: 'resources', legacyGroup: 'runtime' },
  // L1-only (minLevel 3): the Controller's A2 chain 403s L2 (Matrix token)
  // reads on managers, and the humans list exposes sensitive fields
  // (initialPassword) that must not be visible to team-level users.
  { id: 'humans', get label() { return $t('components.dashboard.nav-items.navItems.8'); }, icon: UserCheck, area: 'console', group: 'resources', legacyGroup: 'runtime', minLevel: 3 },
  { id: 'teams', get label() { return $t('components.dashboard.nav-items.navItems.9'); }, icon: Users, area: 'console', group: 'resources', legacyGroup: 'runtime' },
  { id: 'platform-assistant-settings', get label() { return $t('components.dashboard.nav-items.navItems.10'); }, icon: Bot, area: 'workbench', group: 'space', minLevel: 3 },
  { id: 'skills', get label() { return $t('components.dashboard.nav-items.navItems.11'); }, icon: Sparkles, area: 'console', group: 'resources', legacyGroup: 'resource' },
  { id: 'models', get label() { return $t('components.dashboard.nav-items.navItems.12'); }, icon: Brain, area: 'console', group: 'resources', legacyGroup: 'resource' },
  { id: 'tools', get label() { return $t('components.dashboard.nav-items.navItems.13'); }, icon: Wrench, area: 'console', group: 'resources', legacyGroup: 'resource' },
  // Knowledge base (#1208 workspace-files consumer: MEMORY.md/memory/**/digest/** read-only +
  // wikilink 2D graph). Icon = hand-drawn SVG open book (same spec as lucide).
  { id: 'knowledge', get label() { return $t('components.dashboard.nav-items.navItems.14'); }, icon: KnowledgeBookIcon, area: 'console', group: 'resources', legacyGroup: 'resource' },
  // Files (asset center): full management of the Human file area (list/tree/grid, upload, edit,
  // trash, quota). Permission tier same as Humans (L1 only).
  { id: 'files', get label() { return $t('components.dashboard.nav-items.navItems.15'); }, icon: FolderOpen, area: 'console', group: 'resources', legacyGroup: 'resource', minLevel: 2 },
  // Governance: audit.
  { id: 'audit', get label() { return $t('components.dashboard.nav-items.navItems.16'); }, icon: ScrollText, area: 'console', group: 'governance', legacyGroup: 'resource', minLevel: 2 },
  { id: 'tracing', label: 'Tracing', icon: Activity, area: 'console', group: 'governance', legacyGroup: 'resource', minLevel: 1 },
  // System: cluster overview filed under system (Appendix A).
  { id: 'overview', get label() { return $t('components.dashboard.nav-items.navItems.17'); }, icon: LayoutDashboard, area: 'console', group: 'system', legacyGroup: 'core' },
];

/** Area definitions for the two levels, workbench/console (sidebar primary entries). */
export const navAreas: { id: NavArea; label: string; icon: LucideIcon }[] = [
  { id: 'workbench', get label() { return $t('components.dashboard.nav-items.navAreas.1'); }, icon: Hammer },
  { id: 'console', get label() { return $t('components.dashboard.nav-items.navAreas.2'); }, icon: Wrench },
];

/** Group definitions within an area. */
export const navGroups: { area: NavArea; id: NavGroup; label: string }[] = [
  { area: 'workbench', id: 'mine', get label() { return $t('components.dashboard.nav-items.navGroups.1'); } },
  { area: 'workbench', id: 'space', get label() { return $t('components.dashboard.nav-items.navGroups.2'); } },
  { area: 'workbench', id: 'task-center', get label() { return $t('components.dashboard.nav-items.navGroups.3'); } },
  { area: 'workbench', id: 'loop', get label() { return $t('components.dashboard.nav-items.navGroups.4'); } },
  { area: 'console', id: 'resources', get label() { return $t('components.dashboard.nav-items.navGroups.5'); } },
  { area: 'console', id: 'governance', get label() { return $t('components.dashboard.nav-items.navGroups.6'); } },
  { area: 'console', id: 'system', get label() { return $t('components.dashboard.nav-items.navGroups.7'); } },
];

/** Flat grouping for classic navigation (v1.x scheme, rendered only when classicNavigation is on). */
export const legacyNavGroups: { id: LegacyNavGroup; label: string }[] = [
  { id: 'core', get label() { return $t('components.dashboard.nav-items.legacyNavGroups.1'); } },
  { id: 'runtime', get label() { return $t('components.dashboard.nav-items.legacyNavGroups.2'); } },
  { id: 'resource', get label() { return $t('components.dashboard.nav-items.legacyNavGroups.3'); } },
];

export function isNavItemVisible(
  item: NavItem,
  mode: DeploymentMode | null | undefined,
  taskBoardVisible?: boolean,
  userLevel?: number
): boolean {
  // UI level gate (M19): admin-only sections for L2 users. Convenience
  // layer only — the Controller (A2) enforces the real boundary.
  if (item.minLevel && (userLevel ?? 3) < item.minLevel) return false;
  if (item.hiddenByFlag === 'taskBoard') {
    // Prefer the caller-provided value (reactive); fall back to the live
    // zustand store for non-React call sites.
    const visible = taskBoardVisible ?? useAgentTeamsStore.getState().taskBoardVisible;
    if (!visible) return false;
  }
  if (!item.modes) return true;
  if (!mode) return true;
  return item.modes.includes(mode);
}

export interface CreateAction {
  id: string;
  label: string;
  icon: LucideIcon;
  section: string;
  /** Optional exact deep link (with leading '#'); after writing, hashchange parses it uniformly. */
  hash?: string;
  group?: NavGroup;
  modes?: DeploymentMode[];
  hiddenByFlag?: 'taskBoard';
  /** Minimum dashboard rbac level required (M19), same as NavItem. */
  minLevel?: 1 | 2 | 3;
}

export const createActions: readonly CreateAction[] = [
  { id: 'create-worker', get label() { return $t('components.dashboard.nav-items.createActions.1'); }, icon: Bot, section: 'workers', hash: '#console/resources/workers', group: 'resources' },
  { id: 'create-team', get label() { return $t('components.dashboard.nav-items.createActions.2'); }, icon: Users, section: 'teams', hash: '#console/resources/teams', group: 'resources' },
  { id: 'create-human', get label() { return $t('components.dashboard.nav-items.createActions.3'); }, icon: UserCheck, section: 'humans', group: 'resources', minLevel: 3 },
  { id: 'open-chat', get label() { return $t('components.dashboard.nav-items.createActions.4'); }, icon: MessageSquare, section: 'chat', group: 'space' },
] as const;

export function isCreateActionVisible(
  action: CreateAction,
  mode: DeploymentMode | null | undefined,
  taskBoardVisible?: boolean,
  userLevel?: number
): boolean {
  if (action.minLevel && (userLevel ?? 3) < action.minLevel) return false;
  if (action.hiddenByFlag === 'taskBoard') {
    const visible = taskBoardVisible ?? useAgentTeamsStore.getState().taskBoardVisible;
    if (!visible) return false;
  }
  if (!action.modes) return true;
  if (!mode) return true;
  return action.modes.includes(mode);
}
