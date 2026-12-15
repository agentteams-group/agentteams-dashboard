import { createRef, type ReactElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render as renderWithReact, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { QueryProvider } from '@/lib/query-provider';
import { DashboardHeader } from './header';
import { MobileQuickBar } from './mobile-quick-bar';

vi.mock('@/components/theme/theme-provider', () => ({ useTheme: () => ({ resolvedTheme: { id: 'light', base: 'light' }, setTheme: vi.fn(), locked: false }) }));
vi.mock('@/hooks/use-assistant-task-feed', () => ({ useAssistantTaskFeed: () => ({ workflows: [], loading: false, degraded: false, partialError: false }) }));
vi.mock('./notification-popover', () => ({ NotificationPopover: () => null }));
vi.mock('./connection-status', () => ({ ConnectionStatus: () => null }));
vi.mock('@/components/plugins/plugin-toolbar-buttons', () => ({ PluginToolbarButtons: () => null }));
vi.mock('./command-palette', async importOriginal => ({
  ...(await importOriginal<typeof import('./command-palette')>()),
  useGlobalSearch: (query: string) => query ? [] : [
    { entity: 'section', name: '首页', section: 'overview', subtitle: '', phase: '' },
    { entity: 'section', name: '任务看板', section: 'tasks', subtitle: '', phase: '' },
  ],
}));

afterEach(cleanup);

function render(ui: ReactElement) {
  return renderWithReact(ui, { wrapper: QueryProvider });
}

it('provides the commercial AgentCore entry in the Dashboard header', () => {
  render(<TooltipProvider>
    <DashboardHeader isConnected workerCount={0} teamCount={0} managerCount={0} versionString={undefined} isRefreshingAll={false} searchQuery="" onSearchChange={vi.fn()} onNavClick={vi.fn()} onRefreshAll={vi.fn()} onOpenMobileMenu={vi.fn()} onOpenSettings={vi.fn()} />
  </TooltipProvider>);
  const link = screen.getByRole('link', { name: /AgentCore 商业版/ });
  expect(link.closest('header')).not.toBeNull();
  expect(link).toHaveAttribute('href', 'https://www.aliyun.com/product/agentcore');
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  expect(link.querySelector('img')).toHaveAttribute('src', expect.stringMatching(/\/agentcore-logo\.svg$/));
  const breadcrumb = screen.getByRole('navigation', { name: '面包屑' });
  const logo = breadcrumb.querySelector('img');
  expect(logo).toHaveAttribute('src', expect.stringMatching(/\/agentteams-logo\.svg$/));
  expect(logo).toHaveAttribute('width', '30');
});

it('opens the shared search field from the mobile bar and forwards the query', async () => {
  const searchRef = createRef<HTMLInputElement>();
  const onSearchChange = vi.fn();
  render(<TooltipProvider>
    <DashboardHeader isConnected workerCount={0} teamCount={0} managerCount={0} versionString={undefined} isRefreshingAll={false} searchQuery="" searchInputRef={searchRef} onSearchChange={onSearchChange} onNavClick={vi.fn()} onRefreshAll={vi.fn()} onOpenMobileMenu={vi.fn()} onOpenSettings={vi.fn()} />
    <MobileQuickBar onSearch={() => searchRef.current?.focus()} />
  </TooltipProvider>);
  expect(screen.queryByRole('group', { name: '资源数量' })).toBeNull();
  expect(screen.queryByRole('group', { name: '工作状态' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '搜索' }));
  const input = screen.getByRole('textbox', { name: '搜索工作区' });
  expect(input).toHaveFocus();
  fireEvent.change(input, { target: { value: '团队' } });
  await waitFor(() => expect(onSearchChange).toHaveBeenLastCalledWith('团队'));
});

it('keeps the header actions collapsed on mobile until the more button is activated', () => {
  render(<TooltipProvider><DashboardHeader isConnected workerCount={0} teamCount={0} managerCount={0} versionString={undefined} isRefreshingAll={false} searchQuery="" onSearchChange={vi.fn()} onNavClick={vi.fn()} onRefreshAll={vi.fn()} onOpenMobileMenu={vi.fn()} onOpenSettings={vi.fn()} /></TooltipProvider>);
  const more = screen.getByRole('button', { name: '更多操作' });
  const actions = document.getElementById(more.getAttribute('aria-controls')!);
  expect(more).toHaveAttribute('aria-expanded', 'false');
  expect(actions).toHaveClass('hidden', 'md:flex');

  fireEvent.click(more);
  expect(more).toHaveAttribute('aria-expanded', 'true');
  expect(actions).not.toHaveClass('hidden');
  expect(actions).toContainElement(screen.getByRole('button', { name: '刷新所有数据' }));

  fireEvent.click(more);
  expect(more).toHaveAttribute('aria-expanded', 'false');
  expect(actions).toHaveClass('hidden', 'md:flex');
});

it('shows shortcuts on focus, an empty result after typing, and restores shortcuts on clear', async () => {
  render(<TooltipProvider><DashboardHeader isConnected workerCount={0} teamCount={0} managerCount={0} versionString={undefined} isRefreshingAll={false} searchQuery="" onSearchChange={vi.fn()} onNavClick={vi.fn()} onRefreshAll={vi.fn()} onOpenMobileMenu={vi.fn()} onOpenSettings={vi.fn()} /></TooltipProvider>);
  const input = screen.getByRole('textbox', { name: '搜索工作区' });
  fireEvent.focus(input);
  expect(screen.getByRole('region', { name: '常用页面' })).toBeVisible();
  expect(screen.getByRole('button', { name: '任务看板' })).toBeVisible();
  fireEvent.change(input, { target: { value: '不存在的任务' } });
  expect(await screen.findByText('没有找到匹配结果')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '清除搜索' }));
  expect(input).toHaveValue('');
  expect(input).toHaveFocus();
  expect(screen.getByRole('region', { name: '常用页面' })).toBeVisible();
});

