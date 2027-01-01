import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { TaskNavigation } from '../task-navigation';

// 9/17 装验反馈回归：任务看板项目视图**右栏详情独立滚动**——
// 详情卡内层必须有 overflow-y-auto + max-h 容器（滚动只动详情，
// 不带着整个页面滚）。mock 面=数据 hooks（组件逻辑不动）。

const FAKE_PROJECT = {
  runId: 'proj-1',
  name: '测试项目',
  status: 'active' as const,
  roomId: '!room:example.org',
  workers: ['w1'],
  phases: [],
  createdAt: 1,
  source: 'minio', // minio 源 → 右栏渲染任务网格（不拉 WorkflowDetail API）
};

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

vi.mock('@/lib/matrix-store', () => ({
  useMatrixStore: (fn?: (_s: unknown) => unknown) => fn ? fn({ isLoggedIn: true }) : { isLoggedIn: true },
}));
vi.mock('@/components/dashboard/use-active-section', () => ({
  useActiveSection: () => ({ setActiveSection: vi.fn() }),
}));
vi.mock('@/hooks/use-agentteams-managers', () => ({
  useManagers: () => ({ data: [] }),
}));
vi.mock('@/hooks/use-agentteams-workers', () => ({
  useWorkers: () => ({ data: [] }),
}));
vi.mock('@/hooks/use-room-archive', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/use-room-archive')>();
  const data = { rooms: [] };
  return { ...actual, useArchivedRooms: () => ({ data }), useSetRoomArchived: () => ({ mutateAsync: roomNavigation.archive }) };
});
vi.mock('@/hooks/use-projects', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/hooks/use-projects')>(),
  useApiTaskBoard: () => ({
    projects: [FAKE_PROJECT],
    tasks: viewPreference.tasks,
    degraded: false,
    refetch: vi.fn(),
  }),
}));
vi.mock('@/hooks/use-task-board', () => ({
  useMergedTaskBoard: () => ({
    projects: [],
    tasks: [],
    scannedKeys: [],
    matchedPrefixes: [],
    bucket: 'b',
    error: null,
    refetch: vi.fn(),
  }),
  useLogTaskBoardScan: vi.fn(),
}));
vi.mock('@/lib/task-store', () => ({
  useTaskStore: (sel?: (_s: unknown) => unknown) =>
    sel
      ? sel({ tasks: viewPreference.live, clearTasks: vi.fn() })
      : { tasks: viewPreference.live, clearTasks: vi.fn() },
}));
const viewPreference = vi.hoisted(() => ({ value: 'projects', tasks: [] as import('@/hooks/use-task-board').BoardTask[], live: {} as Record<string, import('@/lib/task-store').TaskEntry> }));
const roomNavigation = vi.hoisted(() => ({ open: vi.fn(), archive: vi.fn().mockResolvedValue(undefined), joined: ['!execution:test'] as string[] }));
vi.mock('@/lib/open-chat-room', () => ({ openChatRoom: roomNavigation.open }));
vi.mock('@/hooks/use-chat-room-access', () => ({ useChatRoomAccess: () => ({ state: 'joined', joinedRooms: roomNavigation.joined }) }));
// 视图模式/选中项目持久化：直接给 projects 视图 + 选中 proj-1
vi.mock('@/lib/use-persistent-state', () => ({
  usePersistentState: (key: string, initial: unknown) => {
    if (key === 'agentteams:tasks-view') return [viewPreference.value, vi.fn()];
    if (key === 'agentteams:tasks-selected-project') return ['proj-1', vi.fn()];
    return [initial, vi.fn()];
  },
}));

import { TasksSection } from './tasks-section';
import { TooltipProvider } from '@/components/ui/tooltip';

// 真实 react-query 环境（项目视图的 room 时间戳兜底 hook 走 useQueries；
// 此处 query 均为空列表/不启用，零网络）。
const makeQueryClient = () =>
  new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
const renderSection = (qc = makeQueryClient(), focus: ((_focused: boolean) => void) | null = null) => {
  return render(
    <QueryClientProvider client={qc}>
      <TaskNavigation.Provider value={focus}><TooltipProvider><TasksSection /></TooltipProvider></TaskNavigation.Provider>
    </QueryClientProvider>,
  );
};
const taskCard = (title: RegExp, queries: Pick<typeof screen, 'getAllByRole'> = screen) =>
  queries.getAllByRole('button', { name: title }).find(button => button.hasAttribute('aria-pressed'))!;

