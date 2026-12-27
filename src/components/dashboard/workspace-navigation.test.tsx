import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { useNavigationCollapse } from './use-navigation-collapse';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useExtensionStore } from '@/lib/plugins/extension-store';
import { makePluginRecord, usePluginRegistry } from '@/lib/plugins/registry';
import { manifest as wenTianManifest } from '@/plugins/wen-tian/manifest';
import { Sidebar } from './sidebar';
import { MobileSidebar } from './mobile-sidebar';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import type { RoomInfo } from './sections/chat/room-info';

const labels = ['首页', '助手', '工作台', '团队', '资产中心', '成员与团队', '观测与治理'];
const props = { activeSection: 'models', countMap: { 'my-workbench': 3 }, sectionsWithNotifications: new Set<string>(), onNavClick: vi.fn(), mode: 'embedded' as const };

beforeEach(() => {
  vi.clearAllMocks();
  useAgentTeamsStore.setState({ userLevel: 3, taskBoardVisible: true, classicNavigation: false, settingsOpen: false });
  useExtensionStore.getState().clear();
  usePluginRegistry.setState({ records: {} });
  useExtensionStore.getState().add('menuItems', 'monitor', { id: 'dashboard', label: '监控面板', target: { type: 'plugin-route', routeId: 'dashboard' } });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('compact workspace navigation', () => {
  it('shows totals only for hidden lists and keeps invitations separate', () => {
    render(<Sidebar {...props} activeSection="chat" countMap={{ chat: 2, 'my-teams': 1, invites: 3 }}
      conversationListRefs={{ chat: { current: null }, 'my-teams': { current: null } }} collapsed={false} onToggleCollapse={vi.fn()} />);
    const assistants = screen.getByRole('button', { name: '助手' });
    const teams = screen.getByRole('button', { name: '团队' });
    expect(within(assistants).queryByText('2')).toBeNull();
    expect(within(teams).getByText('1')).toBeVisible();
    fireEvent.click(teams);
    fireEvent.click(assistants);
    expect(within(teams).queryByText('1')).toBeNull();
    expect(within(assistants).getByText('2')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '3 个待处理邀请' }));
    expect(props.onNavClick).toHaveBeenCalledWith('invites');
  });

  it('keeps the unread total when mobile topics replace the assistant list', () => {
    render(<MobileSidebar {...props} activeSection="chat" countMap={{ chat: 2 }} open onClose={vi.fn()}
      conversationListRefs={{ chat: { current: null }, 'my-teams': { current: null }, showingTopics: true }} />);
    expect(within(screen.getByRole('button', { name: '助手' })).getByText('2')).toBeVisible();
  });

  it.each(['desktop', 'collapsed', 'mobile'] as const)('opens an installed plugin from the %s sidebar and removes its entry on deactivation', (layout) => {
    const id = 'workbench-monitor';
    const label = '工作台监控';
    const section = 'plugin-route:workbench-monitor/home';
    usePluginRegistry.getState().upsertRecord(makePluginRecord(
      { id, name: label, version: '1.0.0', entry: { dashboard: 'index.js' } },
      { kind: 'url', manifestUrl: '/plugins/workbench-monitor/plugin.json' },
      'active',
    ));
    useExtensionStore.getState().add('menuItems', id, { id: 'open', label, target: { type: 'plugin-route', routeId: 'home' } });

    render(<TooltipProvider>{layout === 'mobile'
      ? <MobileSidebar {...props} activeSection={section} open onClose={vi.fn()} />
      : <Sidebar {...props} activeSection={section} collapsed={layout === 'collapsed'} onToggleCollapse={vi.fn()} />
    }</TooltipProvider>);
    const nav = within(screen.getByRole('navigation', { name: '主要功能' }));
    const button = nav.getByRole('button', { name: label });
    expect(button).toHaveAttribute('aria-current', 'page');
    fireEvent.click(button);
    expect(props.onNavClick).toHaveBeenCalledWith(section);

    act(() => useExtensionStore.getState().removePlugin(id));
    expect(nav.queryByRole('button', { name: label })).toBeNull();
  });

  it('keeps automation out of the sidebar workbench group', () => {
    render(<Sidebar {...props} activeSection="tasks" collapsed={false} onToggleCollapse={vi.fn()} />);
    expect(screen.queryByRole('button', { name: '自动化' })).toBeNull();
  });
  it('requires activation to expand groups and navigate from the sidebar', () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    render(<Sidebar {...props} activeSection="chat" collapsed={false} onToggleCollapse={vi.fn()} />);
    const home = screen.getByRole('button', { name: '首页' });
    const assets = screen.getByRole('button', { name: '资产中心' });
    fireEvent.focus(home);
    fireEvent.pointerEnter(home, { pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(200));
    expect(props.onNavClick).not.toHaveBeenCalled();

    fireEvent.pointerEnter(assets, { pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(200));
    expect(assets).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(assets);
    const models = screen.getByRole('button', { name: '模型' });
    fireEvent.pointerEnter(models, { pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(200));
    expect(props.onNavClick).not.toHaveBeenCalled();

    fireEvent.click(models);
    fireEvent.click(home);
    expect(props.onNavClick.mock.calls).toEqual([['models'], ['overview']]);
    expect(screen.getByRole('button', { name: '助手' })).toHaveAttribute('title', '助手');
  });
  it('moves Tracing into observability even before collection is configured', () => {
    render(<Sidebar {...props} activeSection="tracing" collapsed={false} onToggleCollapse={vi.fn()} />);
    const tracing = screen.getByRole('button', { name: 'Tracing' });
    expect(tracing).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: '观测与治理' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: '工作台' })).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(tracing);
    expect(props.onNavClick).toHaveBeenCalledWith('tracing');
  });
  it('separates assistants and my teams while keeping management groups', () => {
    render(<TooltipProvider><Sidebar {...props} collapsed={false} onToggleCollapse={vi.fn()} /></TooltipProvider>);
    const nav = screen.getByRole('navigation', { name: '主要功能' });
    expect(Array.from(nav.querySelectorAll('[data-nav-group]')).map(button => button.getAttribute('aria-label'))).toEqual(labels);
    expect(within(nav).getByRole('button', { name: '资产中心' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.queryByRole('button', { name: '监控面板' })).toBeNull();
    fireEvent.click(within(nav).getByRole('button', { name: /工作台/ }));
    expect(props.onNavClick).not.toHaveBeenCalled();
    expect(within(nav).queryByRole('button', { name: '待你处理' })).toBeNull();
    fireEvent.click(within(nav).getByRole('button', { name: '任务' }));
    expect(props.onNavClick).toHaveBeenCalledWith('tasks');
    expect(within(nav).getByRole('button', { name:'文件' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    expect(props.onNavClick).toHaveBeenCalledWith('settings');
  });

  it('keeps the same destinations in the mobile drawer', () => {
    render(<MobileSidebar {...props} countMap={{ ...props.countMap, humans: 1 }} open onClose={vi.fn()} />);
    const nav = screen.getByRole('navigation', { name: '主要功能' });
    expect(nav.querySelectorAll('[data-nav-group]')).toHaveLength(7);
    for (const label of labels) expect(within(nav).getByRole('button', { name:label })).toBeInTheDocument();
    fireEvent.click(within(nav).getByRole('button', { name: '成员与团队' }));
    expect(props.onNavClick).not.toHaveBeenCalled();
    const members = within(screen.getByRole('group', { name: '成员与团队分类' }));
    expect(members.getAllByRole('button').map(button => button.textContent)).toEqual(['Agent', '用户1', '团队']);
    expect(members.queryByRole('button', { name: 'Managers' })).toBeNull();
    fireEvent.click(members.getByRole('button', { name: 'Agent' }));
    expect(props.onNavClick).toHaveBeenCalledWith('workers');
  });

  it('groups only active operations plugins and highlights their existing deep links', () => {
    usePluginRegistry.getState().upsertRecord(makePluginRecord(wenTianManifest, { kind: 'bundled' }, 'active'));
    useExtensionStore.getState().add('menuItems', 'wen-tian', { id: 'wen-tian-diagnose', label: '问天诊断', target: { type: 'plugin-route', routeId: 'diagnose' } });
    useExtensionStore.getState().add('menuItems', 'monitor-panel', { id: 'monitor', label: '监控面板', target: { type: 'plugin-route', routeId: 'monitor' } });
    render(<Sidebar {...props} activeSection="plugin-route:monitor-panel/monitor" collapsed={false} onToggleCollapse={vi.fn()} />);
    const group = within(screen.getByRole('group', { name: '观测与治理分类' }));
    expect(group.getByRole('button', { name: '监控面板' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('button', { name: '问天诊断' })).not.toBeInTheDocument();
    fireEvent.click(group.getByRole('button', { name: '监控面板' }));
    expect(props.onNavClick).toHaveBeenCalledWith('plugin-route:monitor-panel/monitor');
    act(() => useExtensionStore.getState().removePlugin('monitor-panel'));
    expect(screen.queryByRole('button', { name: '监控面板' })).not.toBeInTheDocument();
  });

  it('hides administrator diagnostics and monitor pages from Team accounts', () => {
    useAgentTeamsStore.setState({ userLevel: 2 });
    useExtensionStore.getState().add('menuItems', 'monitor-panel', { id: 'monitor', label: '监控面板', target: { type: 'plugin-route', routeId: 'monitor' } });
    useExtensionStore.getState().add('menuItems', 'wen-tian', { id: 'diagnose', label: '问天诊断', target: { type: 'plugin-route', routeId: 'diagnose' } });
    render(<Sidebar {...props} activeSection="tracing" collapsed={false} onToggleCollapse={vi.fn()} />);
    expect(screen.queryByRole('button', { name: '问天诊断' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '监控面板' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tracing' })).toBeInTheDocument();
  });

  it('marks the parent menu for deep-linked work and asset pages when collapsed', () => {
    const view = render(<TooltipProvider><Sidebar {...props} activeSection="coding-runs" collapsed onToggleCollapse={vi.fn()} /></TooltipProvider>);
    expect(screen.getByRole('button', { name: '工作台' })).toHaveAttribute('aria-current', 'page');
    view.rerender(<TooltipProvider><Sidebar {...props} activeSection="knowledge" collapsed onToggleCollapse={vi.fn()} /></TooltipProvider>);
    expect(screen.getByRole('button', { name: '资产中心' })).toHaveAttribute('aria-current', 'page');
  });

  it('expands and collapses asset pages in the left menu without navigation', () => {
    render(<Sidebar {...props} activeSection="chat" collapsed={false} onToggleCollapse={vi.fn()} />);
    const assets = screen.getByRole('button', { name: '资产中心' });
    expect(assets).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: '模型' })).toBeNull();
    fireEvent.click(assets);
    expect(assets).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: '模型' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '工具' }));
    expect(props.onNavClick).toHaveBeenCalledWith('tools');
    fireEvent.click(assets);
    expect(assets).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: '工具' })).toBeNull();
  });

  it('expands the icon rail before exposing a group rather than navigating to its first page', () => {
    const expand = vi.fn();
    render(<Sidebar {...props} collapsed onToggleCollapse={expand} />);
    fireEvent.click(screen.getByRole('button', { name: '资产中心' }));
    expect(expand).toHaveBeenCalledOnce();
    expect(props.onNavClick).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: '工具' })).toBeNull();
  });

  it('hides privileged member pages from Team accounts and selects a deep-linked child', () => {
    useAgentTeamsStore.setState({ userLevel: 2 });
    render(<Sidebar {...props} activeSection="teams" collapsed={false} onToggleCollapse={vi.fn()} />);
    expect(within(screen.getByRole('group',{name:'成员与团队分类'})).getByRole('button', { name: '团队' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Agent' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '用户' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Managers' })).toBeNull();
  });

  it('opens the assistant area without overwriting its remembered private conversation', () => {
    useAgentTeamsStore.setState({ userLevel: 2 });
    useHitlInboxStore.setState({ pendingChatRoomId: null });
    const leader: RoomInfo = { id: '!leader:test', name: '设计团队助手', type: 'manager', agentRole: 'leader', members: [], access: 'joined' };
    useRoomMetaStore.setState({ activeRoomId: leader.id });
    render(<Sidebar {...props} agentRooms={[leader]} collapsed={false} onToggleCollapse={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '助手' }));
    expect(props.onNavClick).toHaveBeenCalledWith('chat');
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBeNull();
  });

  it('places the assistant list under its navigation item and expands a collapsed sidebar', () => {
    const conversationListRef = vi.fn();
    const onToggleCollapse = vi.fn();
    const conversationListRefs = { chat: conversationListRef, 'my-teams': vi.fn() };
    const sidebar = render(<Sidebar {...props} activeSection="chat" conversationListRefs={conversationListRefs} collapsed onToggleCollapse={onToggleCollapse} />);
    fireEvent.click(screen.getByRole('button', { name: '助手' }));
    expect(onToggleCollapse).toHaveBeenCalledOnce();
    sidebar.rerender(<Sidebar {...props} activeSection="chat" conversationListRefs={conversationListRefs} collapsed={false} onToggleCollapse={onToggleCollapse} />);
    const list = screen.getByRole('group', { name: '助手列表' });
    expect(conversationListRef).toHaveBeenCalledWith(list);
    expect(screen.getByRole('button', { name: '助手' })).toHaveAttribute('aria-controls', list.id);
  });

  it('toggles the team list without hiding the assistant list or navigating away', () => {
    const conversationListRefs = { chat: vi.fn(), 'my-teams': vi.fn() };
    const sidebarProps = { ...props, conversationListRefs, collapsed: false, onToggleCollapse: vi.fn() };
    const sidebar = render(<Sidebar {...sidebarProps} activeSection="chat" />);
    const assistantList = screen.getByRole('group', { name: '助手列表' });
    const teams = screen.getByRole('button', { name: '团队' });

    fireEvent.click(teams);
    expect(teams).toHaveAttribute('aria-expanded', 'true');
    expect(conversationListRefs['my-teams']).toHaveBeenCalledWith(screen.getByRole('group', { name: '团队列表' }));
    expect(screen.getByRole('group', { name: '助手列表' })).toBe(assistantList);
    expect(props.onNavClick).not.toHaveBeenCalled();

    sidebar.rerender(<Sidebar {...sidebarProps} activeSection="my-teams" />);
    expect(screen.getByRole('group', { name: '助手列表' })).toBe(assistantList);
    fireEvent.click(teams);
    expect(screen.queryByRole('group', { name: '团队列表' })).toBeNull();
    expect(screen.getByRole('group', { name: '助手列表' })).toBe(assistantList);
  });

  it('leaves the remembered selection to ChatSection instead of forcing a default DM', () => {
    useHitlInboxStore.setState({ pendingChatRoomId: null });
    useRoomMetaStore.setState({ activeRoomId: null });
    render(<Sidebar {...props} agentRooms={[]} collapsed={false} onToggleCollapse={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '助手' }));
    expect(props.onNavClick).toHaveBeenCalledWith('chat');
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBeNull();
  });
});

