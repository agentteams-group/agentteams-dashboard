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
 * Workbench IA (PRD §5.2): 工作台（协作空间 + 任务中心）为主轴，控制台
 * （资源 + 治理 + 系统）为二级。分组按「区 + 区内分组」两段表达。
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
 * Pre-Workbench flat grouping (v1.x 基础/运行时/资源中心)，仅服务
 * 「经典导航」开关（PRD §5.4，默认关，保留一个版本周期）。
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
   * F7.1 资源收敛：该项在 Workbench 模式下并入目标容器 section
   * （如 workers → resources 的二级 tab），侧栏不再单列；经典导航
   * 与 sectionMap 保留原项（功能零删减，旧深链直达）。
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
  // ── 工作台（一级主线） ──
  // 协作空间：Matrix 房间升级为「工作单元」（F1.1）。id 仍为 chat。
  { id: 'chat', get label() { return $t('components.dashboard.nav-items.navItems.1'); }, icon: MessageSquare, area: 'workbench', group: 'space', legacyGroup: 'core' },
  { id: 'my-teams', get label() { return $t('components.dashboard.nav-items.navItems.2'); }, icon: Users, area: 'workbench', group: 'space', legacyGroup: 'core' },
  // 任务中心（原「任务看板 + 产物 + 编码执行」收拢，13 项零删减）。
  // The standalone projects section was merged into the task board's 项目
  // view, so there is no longer a separate 'projects' nav item.
  { id: 'tasks', get label() { return $t('components.dashboard.nav-items.navItems.3'); }, icon: ListTodo, area: 'workbench', group: 'task-center', legacyGroup: 'runtime', hiddenByFlag: 'taskBoard' },
  // 产物（项目→任务→产物文件树 + 预览/下载）。项目视图已并入任务看板，
  // 数据依赖同样是 Controller 项目端点，故与任务看板同走 taskBoard 标志；
  // 图标为手绘 SVG 箱子（lucide 同款规格）。
  { id: 'artifacts', get label() { return $t('components.dashboard.nav-items.navItems.4'); }, icon: ArtifactsBoxIcon, area: 'workbench', group: 'task-center', legacyGroup: 'runtime', hiddenByFlag: 'taskBoard' },
  // 编码执行记录（#146 缺口 2）：编码 CLI 一次性执行记录 + 原始日志（只读）。
  { id: 'coding-runs', get label() { return $t('components.dashboard.nav-items.navItems.5'); }, icon: SquareTerminal, area: 'workbench', group: 'task-center', legacyGroup: 'runtime' },
  // 循环（M3 F5.2-F5.5）：定义/发布/复用由 Dashboard 承载，执行在上游。
  { id: 'loops', get label() { return $t('components.dashboard.nav-items.navItems.6'); }, icon: RefreshCcw, area: 'workbench', group: 'loop' },

  // ── 控制台（二级：资源与治理合并） ──
  // 成员管理：Agent、用户、团队独立页面；Manager 设置由平台助手进入。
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
  // 知识库（#1208 workspace-files 消费：MEMORY.md/memory/**/digest/** 只读 +
  // wikilink 2D 图谱）。图标=手绘 SVG 摊书（lucide 同款规格）。
  { id: 'knowledge', get label() { return $t('components.dashboard.nav-items.navItems.14'); }, icon: KnowledgeBookIcon, area: 'console', group: 'resources', legacyGroup: 'resource' },
  // 文件（资产中心）：Human 文件区完整管理（列表/树/网格、上传、编辑、
  // 回收站、配额）。权限与 Humans 同档（L1 only）。
  { id: 'files', get label() { return $t('components.dashboard.nav-items.navItems.15'); }, icon: FolderOpen, area: 'console', group: 'resources', legacyGroup: 'resource', minLevel: 2 },
  // 治理：审计。
  { id: 'audit', get label() { return $t('components.dashboard.nav-items.navItems.16'); }, icon: ScrollText, area: 'console', group: 'governance', legacyGroup: 'resource', minLevel: 2 },
  { id: 'tracing', label: 'Tracing', icon: Activity, area: 'console', group: 'governance', legacyGroup: 'resource', minLevel: 1 },
  // 系统：集群概览归入系统（附录 A）。
  { id: 'overview', get label() { return $t('components.dashboard.nav-items.navItems.17'); }, icon: LayoutDashboard, area: 'console', group: 'system', legacyGroup: 'core' },
];

/** 工作台/控制台两级的区定义（侧栏一级入口）。 */
export const navAreas: { id: NavArea; label: string; icon: LucideIcon }[] = [
  { id: 'workbench', get label() { return $t('components.dashboard.nav-items.navAreas.1'); }, icon: Hammer },
  { id: 'console', get label() { return $t('components.dashboard.nav-items.navAreas.2'); }, icon: Wrench },
];

/** 区内分组定义。 */
export const navGroups: { area: NavArea; id: NavGroup; label: string }[] = [
  { area: 'workbench', id: 'mine', get label() { return $t('components.dashboard.nav-items.navGroups.1'); } },
  { area: 'workbench', id: 'space', get label() { return $t('components.dashboard.nav-items.navGroups.2'); } },
  { area: 'workbench', id: 'task-center', get label() { return $t('components.dashboard.nav-items.navGroups.3'); } },
  { area: 'workbench', id: 'loop', get label() { return $t('components.dashboard.nav-items.navGroups.4'); } },
  { area: 'console', id: 'resources', get label() { return $t('components.dashboard.nav-items.navGroups.5'); } },
  { area: 'console', id: 'governance', get label() { return $t('components.dashboard.nav-items.navGroups.6'); } },
  { area: 'console', id: 'system', get label() { return $t('components.dashboard.nav-items.navGroups.7'); } },
];

/** 经典导航的平铺分组（v1.x 口径，仅 classicNavigation 开启时渲染）。 */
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
  /** 可选的精确深链（含 leading '#'）；写入后由 hashchange 统一解析。 */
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