describe('任务看板项目视图：右栏详情独立滚动（9/17 验收反馈）', () => {
  it('does not roll accepted subtask progress back when an older completion message is replayed', () => {
    viewPreference.value = 'kanban';
    const base = { projectId: 'proj-1', assignedTo: 'worker', roomId: '', dependsOn: [], createdAt: 0, outcome: null, source: 'api' };
    viewPreference.tasks = [
      { ...base, runId: 'main', title: '交付统计工具', status: 'in_progress' },
      { ...base, runId: 'analysis', parentTaskId: 'main', title: '已验收的需求', status: 'completed' },
    ];
    viewPreference.live = { analysis: { runId: 'analysis', title: '已验收的需求', status: 'submitted', roomId: '!task:test', senderMatrixUserId: 'worker', subagents: [], steps: [], createdAt: 1, updatedAt: 1 } };
    renderSection();
    expect(screen.getByRole('region', { name: '任务流程' })).toHaveTextContent('子任务 1/1 已完成');
  });
  it('requests compact navigation only while viewing a single task', async () => {
    viewPreference.value = 'kanban';
    viewPreference.tasks = [{ runId: 'task-nav', title: '查看单个任务', status: 'in_progress',
      projectId: 'proj-1', assignedTo: 'worker', roomId: '', dependsOn: [], createdAt: 0, outcome: null, source: 'api' }];
    const focus = vi.fn();
    renderSection(makeQueryClient(), focus);
    expect(focus).not.toHaveBeenCalled();
    fireEvent.click(taskCard(/查看单个任务/));
    const detail = await screen.findByRole('region', { name: '查看单个任务' });
    expect(focus).toHaveBeenLastCalledWith(true);
    fireEvent.click(within(detail).getByRole('button', { name: '返回看板' }));
    expect(focus).toHaveBeenLastCalledWith(false);
  });
  it('shows only main tasks on the board, then opens their subtasks and execution details', async () => {
    viewPreference.value = 'kanban';
    const base = {projectId:'proj-1',teamId:'team',assignedTo:'worker',roomId:'',dependsOn:[],createdAt:0,outcome:null,source:'api'};
    viewPreference.tasks = [
      {...base,runId:'main',title:'交付优先级筛选',status:'in_progress'},
      {...base,runId:'analysis',parentTaskId:'main',title:'分析筛选规则',status:'completed'},
      {...base,runId:'dev',parentTaskId:'main',title:'实现筛选接口',status:'pending',dependsOn:['analysis']},
      {...base,runId:'other-main',title:'另一项独立交付',status:'pending'},
    ];
    renderSection();
    const flow=screen.getByRole('region',{name:'任务流程'});
    expect(within(flow).queryByText('分析筛选规则')).toBeNull();
    expect(within(flow).queryByText('实现筛选接口')).toBeNull();
    expect(within(flow).getByText(/子任务 1\/2 已完成/)).toBeInTheDocument();
    const card = taskCard(/交付优先级筛选/, within(flow));
    const traceLink = within(card).getByRole('link', { name: '查看任务 Trace' });
    expect(traceLink).toHaveAttribute('href', '#console/governance/tracing?task=main&team=team');
    fireEvent.keyDown(traceLink, { key: 'Enter' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(card);
    const detail = await screen.findByRole('region', { name: '交付优先级筛选' });
    fireEvent.mouseDown(within(detail).getByRole('tab', { name: '拓扑图' }), { button: 0 });
    const graph = within(detail).getByRole('group', { name: '任务依赖图' });
    const toggle = within(detail).getByRole('button', { name: /完整依赖/ });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(graph).toHaveTextContent('分析筛选规则');
    const node = within(graph).getByRole('button', { name: /实现筛选接口/ });
    const canvas = within(detail).getByRole('region', { name: '拖动平移拓扑图' });
    canvas.setPointerCapture = vi.fn();
    const pointer = { pointerId: 3, button: 0, isPrimary: true };
    const initial = [canvas.scrollLeft, canvas.scrollTop];
    fireEvent.pointerDown(node, { ...pointer, clientX: 90, clientY: 70 });
    fireEvent.pointerMove(canvas, { ...pointer, clientX: 60, clientY: 50 });
    fireEvent.pointerUp(canvas, pointer);
    fireEvent.click(node, { detail: 1 });
    expect(node).toHaveAttribute('aria-pressed', 'false');
    expect([canvas.scrollLeft, canvas.scrollTop]).toEqual([initial[0] + 30, initial[1] + 20]);
    fireEvent.click(within(detail).getByRole('button', { name: '适配' }));
    expect([canvas.scrollLeft, canvas.scrollTop]).toEqual(initial);
    fireEvent.pointerDown(node, pointer);
    fireEvent.pointerUp(node, pointer);
    fireEvent.click(node, { detail: 1 });
    expect(node).toHaveAttribute('aria-pressed', 'true');
    fireEvent.mouseDown(within(detail).getByRole('tab', { name: '任务概要' }), { button: 0 });
    expect(await within(detail).findByRole('link', { name: '查看任务 Trace' })).toHaveAttribute('href', traceLink.getAttribute('href'));
    fireEvent.mouseDown(within(detail).getByRole('tab', { name: '拓扑图' }), { button: 0 });
    expect(within(graph).getByRole('button', { name: /实现筛选接口/ })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(detail).getByRole('button', { name: '返回看板' }));
    expect(taskCard(/交付优先级筛选/)).toBeInTheDocument();
  });
  afterEach(() => {
    cleanup();
    window.history.replaceState(null, '', '#workbench/tasks');
    viewPreference.value = 'projects';
    viewPreference.tasks = [];
    viewPreference.live = {};
    window.history.replaceState(null, '', '#');
    vi.unstubAllGlobals();
  });

  it('ignores retired project links and saved project views', () => {
    window.history.replaceState(null, '', '#workbench/tasks?view=projects&project=proj-1');
    renderSection();
    expect(screen.getByText('暂无任务')).toBeInTheDocument();
    expect(screen.queryByText('项目')).toBeNull();
    expect(screen.queryByText('测试项目')).toBeNull();
  });
});

it('shows one restrained empty board instead of eight colored empty columns', () => {
  viewPreference.value = 'kanban';
  renderSection();
  expect(screen.getByText('暂无任务')).toBeInTheDocument();
  expect(screen.queryByText('待办')).toBeNull();
  expect(screen.queryByLabelText('任务状态汇总')).toBeNull();
  const header = screen.getByRole('heading', { name: '任务' }).closest('[data-slot="section-header"]') as HTMLElement;
  expect(within(header).getByRole('textbox', { name: '搜索任务' })).toBeInTheDocument();
  expect(within(header).getByRole('button', { name: '归档任务' })).toBeInTheDocument();
  cleanup();
  viewPreference.value = 'projects';
});

it('puts the task title before subtask progress and hides an identical task ID', () => {
  viewPreference.value = 'kanban';
  const base = { projectId: 'proj-1', assignedTo: 'worker', roomId: '', dependsOn: [], createdAt: 0, outcome: null, source: 'api' };
  viewPreference.tasks = [
    { ...base, runId: 'delivery-01', title: 'delivery-01', status: 'in_progress' },
    { ...base, runId: 'child', parentTaskId: 'delivery-01', title: '实现功能', status: 'completed' },
  ];
  renderSection();
  const card = taskCard(/delivery-01/);
  const title = within(card).getByText('delivery-01');
  const progress = within(card).getByLabelText('子任务进度');
  expect(title.compareDocumentPosition(progress) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('opens the selected task detail and keeps populated groups at a fixed height', async () => {
  viewPreference.value = 'kanban';
  viewPreference.tasks = [{ runId: 'task-demo', title: '检查交付文件', status: 'in_progress', assignedTo: '分析助手', projectId: 'proj-1', roomId: '', dependsOn: [], createdAt: 0, outcome: null, source: 'api' }];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.includes('/files') ? (url.includes('view=text') ? { text: '已验证的交付文件' } : { files: [{ name: '报告.md', version: 'v1' }] }) : { summary: '核对分析结论和原始文件', status: 'submitted' })));
  renderSection();
  const card = taskCard(/检查交付文件/);
  expect(card.closest('[class*="h-[360px]"]')).not.toBeNull();
  expect(within(card).queryByText('进行中')).toBeNull();
  expect(within(card).getByLabelText('任务正在执行')).toHaveClass('motion-safe:animate-spin');
  expect(card.closest('[class*="h-[360px]"]')?.querySelector('[aria-hidden="true"]')).toHaveStyle({ backgroundColor: '#CB9300' });
  fireEvent.click(card);
  const detail = await screen.findByRole('region', { name: '检查交付文件' });
  fireEvent.mouseDown(within(detail).getByRole('tab', { name: '拓扑图' }), { button: 0 });
  fireEvent.mouseDown(within(detail).getByRole('tab', { name: '节点产物' }), { button: 0 });
  expect(await within(detail).findByRole('button', { name: '报告.md' })).toBeInTheDocument();
  expect(await within(detail).findByText('已验证的交付文件')).toBeInTheDocument();
  expect(within(detail).getByText('待验收')).toBeInTheDocument();
  cleanup();
  window.history.replaceState(null, '', '#workbench/tasks');
  vi.unstubAllGlobals();
  viewPreference.value = 'projects';
  viewPreference.tasks = [];
});

it('separates lifecycle columns from attention states and places submitted tasks in review', () => {
  viewPreference.value = 'kanban';
  viewPreference.tasks = [{ runId: 'review-task', title: '待确认的报告', status: 'submitted', assignedTo: '审核', projectId: 'proj-1', roomId: '', dependsOn: [], createdAt: 0, outcome: null, source: 'api' }];
  renderSection();
  const flow = screen.getByRole('region', { name: '任务流程' });
  const attention = screen.getByRole('region', { name: '需要关注' });
  expect(within(flow).getAllByText(/^(待办|已派发|进行中|待验收|已完成)$/).map(el => el.textContent)).toEqual(['待办', '已派发', '进行中', '待验收', '已完成']);
  expect(within(attention).getAllByText(/^(阻塞|需修订|失败)$/).map(el => el.textContent)).toEqual(['阻塞', '需修订', '失败']);
  const card = taskCard(/待确认的报告/, within(flow));
  expect(card.closest('[class*="h-[360px]"]')).toHaveTextContent('待验收');
  expect(within(card).queryByLabelText('任务正在执行')).toBeNull();
  cleanup();
  viewPreference.value = 'projects';
  viewPreference.tasks = [];
});

it('shows the recorded cancellation reason in the task overview', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ status: 'cancelled', cancel_reason: '停止重复执行' })));
  viewPreference.value = 'kanban';
  viewPreference.tasks = [{ runId: 'cancel-1', title: '取消验证', status: 'cancelled', assignedTo: '成员', roomId: '', dependsOn: [], createdAt: 0, outcome: null, source: 'api' }];
  renderSection();
  fireEvent.click(taskCard(/取消验证/));
  expect(await screen.findByText('停止重复执行')).toBeInTheDocument();
  expect(screen.getByText('取消原因')).toBeInTheDocument();
  vi.unstubAllGlobals();
  viewPreference.tasks = [];
  viewPreference.value = 'projects';
});