it('opens the current search field with the global shortcut and closes it with Escape', () => {
  render(<TooltipProvider><DashboardHeader isConnected workerCount={0} teamCount={0} managerCount={0} versionString={undefined} isRefreshingAll={false} searchQuery="" onSearchChange={vi.fn()} onNavClick={vi.fn()} onRefreshAll={vi.fn()} onOpenMobileMenu={vi.fn()} onOpenSettings={vi.fn()} /></TooltipProvider>);
  const input = screen.getByRole('textbox', { name: '搜索工作区' });
  fireEvent.keyDown(window, { key: 'k', metaKey: true });
  expect(input).toHaveFocus();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(input).not.toHaveFocus();
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  expect(input).toHaveFocus();
});

it('reveals the collapsed header when opening workspace search', async () => {
  const onRevealSearch = vi.fn();
  render(<TooltipProvider><DashboardHeader collapsed onRevealSearch={onRevealSearch} isConnected workerCount={0} teamCount={0} managerCount={0} versionString={undefined} isRefreshingAll={false} searchQuery="" onSearchChange={vi.fn()} onNavClick={vi.fn()} onRefreshAll={vi.fn()} onOpenMobileMenu={vi.fn()} onOpenSettings={vi.fn()} /></TooltipProvider>);
  const input = screen.getByRole('textbox', { name: '搜索工作区' });
  expect(input.closest('header')).toHaveClass('md:hidden');
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  expect(onRevealSearch).toHaveBeenCalledOnce();
  await waitFor(() => expect(input).toHaveFocus());
});

it('keeps search open through the results and closes after the mouse leaves both', () => {
  render(<TooltipProvider><DashboardHeader isConnected workerCount={0} teamCount={0} managerCount={0} versionString={undefined} isRefreshingAll={false} searchQuery="" onSearchChange={vi.fn()} onNavClick={vi.fn()} onRefreshAll={vi.fn()} onOpenMobileMenu={vi.fn()} onOpenSettings={vi.fn()} /></TooltipProvider>);
  const input = screen.getByRole('textbox', { name: '搜索工作区' });
  fireEvent.click(input);
  const result = screen.getByRole('button', { name: '任务看板' });
  const moveFrom = (from: Element, to: Element) => {
    const event = new MouseEvent('pointerout', { bubbles: true, relatedTarget: to });
    Object.defineProperty(event, 'pointerType', { value: 'mouse' });
    fireEvent(from, event);
  };
  moveFrom(input, result);
  expect(result).toBeVisible();
  moveFrom(result, screen.getByRole('navigation', { name: '面包屑' }));
  expect(screen.queryByRole('region', { name: '常用页面' })).toBeNull();
});