describe('focused navigation', () => {
  it.each(['展开导航', '工作台', '团队', '资产中心'])('expands from %s inside a topic', (name) => {
    const { result } = renderHook(useNavigationCollapse);
    act(() => result.current.focusTopic(true));
    const sidebar = () => <Sidebar {...props} activeSection="chat" conversationListRefs={{ chat: { current: null }, 'my-teams': { current: null } }}
      collapsed={result.current.compactNavigation}
      onToggleCollapse={result.current.toggleNavigation} />;
    const view = render(sidebar());
    expect(screen.getByRole('button', { name: '展开导航' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name }));
    view.rerender(sidebar());
    expect(result.current.topicFocused).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '收起导航' }));
    expect(result.current.compactNavigation).toBe(true);
    act(() => result.current.focusTopic(false));
    expect(result.current.compactNavigation).toBe(false);
  });

  it('keeps task, topic and normal collapse preferences independent and resets on exit', () => {
    const { result } = renderHook(useNavigationCollapse);
    act(() => result.current.toggleNavigation());
    act(() => result.current.focusTopic(true));
    act(() => result.current.toggleNavigation());
    act(() => result.current.focusTask(true));
    expect(result.current.compactNavigation).toBe(true);
    act(() => result.current.toggleNavigation());
    expect(result.current.compactNavigation).toBe(false);
    act(() => result.current.focusTask(false));
    expect(result.current.compactNavigation).toBe(false);
    act(() => result.current.focusTopic(false));
    expect(result.current.compactNavigation).toBe(true);
    act(() => result.current.toggleNavigation());
    act(() => result.current.focusTopic(true));
    expect(result.current.compactNavigation).toBe(true);
  });
});