it('keeps cancelled tasks out of the attention queue', () => {
  viewPreference.value = 'kanban';
  viewPreference.tasks = [{ runId: 'cancelled-task', title: '已取消的旧验收', status: 'cancelled', assignedTo: '成员', projectId: 'proj-1', roomId: '', dependsOn: [], createdAt: 0, outcome: null, source: 'api' }];
  renderSection();
  expect(within(screen.getByRole('region', { name: '需要关注' })).queryByText('已取消的旧验收')).toBeNull();
  expect(within(screen.getByRole('region', { name: '已取消' })).getByText('已取消的旧验收')).toBeInTheDocument();
  cleanup();
  viewPreference.value = 'projects';
  viewPreference.tasks = [];
});

describe('task collaboration room entry', () => {
  afterEach(() => {
    cleanup();
    window.history.replaceState(null, '', '#workbench/tasks');
    viewPreference.value = 'projects';
    viewPreference.tasks = [];
    viewPreference.live = {};
    roomNavigation.joined = ['!execution:test'];
    roomNavigation.open.mockClear();
    roomNavigation.archive.mockClear();
    vi.unstubAllGlobals();
  });
  function task() {
    viewPreference.value = 'kanban';
    viewPreference.tasks = [{ runId: 'task-room', title: '执行分析', status: 'in_progress', assignedTo: '分析助手', projectId: 'proj-1', roomId: '!source:test', dependsOn: [], createdAt: 0, outcome: null, source: 'api' }];
  }
  it('keeps history read-only and scoped when node and project IDs collide', async () => {
    task();
    const current = viewPreference.tasks[0];
    const history = { ...current, kind: 'history' as const, runId: 'legacy-1', status: 'blocked' as const, legacyStatus: 'active' };
    viewPreference.tasks.push({ ...history, teamId: 'alpha', title: '原任务 A' }, { ...history, teamId: 'beta', title: '原任务 B' });
    const fetch = vi.fn(async (_url: string) => Response.json({
      task_kind: 'history', task_id: 'legacy-1', team_id: 'alpha', legacy_status: 'active', legacy_project_id: '1',
      tasks: [{ task_id: current.runId, title: '旧步骤', status: 'assigned' }],
    }));
    vi.stubGlobal('fetch', fetch);
    renderSection();
    expect(within(screen.getByRole('region', { name: '需要关注' })).queryByText('原任务 A')).toBeNull();
    fireEvent.click(screen.getByText(/历史任务（只读）/));
    expect(screen.getByText('原任务 B')).toBeInTheDocument();
    fireEvent.click(screen.getByText('原任务 A'));
    const page = within(await screen.findByRole('region', { name: '历史任务详情' }));
    expect(await page.findByText('旧步骤')).toBeVisible();
    expect(page.getByText(/原状态 active/)).toBeVisible();
    expect(page.getAllByRole('button')).toHaveLength(1);
    expect(page.queryByRole('link')).toBeNull();
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([expect.stringContaining('/tasks/legacy-1/meta/?team=alpha')]);
  });

  it('opens the same board details when following a conversation task link', async () => {
    task();
    viewPreference.tasks[0].teamId = 'travel-crew';
    viewPreference.tasks[0].status = 'pending';
    window.history.replaceState(null, '', '#workbench/tasks?task=task-room&team=travel-crew');
    renderSection();
    const detail = await screen.findByRole('region', { name: '执行分析' });
    const overview = within(detail).getByRole('tabpanel', { name: '任务概要' });
    expect(await within(overview).findByText('task-room')).toBeInTheDocument();
    fireEvent.click(within(detail).getByRole('button', { name: '返回看板' }));
    expect(screen.queryByRole('region', { name: '执行分析' })).toBeNull();
    expect(window.location.hash).toBe('#workbench/tasks');
  });
  it('returns to the original collaboration room from the shared task details', async () => {
    task();
    viewPreference.tasks[0].teamId = 'travel-crew';
    viewPreference.tasks[0].status = 'pending';
    window.history.replaceState(null, '', '#workbench/tasks?task=task-room&team=travel-crew&fromRoom=%21execution%3Atest&fromTask=parent');
    renderSection();
    const detail = await screen.findByRole('region', { name: '执行分析' });
    expect(within(detail).getByRole('tab', { name: '任务概要' })).toHaveAttribute('aria-selected', 'true');
    expect(within(detail).getByRole('link', { name: '返回协作房间' }))
      .toHaveAttribute('href', '#workbench/tasks/parent/collaboration?room=!execution%3Atest');
  });
  it('moves a refreshed task between columns while keeping the board mounted and ignoring a stale chat status', async () => {
    task();
    viewPreference.tasks[0].status = 'assigned';
    viewPreference.live = { 'task-room': { runId: 'task-room', title: '执行分析', status: 'assigned', roomId: '!source:test', senderMatrixUserId: 'worker', steps: [], subagents: [], createdAt: 0, updatedAt: 1 } };
    const client = makeQueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}><TooltipProvider>{children}</TooltipProvider></QueryClientProvider>;
    const { rerender } = render(<TasksSection />, { wrapper });
    const card = taskCard(/执行分析/);
    const previousColumn = card.closest('[class*="h-[360px]"]')!;
    expect(previousColumn).toHaveTextContent('已派发');
    viewPreference.tasks = viewPreference.tasks.map(item => ({ ...item, status: 'in_progress' }));
    rerender(<TasksSection />);
    await waitFor(() => expect(within(previousColumn as HTMLElement).queryByRole('button', { name: /执行分析/ })).toBeNull());
    expect(taskCard(/执行分析/).closest('[class*="h-[360px]"]')).toHaveTextContent('进行中');
    expect(previousColumn.isConnected).toBe(true);
  });
  it('disables an undispatched task room with an explicit reason and makes no metadata request', () => {
    task();
    viewPreference.tasks[0].status = 'pending';
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    renderSection();
    const entry = screen.getByRole('button', { name: '进入协作房间' });
    expect(entry).toBeDisabled();
    expect(entry).toHaveAttribute('title', '任务尚未派发，协作房间未创建');
    fireEvent.click(entry);
    fireEvent.click(entry.parentElement!);
    expect(fetch).not.toHaveBeenCalled();
    expect(roomNavigation.open).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('opens a pending task from its short preview without reading absent metadata', async () => {
    task();
    viewPreference.tasks[0].status = 'pending';
    const fetch = vi.fn(async (_url: string) => Response.json({ files: [] }));
    vi.stubGlobal('fetch', fetch);
    renderSection();
    fireEvent.click(within(taskCard(/执行分析/)).getByRole('button', { name: '预览任务 执行分析' }));
    const preview = await screen.findByRole('dialog', { name: '任务预览：执行分析' });
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(within(preview).getByRole('button', { name: '查看完整详情' }));
    const detail = await screen.findByRole('region', { name: '执行分析' });
    fireEvent.mouseDown(within(detail).getByRole('tab', { name: '拓扑图' }), { button: 0 });
    fireEvent.mouseDown(within(detail).getByRole('tab', { name: '节点产物' }), { button: 0 });
    expect(await within(detail).findByText('暂无产物')).toBeInTheDocument();
    expect(fetch.mock.calls.every(([url]) => !String(url).includes('/meta'))).toBe(true);
  });
  it('keeps a known execution room reachable even if task dispatch status has not caught up', () => {
    task();
    viewPreference.tasks[0].status = 'pending';
    viewPreference.tasks[0].executionRoomId = '!execution:test';
    renderSection();
    const entry = screen.getByRole('button', { name: '进入协作房间' });
    expect(entry).toBeEnabled();
    fireEvent.click(entry);
    expect(roomNavigation.open).toHaveBeenCalledWith('!execution:test', 'task-room');
  });
  it('keeps the source link and resolves the real collaboration room on click', async () => {
    task();
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ room_id: 'room:!execution:test' }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    renderSection();
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '进入协作房间' })).not.toHaveTextContent('进入协作房间');
    expect(screen.getByRole('button', { name: '查看来源会话' })).not.toHaveTextContent('查看来源会话');
    fireEvent.click(screen.getByRole('button', { name: '查看来源会话' }));
    expect(roomNavigation.open).toHaveBeenLastCalledWith('!source:test');
    fireEvent.click(screen.getByRole('button', { name: '进入协作房间' }));
    await vi.waitFor(() => expect(roomNavigation.open).toHaveBeenLastCalledWith('!execution:test', 'task-room'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('cancels a running main task and offers archive independently of its status', async () => {
    task();
    Object.assign(viewPreference.tasks[0], { kind: 'main', teamId: 'team', executionRoomId: '!execution:test' });
    const fetch = vi.fn().mockImplementation(async () => Response.json({ projection: 'applied' }));
    vi.stubGlobal('fetch', fetch);
    renderSection();
    fireEvent.click(screen.getByRole('button', { name: '取消任务 执行分析' }));
    const dialog = screen.getByRole('dialog', { name: '取消任务' });
    const confirm = within(dialog).getByRole('button', { name: '确认取消' });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: ' 需求变更 ' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(`${basePath}/api/agentteams/tasks/task-room/cancel/?team=team`,
      expect.objectContaining({ method: 'POST', body: '{"reason":"需求变更"}' })));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: '归档任务 执行分析' }));
    const archive = screen.getByRole('alertdialog', { name: '归档任务？' });
    expect(archive).toHaveTextContent('任务仍在进行');
    fireEvent.click(within(archive).getByRole('button', { name: '确认归档' }));
    await waitFor(() => expect(roomNavigation.archive).toHaveBeenCalledWith({ roomId: '!execution:test', archived: true }));
  });
  it('switches to a reworked node and previews the selected file by team and version', async () => {
    task();
    const main = viewPreference.tasks[0];
    main.kind = 'main';
    main.teamId = 'team';
    const fetch = vi.fn(async (input: string) => {
      const url = new URL(input, 'http://dashboard.test');
      if (url.pathname.endsWith('/meta/')) return Response.json({ tasks: [
        { task_id: 'new-db', title: '数据库迁移', status: 'planned', assigned_to: '@database-agent:matrix.test', spec: '修复数据库迁移脚本\n同时验证回滚路径和现有数据', rework_of: 'old-db' },
        { task_id: 'new-review', title: '集成验收', status: 'planned', depends_on: ['new-db'], rework_of: 'old-review' },
      ] });
      if (url.searchParams.has('view')) return Response.json({ text: 'SQL 内容', truncated: false });
      return Response.json({ files: url.pathname.includes('/new-db/') ? [
        { artifactId: 'migration', name: '迁移.sql', version: 'saved' },
        { name: '报告.md', version: 'v1' },
      ] : [] });
    });
    vi.stubGlobal('fetch', fetch);
    renderSection();
    fireEvent.click(taskCard(/执行分析/));
    const detail = await screen.findByRole('region', { name: '执行分析' });
    fireEvent.mouseDown(within(detail).getByRole('tab', { name: '拓扑图' }), { button: 0 });
    const node = await within(detail).findByRole('button', { name: /数据库迁移 · 待返工/ });
    expect(within(detail).getByRole('button', { name: /集成验收 · 等待上游验收/ })).toBeInTheDocument();
    expect(within(node).getByText('database-agent')).toBeInTheDocument();
    expect(within(node).getByText('修复数据库迁移脚本')).toBeInTheDocument();
    fireEvent.pointerMove(node, { pointerType: 'mouse' });
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent('同时验证回滚路径和现有数据');
    expect(node).toHaveAttribute('aria-pressed', 'false');
    expect(within(detail).queryByRole('heading', { name: '数据库迁移' })).toBeNull();
    fireEvent.click(node);
    expect(within(detail).getByRole('tab', { name: '子任务概要' })).toHaveAttribute('aria-selected', 'true');
    expect(within(detail).getByRole('heading', { name: '数据库迁移' })).toBeInTheDocument();
    expect(within(within(detail).getByRole('tabpanel', { name: '子任务概要' })).getByText(/同时验证回滚路径和现有数据/)).toBeInTheDocument();
    expect(within(detail).queryByRole('button', { name: '迁移.sql' })).toBeNull();
    fireEvent.mouseDown(within(detail).getByRole('tab', { name: '节点产物' }), { button: 0 });
    expect(await within(detail).findByRole('button', { name: '迁移.sql' })).toBeInTheDocument();
    expect(within(detail).getByRole('button', { name: '报告.md' })).toBeInTheDocument();
    expect(await within(detail).findByText('SQL 内容')).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith(`${basePath}/api/agentteams/tasks/new-db/files/?team=team&artifactId=migration&version=saved&view=text`, expect.anything());
    fireEvent.click(within(detail).getByRole('button', { name: '报告.md' }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(`${basePath}/api/agentteams/tasks/new-db/files/?team=team&name=%E6%8A%A5%E5%91%8A.md&version=v1&view=text`, expect.anything()));
    expect(within(detail).getByRole('link', { name: '下载' })).toHaveAttribute('download', '报告.md');
  });
  it.each([200, 503])('keeps the ordinary task view available without a preview (catalog %i)', async status => {
    task();
    Object.assign(viewPreference.tasks[0], { kind: 'main', teamId: 'studio' });
    const fetch = vi.fn(async (input: string) => input.includes('/meta/')
      ? Response.json({ tasks: [{ task_id: 'cut', title: '视频剪辑', status: 'in_progress' }] })
      : Response.json({ files: [] }, { status }));
    vi.stubGlobal('fetch', fetch);
    renderSection();
    fireEvent.click(taskCard(/执行分析/));
    await waitFor(() => expect(fetch.mock.calls.some(([url]) => url.includes('/cut/files/'))).toBe(true));
    expect(screen.getByRole('tab', { name: '视频审片' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '任务概要' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.mouseDown(screen.getByRole('tab', { name: '拓扑图' }), { button: 0 });
    expect(screen.getByRole('tab', { name: '拓扑图' })).toHaveAttribute('aria-selected', 'true');
    expect(fetch.mock.calls.some(([url]) => url.includes('artifactId='))).toBe(false);
  });
  it.each([
    ['ppt', 'PPT 审稿'], ['video', '视频审片'], ['music', '音乐制作'], ['development', '研发工作台'],
  ])('resolves an authorized %s link after loading the plan', async (id, label) => {
    task();
    Object.assign(viewPreference.tasks[0], { kind: 'main', teamId: 'studio' });
    window.history.replaceState(null, '', '#workbench/tasks?task=task-room&team=studio&workbench=' + id);
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ workbenches: [id], tasks: [], files: [] })));
    renderSection();
    await waitFor(() => expect(screen.getByRole('tab', { name: label })).toHaveAttribute('aria-selected', 'true'));
  });

  it.each([{ tags: [] }, { tags: ['ppt'] }])('prevents a URL from overriding $tags', async ({ tags }) => {
    task();
    Object.assign(viewPreference.tasks[0], { kind: 'main', teamId: 'studio', title: '写歌' });
    window.history.replaceState(null, '', '#workbench/tasks?task=task-room&team=studio&workbench=music');
    const fetch = vi.fn(async (_url: string) => Response.json({ workbenches: tags, tasks: [], description: '计划已加载' }));
    vi.stubGlobal('fetch', fetch);
    renderSection();
    await screen.findByText('计划已加载');
    expect(screen.getByRole('tab', { name: '任务概要' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('tab', { name: '音乐制作' })).toBeNull();
    expect(fetch.mock.calls.some(([url]) => url.includes('/files/'))).toBe(false);
  });

  it.each([
    { title: '整理清单', workbenches: ['development'], visible: ['研发工作台'] },
    { title: '开发视频剪辑', workbenches: ['ppt'], visible: ['PPT 审稿'] },
    { title: '短片配乐', workbenches: ['video', 'music'], visible: ['视频审片', '音乐制作'] },
    { title: '写歌', workbenches: [], visible: [] },
    { title: '准备发布', workbenches: ['ppt', 'video'], visible: ['PPT 审稿', '视频审片'] },
    { title: '开发 PPT 视频剪辑', workbenches: [], visible: [] },
  ])('uses the Leader selection for $title without probing file catalogs', async ({ title, workbenches, visible }) => {
    task();
    Object.assign(viewPreference.tasks[0], { kind: 'main', teamId: 'custom-team', title });
    const fetch = vi.fn(async (_url: string) => Response.json({ workbenches, tasks: [], description: '计划已加载' }));
    vi.stubGlobal('fetch', fetch);
    renderSection();
    fireEvent.click(taskCard(new RegExp(title)));
    await screen.findByText('计划已加载');
    expect(screen.queryByRole('button', { name: '更多工作台' })).not.toBeInTheDocument();
    for (const name of ['研发工作台', 'PPT 审稿', '视频审片', '音乐制作']) {
      expect(!!screen.queryByRole('tab', { name })).toBe(visible.includes(name));
    }
    expect(fetch.mock.calls.some(args => String(args[0]).includes('/files/'))).toBe(false);
  });

  it.each([
    ['短片配乐', ['音乐制作']],
    ['创作 60 秒抒情慢歌风原创纯音乐（旋律全新原创）', ['音乐制作']],
    ['为发布会写一首歌', ['音乐制作']],
    ['修复登录崩溃', ['研发工作台']],
    ['制作 PPT 和视频并配乐', ['PPT 审稿', '视频审片', '音乐制作']],
    ['整理清单', []],
  ] as const)('discovers workbenches for an untagged plan: %s', async (title, visible) => {
    task();
    Object.assign(viewPreference.tasks[0], { kind: 'main', teamId: 'studio', title });
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ tasks: [], description: '计划已加载' })));
    renderSection();
    fireEvent.click(taskCard(new RegExp(title)));
    await screen.findByText('计划已加载');
    const labels = ['研发工作台', 'PPT 审稿', '视频审片', '音乐制作'];
    expect(labels.filter(name => screen.queryByRole('tab', { name }))).toEqual(visible);
  });

  it.each([
    ['音乐制作', '关闭音乐制作'],
    ['研发工作台', '关闭研发工作台'],
  ])('opens %s manually when discovery misses the intended output', async (label, close) => {
    task();
    Object.assign(viewPreference.tasks[0], { kind: 'main', teamId: 'studio', title: '准备发布' });
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ tasks: [], files: [] })));
    renderSection();
    fireEvent.click(taskCard(/准备发布/));
    const trigger = await screen.findByRole('button', { name: '更多工作台' });
    expect(screen.queryByRole('tab', { name: label })).not.toBeInTheDocument();
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: label }));
    fireEvent.click(await screen.findByLabelText(close, {}, { timeout: 5000 }));
    expect(screen.getByRole('tab', { name: '任务概要' })).toHaveAttribute('aria-selected', 'true');
  });

  it('opens a development plan and room directly from task details before any edits', async () => {
    task();
    Object.assign(viewPreference.tasks[0], { kind: 'main', teamId: 'studio', title: '开发登录功能' });
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      tasks: [{ task_id: 'auth', title: '校验会话', status: 'in_progress' }],
    })));
    renderSection();
    fireEvent.click(taskCard(/开发登录功能/));
    fireEvent.mouseDown(await screen.findByRole('tab', { name: '研发工作台' }), { button: 0 });
    const dialog = within(await screen.findByRole('dialog', { name: '开发登录功能' }, { timeout: 5000 }));
    expect(await dialog.findByText(/校验会话/, { selector: 'summary' })).toBeVisible();
    const overview = dialog.getByRole('heading', { name: '任务概要' });
    expect(overview).toBeVisible();
    fireEvent.click(dialog.getByRole('button', { name: '拓扑图' }));
    const graph = within(screen.getByRole('dialog', { name: '任务拓扑图' }));
    expect(graph.getByLabelText('拖动平移拓扑图')).toBeVisible();
    fireEvent.click(graph.getByLabelText('关闭拓扑图'));
    fireEvent.click(dialog.getByLabelText('收起开发计划'));
    expect(overview).not.toBeVisible();
    fireEvent.click(dialog.getByLabelText('展开开发计划'));
    expect(overview).toBeVisible();
    expect(dialog.getByText('任务群聊')).toBeInTheDocument();
    fireEvent.click(dialog.getByLabelText('关闭研发工作台'));
    expect(screen.getByRole('tab', { name: '任务概要' })).toHaveAttribute('aria-selected', 'true');
  });
  it.each([
    ['制作 PPT', 'PPT 审稿', '等待首份演示稿', 'draft.pptx'],
    ['视频剪辑', '视频审片', '等待首段视频', 'cut.mp4'],
  ])('shows the first %s draft in the open workspace without bypassing confirmation', async (title, tab, waiting, name) => {
    task();
    Object.assign(viewPreference.tasks[0], { kind: 'main', teamId: 'studio', title });
    const client = makeQueryClient();
    let published = false;
    const fetch = vi.fn(async (input: string) => {
      if (input.includes('/meta/')) return Response.json({ tasks: [] });
      if (input.includes('view=text')) return Response.json({ text: '### S01｜雨夜 · 00:00–00:04' });
      return Response.json({ files: [
        ...(name.endsWith('.mp4') ? [{ name: '分镜.md', kind: 'output', version: 's1' }] : []),
        ...(published ? [{ name: 'preview/' + name, kind: 'intermediate', sensitive: true, version: 'draft1' }] : []),
      ] });
    });
    vi.stubGlobal('fetch', fetch);
    renderSection(client);
    fireEvent.click(taskCard(new RegExp(title)));
    fireEvent.mouseDown(await screen.findByRole('tab', { name: tab }), { button: 0 });
    expect(await screen.findByText(waiting, {}, { timeout: 5000 })).toBeInTheDocument();
    if (name.endsWith('.mp4')) expect(await screen.findByText(/S01.*雨夜/)).toBeInTheDocument();
    const room = screen.getByText('任务群聊');
    published = true;
    await client.invalidateQueries({ queryKey: ['task-node-files'] });
    expect(await screen.findByRole('button', { name: '确认查看' })).toBeInTheDocument();
    expect(screen.getByText('任务群聊')).toBe(room);
    expect(fetch.mock.calls.some(([url]) => url.includes('draft1'))).toBe(false);
  });
  it('opens PPT review for a slide output without treating a reference movie as a video deliverable', async () => {
    task();
    Object.assign(viewPreference.tasks[0], { kind: 'main', teamId: 'studio' });
    const fetch = vi.fn(async (input: string) => input.includes('/meta/')
      ? Response.json({ tasks: [{ task_id: 'deck', title: '制作 PPT', status: 'completed' }] })
      : Response.json({ files: input.includes('/deck/') ? [
        { name: '素材.mp4', kind: 'input', version: 'v1' },
        { name: '报告.PPTX', kind: 'output', artifactId: 'deck-file', version: 'v2', sensitive: true },
      ] : [] }));
    vi.stubGlobal('fetch', fetch);
    renderSection();
    fireEvent.click(taskCard(/执行分析/));
    fireEvent.mouseDown(await screen.findByRole('tab', { name: 'PPT 审稿' }), { button: 0 });
    expect(await screen.findByRole('button', { name: '确认查看' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: '视频审片', hidden: true })).toBeNull();
    expect(fetch.mock.calls.some(([url]) => url.includes('artifactId='))).toBe(false);
  });
  it('offers review for child video outputs, preserving version, team and sensitive-file confirmation', async () => {
    task();
    Object.assign(viewPreference.tasks[0], { kind: 'main', teamId: 'studio' });
    const fetch = vi.fn(async (input: string) => {
      if (input.includes('/meta/')) return Response.json({
        tasks: [{ task_id: 'cut', title: '视频剪辑', status: 'completed' }],
      });
      if (input.includes('artifactId=')) return new Response('video');
      return Response.json({ files: input.includes('/cut/') ? [
        { name: 'input.mp4', kind: 'input', version: 'in' },
        { name: '成片.MP4', kind: 'output', artifactId: 'movie', version: 'v2', sensitive: true },
      ] : [] });
    });
    vi.stubGlobal('fetch', fetch);
    renderSection();
    fireEvent.click(taskCard(/执行分析/));
    fireEvent.mouseDown(await screen.findByRole('tab', { name: '视频审片' }), { button: 0 });
    const confirm = await screen.findByRole('button', { name: '确认查看' }, { timeout: 5000 });
    expect(screen.queryByText(/input.mp4/)).toBeNull();
    expect(fetch.mock.calls.some(([url]) => url.includes('artifactId='))).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(`${basePath}/api/agentteams/tasks/cut/files/?team=studio&artifactId=movie&version=v2`, expect.anything()));
    fireEvent.click(screen.getByRole('button', { name: '任务详情' }));
    expect(screen.queryByLabelText('视频产物及版本')).toBeNull();
  });

  it('shows the latest recorded task and node events first', async () => {
    task();
    Object.assign(viewPreference.tasks[0], { kind: 'main', teamId: 'team' });
    const fetch = vi.fn(async (input: string) => {
      if (input.includes('/task-room/meta')) return Response.json({
        created_at: '2026-12-05T01:00:00Z',
        tasks: [
          { task_id: 'ready', title: '数据库迁移', status: 'completed' },
          { task_id: 'pending', title: '待派发节点', status: 'planned' },
        ],
        history: [{ action: 'assign_task', to: 'assigned', ts: '2026-12-05T01:01:00Z' }],
      });
      return Response.json({ history: [
        { action: 'submit_task', to: 'submitted', ts: '2026-12-05T01:03:00Z', seq: 2 },
        { action: 'review_task', to: 'completed', ts: '2026-12-05T01:03:00Z', seq: 3 },
        { action: 'ack_task', to: 'in_progress', ts: '2026-12-05T01:02:00Z', actor: 'database-agent' },
      ] });
    });
    vi.stubGlobal('fetch', fetch);
    renderSection();
    fireEvent.click(taskCard(/执行分析/));
    const detail = await screen.findByRole('region', { name: '执行分析' });
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(within(detail).queryByRole('tab', { name: '视频审片' })).toBeNull();
    fireEvent.mouseDown(within(detail).getByRole('tab', { name: '任务事件' }), { button: 0 });
    const timeline = await within(detail).findByRole('list', { name: '任务事件时间线' });
    await within(timeline).findByText('提交结果');
    const events = within(timeline).getAllByRole('listitem');
    expect(events).toHaveLength(5);
    expect(events[0]).toHaveTextContent('验收通过');
    expect(events[1]).toHaveTextContent('提交结果');
    expect(events[2]).toHaveTextContent('开始执行');
    expect(events[2]).toHaveTextContent('数据库迁移');
    expect(events[2].querySelector('time')).toHaveAttribute('datetime', '2026-12-05T01:02:00.000Z');
    expect(events[3]).toHaveTextContent('已派发');
    expect(events[4]).toHaveTextContent('任务创建');
    expect(fetch.mock.calls.some(([url]) => url.includes('/pending/meta'))).toBe(false);
  });
  it('does not substitute the source room when there is no execution room', async () => {
    task();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 200 })));
    renderSection();
    fireEvent.click(screen.getByRole('button', { name: '进入协作房间' }));
    expect(await screen.findByText('协作房间尚未创建')).toBeInTheDocument();
    expect(roomNavigation.open).not.toHaveBeenCalled();
  });
  it('opens a task preview explicitly and dismisses it with Escape', async () => {
    task();
    const fetch = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    renderSection();
    const card = taskCard(/执行分析/);
    fireEvent.pointerEnter(card, { pointerType: 'mouse' });
    expect(screen.queryByRole('dialog', { name: '任务预览：执行分析' })).toBeNull();
    fireEvent.click(within(card).getByRole('button', { name: '预览任务 执行分析' }));
    const preview = await screen.findByRole('dialog', { name: '任务预览：执行分析' });
    fireEvent.pointerLeave(preview);
    expect(within(preview).getByRole('button', { name: '查看完整详情' })).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.keyDown(preview, { key: 'Escape' });
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('opens a workflow execution room directly and isolates keyboard activation from the card', async () => {
    task();
    viewPreference.tasks[0].executionRoomId = '!execution:test';
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    renderSection();
    const entry = screen.getByRole('button', { name: '进入协作房间' });
    fireEvent.keyDown(entry, { key: 'Enter' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(entry);
    expect(roomNavigation.open).toHaveBeenCalledWith('!execution:test', 'task-room');
    expect(fetch).not.toHaveBeenCalled();
  });
  it('also exposes the entry in task details and reuses the loaded task metadata', async () => {
    task();
    const fetch = vi.fn(async (url: string) => Response.json(url.includes('/files') ? { files: [] } : { room_id: '!execution:test', summary: '协作详情已加载' }));
    vi.stubGlobal('fetch', fetch);
    renderSection();
    fireEvent.click(taskCard(/执行分析/));
    const detail = await screen.findByRole('region', { name: '执行分析' });
    await within(within(detail).getByRole('tabpanel', { name: '任务概要' })).findByText('协作详情已加载');
    fireEvent.click(within(detail).getByRole('button', { name: '进入协作房间' }));
    await vi.waitFor(() => expect(roomNavigation.open).toHaveBeenCalledWith('!execution:test', 'task-room'));
    expect(fetch.mock.calls.filter(([url]) => String(url).includes('/meta'))).toHaveLength(1);
  });
  it('does not navigate to an execution room the user has not joined', async () => {
    task();
    roomNavigation.joined = [];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ room_id: '!execution:test' }), { status: 200 })));
    renderSection();
    fireEvent.click(screen.getByRole('button', { name: '进入协作房间' }));
    expect(await screen.findByText('尚未加入协作房间，请联系团队管理员')).toBeInTheDocument();
    expect(roomNavigation.open).not.toHaveBeenCalled();
  });
  it('shows the original requester as human owner independently of the assigned Agent', async () => {
    viewPreference.value = 'kanban';
    viewPreference.tasks = [{ runId: 'owner-main', kind: 'main', title: '协调任务', status: 'in_progress',
      teamId: 'team', roomId: '!source:test', executionRoomId: '!execution:test', assignedTo: 'leader',
      dependsOn: [], createdAt: 0, outcome: null, source: 'api' }];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.includes('/meta')
      ? { task_origin: { requester: '@bob:test' }, requester: '@fallback:test', assigned_to: '@leader:test' }
      : { files: [] })));
    renderSection();
    fireEvent.click(taskCard(/协调任务/, within(screen.getByRole('region', { name: '任务流程' }))));
    const detail = await screen.findByRole('region', { name: '协调任务' });
    await within(detail).findByText('@bob:test');
    expect(within(detail).getByText('人类负责人').nextElementSibling).toHaveTextContent('@bob:test');
    expect(within(detail).getByText('负责 Agent').nextElementSibling).toHaveTextContent('@leader');
  });
});

it('shows pending human review on the main task and details without moving lifecycle columns', async () => {
  viewPreference.value = 'kanban';
  viewPreference.tasks = [{ runId: 'review-main', kind: 'main', title: '审核歌词', status: 'in_progress',
    teamId: 'team', roomId: '!source:test', executionRoomId: '!execution:test', assignedTo: 'leader',
    dependsOn: [], createdAt: 0, outcome: null, source: 'api' }];
  useHitlInboxStore.setState({ confirmations: { card: {
    id: 'card', eventId: 'card', roomId: '!execution:test', sender: '@leader:test', runtimeApproval: true,
    toolName: '确认任务交付', requestId: 'task-review-v1:123', reviewTaskId: 'exec-1',
    timestamp: 1, approveReply: 'approved', rejectReply: 'rejected',
  } } });
  try {
    renderSection();
    const card = taskCard(/审核歌词/, within(screen.getByRole('region', { name: '任务流程' })));
    expect(within(card).getByText('待你审核')).toBeVisible();
    fireEvent.click(card);
    const detail = await screen.findByRole('region', { name: '审核歌词' });
    expect(within(detail).getByText('待你审核')).toBeVisible();
  } finally {
    cleanup();
    useHitlInboxStore.setState({ confirmations: {} });
  }
});
