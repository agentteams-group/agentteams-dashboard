import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ManagerResponse, TeamResponse, WorkerResponse } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';

const teamsFixture = [
  {
    name: 'alpha',
    teamName: 'Alpha',
    phase: 'Active',
    description: '社区研发团队，负责多个运行时的维护和验证。',
    admin: { name: 'boss' },
    humanMembers: [],
    leaderName: 'lead',
    leaderHeartbeat: null,
    workerIdleTimeout: '720m',
    teamRoomID: '!team:server',
    leaderDMRoomID: '!dm:server',
    leaderReady: true,
    readyWorkers: 2,
    totalWorkers: 2,
    message: '',
    workerNames: ['lead', 'w1'],
    workerExposedPorts: {},
  },
  {
    name: 'beta',
    teamName: 'Beta',
    phase: 'Active',
    description: '',
    admin: null,
    humanMembers: [],
    leaderName: 'lead2',
    leaderHeartbeat: null,
    workerIdleTimeout: '720m',
    teamRoomID: '!team2:server',
    leaderDMRoomID: '!dm2:server',
    leaderReady: true,
    readyWorkers: 1,
    totalWorkers: 1,
    message: '',
    workerNames: ['lead2'],
    workerExposedPorts: {},
  },
] as unknown as TeamResponse[];

function worker(name: string, team: string): WorkerResponse {
  return {
    name,
    phase: 'Running',
    state: 'Running',
    containerManaged: true,
    model: `${name}-model`,
    runtime: 'qwenpaw',
    image: 'img:latest',
    containerState: 'running',
    matrixUserID: `@${name}:server`,
    roomID: `!${name}:server`,
    message: '',
    team,
    role: 'worker',
  } as unknown as WorkerResponse;
}

const workersFixture = [
  worker('lead', 'alpha'),
  worker('w1', 'alpha'),
  worker('lead2', 'beta'),
  worker('solo', ''),
];

const managersFixture = [
  {
    name: 'boss',
    phase: 'Active',
    state: 'Running',
    runtime: 'qwenpaw',
    model: 'boss-model',
    image: 'img:latest',
    matrixUserID: '@boss:server',
    roomID: '!boss:server',
    message: '',
  },
] as unknown as ManagerResponse[];

// 可变 mock 状态：权限 / 搜索 / 模型目录场景在同一套件里切换。
const mockState = vi.hoisted(() => ({
  searchQuery: '',
  userLevel: 3,
  modelOptions: [] as ModelSelectionOption[],
}));
const refetchTeams = vi.hoisted(() => vi.fn());
const deleteTeamMutation = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/use-agentteams-teams', () => ({
  useTeams: () => ({
    data: teamsFixture,
    isLoading: false,
    isError: false,
    refetch: refetchTeams,
    isRefetching: false,
  }),
}));
vi.mock('@/hooks/use-agentteams-workers', () => ({
  useWorkers: () => ({ data: workersFixture }),
}));
vi.mock('@/hooks/use-agentteams-managers', () => ({
  useManagers: () => ({ data: managersFixture }),
}));
vi.mock('@/hooks/use-model-selection', () => ({
  useModelSelection: () => ({
    options: mockState.modelOptions,
    providers: [],
    aiRoutes: [],
    isLoading: false,
    sessionIssue: null,
  }),
}));
vi.mock('@/hooks/use-agentteams-mutations', () => {
  const hook = () => ({
    mutate: vi.fn(),
    mutateAsync: vi.fn(async () => null),
    isPending: false,
  });
  return {
    useCreateTeam: hook,
    useCreateWorker: hook,
    useUpdateTeam: hook,
    useDeleteTeam: () => ({ ...hook(), mutate: deleteTeamMutation }),
    useUpdateWorker: hook,
    useDeleteWorker: hook,
    useWakeWorker: hook,
    useSleepWorker: hook,
    useEnsureReadyWorker: hook,
    useUpdateManager: hook,
  };
});
vi.mock('@/lib/search-context', () => ({
  useSearch: () => ({ searchQuery: mockState.searchQuery, setSearchQuery: vi.fn() }),
}));
vi.mock('@/lib/agentteams-store', () => ({
  useAgentTeamsStore: () => ({ isConnected: true, userLevel: mockState.userLevel }),
}));
vi.mock('../teams/team-create-dialog', () => ({
  TeamCreateDialog: ({ open }: { open: boolean }) => (open ? <div>team-create-dialog</div> : null),
}));
vi.mock('../workers/worker-create-dialog', () => ({
  WorkerCreateDialog: ({ open }: { open: boolean }) =>
    open ? <div>worker-create-dialog</div> : null,
}));
vi.mock('../teams/millforge/millforge-dialog', () => ({
  MillforgeDialog: ({
    open,
    team,
    workers,
    onOpenChange,
    onInjected,
  }: {
    open: boolean;
    team: { name: string };
    workers: unknown[];
    onOpenChange: (_open: boolean) => void;
    onInjected?: () => void;
  }) =>
    open ? (
      <div>
        <div data-testid="mock-millforge-dialog">
          millforge-dialog:{team.name}:workers-{workers.length}
        </div>
        <button type="button" onClick={onInjected}>
          mock-injected
        </button>
        <button type="button" onClick={() => onOpenChange(false)}>
          mock-millforge-close
        </button>
      </div>
    ) : null,
}));

import { TeamAgentsSection } from './team-agents-section';
import type { TeamAgentsTab } from '@/lib/nav-hash';
import { TooltipProvider } from '@/components/ui/tooltip';

vi.mock('@/hooks/use-agentteams-humans', () => ({
  useHumans: () => ({ data: [
    { name: 'boss', displayName: '团队管理员', permissionLevel: 1, accessibleTeams: ['alpha'] },
    { name: 'reviewer', displayName: '评审成员', permissionLevel: 2, accessibleTeams: ['alpha'] },
  ] }),
}));
vi.mock('../teams/team-settings-panel', () => ({
  TeamSettingsPanel: ({ team }: { team: TeamResponse }) => <div>team-profile:{team.name}</div>,
}));
vi.mock('../workers/worker-detail-panel', () => ({
  WorkerDetailPanel: ({ worker }: { worker: WorkerResponse }) => <div>agent-profile:{worker.name}</div>,
}));
vi.mock('../managers/manager-detail-panel', () => ({
  ManagerDetailPanel: ({ manager }: { manager: ManagerResponse }) => <div>manager-profile:{manager.name}</div>,
}));

function renderSection(hash = '#console/resources/team-agents?tab=teams', view?: TeamAgentsTab) {
  window.history.replaceState({}, '', hash);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><TooltipProvider><TeamAgentsSection view={view} /></TooltipProvider></QueryClientProvider>);
}
function selectTab(name: RegExp) {
  fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0, ctrlKey: false });
}
beforeEach(() => { mockState.searchQuery = ''; mockState.userLevel = 3; deleteTeamMutation.mockReset(); localStorage.clear(); vi.stubGlobal('innerWidth', 1440); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it.each(['cards', 'topology'])('omits the development squad action from the %s teams view', (view) => {
  renderSection('#console/resources/teams', 'teams');
  if (view === 'topology') fireEvent.click(screen.getByRole('button', { name: '拓扑' }));
  expect(screen.queryByRole('button', { name: '部署开发小队' })).not.toBeInTheDocument();
});

it('deletes the selected team from its card only after confirming its identifier', async () => {
  deleteTeamMutation.mockImplementation((_name, options) => options.onSuccess());
  renderSection('#console/resources/teams', 'teams');
  fireEvent.click(screen.getByRole('button', { name: '删除团队 Beta' }));
  const dialog = screen.getByRole('dialog', { name: '删除团队 beta' });
  const input = within(dialog).getByLabelText('输入团队名以确认');
  const confirm = within(dialog).getByRole('button', { name: '确认删除' });
  expect(confirm).toBeDisabled();
  fireEvent.change(input, { target: { value: 'alpha' } });
  expect(confirm).toBeDisabled();
  expect(deleteTeamMutation).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: 'beta' } });
  fireEvent.click(confirm);
  expect(deleteTeamMutation).toHaveBeenCalledExactlyOnceWith('beta', expect.objectContaining({ onSuccess: expect.any(Function) }));
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
});

it('does not expose team deletion to a non-admin user', () => {
  mockState.userLevel = 2;
  renderSection('#console/resources/teams', 'teams');
  expect(screen.getAllByRole('button', { name: '详情' })).toHaveLength(2);
  expect(screen.queryByRole('button', { name: /删除团队/ })).toBeNull();
});

it('cancels a team card deletion and clears the confirmation input', () => {
  renderSection('#console/resources/teams', 'teams');
  const button = screen.getByRole('button', { name: '删除团队 Alpha' });
  fireEvent.click(button);
  const dialog = screen.getByRole('dialog', { name: '删除团队 alpha' });
  fireEvent.change(within(dialog).getByLabelText('输入团队名以确认'), { target: { value: 'alpha' } });
  fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
  expect(dialog).not.toBeInTheDocument();
  expect(deleteTeamMutation).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(screen.getByLabelText('输入团队名以确认')).toHaveValue('');
});

describe('Teams page view switch', () => {
  it('keeps current cards and loads the original three-pane workbench', async () => {
    renderSection('#console/resources/teams', 'teams');
    expect(screen.getByLabelText('团队卡片')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '拓扑' }));
    expect(await screen.findByTestId('team-agents-shell')).toBeInTheDocument();
    expect(screen.queryByLabelText('团队卡片')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: '团队列表' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '团队拓扑' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: '实体详情' })).toBeNull();
    expect(within(screen.getByRole('region', { name: '团队列表' })).getByRole('heading', { name: '团队' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: '团队列表' })).queryByText('Managers')).toBeNull();
    expect(window.location.hash).toContain('view=topology');
    fireEvent.change(screen.getByRole('textbox', { name: '搜索团队或 Agent' }), { target: { value: 'w1' } });
    const list = screen.getByRole('region', { name: '团队列表' });
    expect(within(list).getByRole('button', { name: /alpha/ })).toBeInTheDocument();
    expect(within(list).queryByRole('button', { name: /beta/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '卡片' }));
    expect(screen.getByLabelText('团队卡片')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '搜索团队或 Agent' })).toHaveValue('w1');
    expect(screen.queryByTestId('team-agents-shell')).not.toBeInTheDocument();
    expect(window.location.hash).toBe('#console/resources/teams');
  });

  it('keeps topology selection in the workbench and opens the selected detail section', async () => {
    renderSection('#console/resources/teams?view=topology&team=beta', 'teams');
    expect(screen.queryByRole('region', { name: '实体详情' })).toBeNull();
    const graph = screen.getByRole('region', { name: '团队拓扑' });
    fireEvent.click(within(graph).getByRole('button', { name: /lead2.*负责人/ }));
    const inspector = await screen.findByRole('region', { name: '实体详情' });
    await waitFor(() => expect(within(inspector).getByRole('heading', { name: 'lead2' })).toBeInTheDocument());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(window.location.hash).toContain('view=topology');
    expect(window.location.hash).toContain('agent=lead2');
    fireEvent.click(within(inspector).getByRole('button', { name: '基础配置' }));
    expect(await screen.findByRole('dialog', { name: 'lead2 · 基础配置' })).toHaveTextContent('agent-profile:lead2');
    expect(window.location.hash).toContain('panel=basic');
  });

  it('restores topology preference only on the Teams page', async () => {
    localStorage.setItem('teamAgents.view', 'topology');
    const teams = renderSection('#console/resources/teams', 'teams');
    expect(await screen.findByTestId('team-agents-shell')).toBeInTheDocument();
    teams.unmount();
    renderSection('#console/resources/workers', 'agents');
    expect(screen.queryByTestId('team-agents-shell')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Agent 卡片')).toBeInTheDocument();
  });
});

describe('Team and Agent resource cards', () => {
  it('shows the independent Agent page without page tabs or Managers', () => {
    renderSection('#console/resources/workers', 'agents');
    expect(screen.getByRole('heading', { name: 'Agent' })).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByRole('group', { name: '团队视图' })).not.toBeInTheDocument();
    const header = screen.getByRole('heading', { name: 'Agent' }).closest('[data-slot="section-header"]') as HTMLElement;
    expect(within(header).getByRole('textbox', { name: '搜索团队或 Agent' })).toBeInTheDocument();
    expect(screen.queryByText('4 个 Agent')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'boss' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'lead' })).toBeInTheDocument();
    expect(screen.getByText('ID lead')).toBeInTheDocument();
  });
  it('shows an independent team page and preserves a selected team on refresh', () => {
    renderSection('#console/resources/teams?team=alpha&edit=true', 'teams');
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByRole('group', { name: '团队视图' })).not.toBeInTheDocument();
    expect(screen.getByText('team-profile:alpha')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '返回列表' }));
    expect(window.location.hash).toBe('#console/resources/teams');
  });
  it('searches a Worker by display name or resource name and opens it by resource name', () => {
    const named = { ...worker('agent-123', ''), identity: '- Name: 月见·研究助手' };
    workersFixture.push(named);
    try {
      renderSection('#console/resources/workers', 'agents');
      const search = screen.getByRole('textbox', { name: '搜索团队或 Agent' });
      const cards = within(screen.getByLabelText('Agent 卡片'));
      for (const value of ['月见', 'agent-123']) {
        fireEvent.change(search, { target: { value } });
        expect(cards.getAllByRole('heading', { level: 2 })).toHaveLength(1);
        expect(cards.getByRole('heading', { name: '月见·研究助手' })).toBeInTheDocument();
        expect(cards.getByText('ID agent-123')).toBeInTheDocument();
      }
      fireEvent.click(cards.getByRole('button', { name: '详情' }));
      expect(window.location.hash).toContain('agent=agent-123');
    } finally {
      workersFixture.pop();
    }
  });
  it('paginates cards and resets the page when searching or switching tabs', () => {
    const scrollIntoView = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = vi.fn();
    const extra = Array.from({ length: 26 }, (_, index) => worker(`paged-${index}`, 'alpha'));
    workersFixture.push(...extra);
    try {
      renderSection('#console/resources/team-agents?tab=agents');
      const cards = () => within(screen.getByLabelText('Agent 卡片')).getAllByRole('heading', { level: 2 });
      expect(cards()).toHaveLength(12);
      fireEvent.click(screen.getByRole('button', { name: '第 3 页' }));
      expect(cards()).toHaveLength(6);
      fireEvent.change(screen.getByRole('textbox', { name: '搜索团队或 Agent' }), { target: { value: 'solo' } });
      expect(cards()).toHaveLength(1);
      expect(screen.getByText('共 1 个Agent · 第 1 / 1 页')).toBeInTheDocument();
      fireEvent.change(screen.getByRole('textbox', { name: '搜索团队或 Agent' }), { target: { value: '' } });
      fireEvent.click(screen.getByRole('button', { name: '第 2 页' }));
      selectTab(/^团队/);
      selectTab(/^Agent/);
      expect(screen.getByRole('button', { name: '第 1 页' })).toHaveAttribute('aria-current', 'page');
    } finally { workersFixture.splice(-extra.length); HTMLElement.prototype.scrollIntoView = scrollIntoView; }
  });

  it('keeps large member lists collapsed and opens hidden Agent details from the overflow list', async () => {
    const extra = Array.from({ length: 30 }, (_, index) => worker(`extra-${index}`, 'alpha'));
    const originalNames = teamsFixture[0].workerNames;
    const originalMembers = teamsFixture[0].humanMembers;
    workersFixture.push(...extra);
    teamsFixture[0].workerNames = [...originalNames, ...extra.map((item) => item.name)];
    teamsFixture[0].humanMembers = Array.from({ length: 30 }, (_, index) => `member-${index}`);
    try {
      renderSection();
      expect(screen.queryByRole('button', { name: '查看 extra-29 的主页' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: '查看 member-29 的主页' })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: '展开Alpha的 Agent' }));
      const list = await screen.findByRole('dialog', { name: 'Alpha的 Agent 资料卡' });
      expect(within(list).getByRole('heading', { name: 'Agent · 32' })).toBeInTheDocument();
      expect(list).toBeInTheDocument();
      fireEvent.click(within(list).getByRole('button', { name: '查看 extra-29 的主页' }));
      expect(screen.getByText('agent-profile:extra-29')).toBeInTheDocument();
    } finally {
      workersFixture.splice(-extra.length);
      teamsFixture[0].workerNames = originalNames;
      teamsFixture[0].humanMembers = originalMembers;
    }
  });

  it('opens an interactive Agent card on click', async () => {
    renderSection();
    const member = screen.getByRole('button', { name: '查看 w1 的资料卡' });
    fireEvent.mouseEnter(member);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(member);
    const preview = await screen.findByRole('dialog', { name: 'w1 资料卡' });
    expect(within(preview).getByText('w1-model')).toBeInTheDocument();
    expect(within(preview).getByText('QwenPaw')).toBeInTheDocument();
    expect(within(preview).getByText('alpha')).toBeInTheDocument();
    expect(within(preview).getByRole('button', { name: '编辑' })).toBeInTheDocument();
    fireEvent.mouseLeave(member);
    fireEvent.mouseEnter(preview);
    expect(preview).toBeInTheDocument();
    fireEvent.click(within(preview).getByRole('button', { name: '详情' }));
    expect(screen.getByText('agent-profile:w1')).toBeInTheDocument();
  });

  it('shows a human profile card on click and closes it with Escape', async () => {
    renderSection();
    fireEvent.click(screen.getByRole('button', { name: '查看 reviewer 的资料卡' }));
    const preview = await screen.findByRole('dialog', { name: '评审成员 资料卡' });
    expect(within(preview).getByRole('heading', { name: '评审成员' })).toBeInTheDocument();
    expect(within(preview).getByText('团队成员')).toBeInTheDocument();
    fireEvent.keyDown(preview, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('aligns team facts and actions when only one card has a description', () => {
    renderSection();
    const grid = screen.getByLabelText('团队卡片');
    const cards = grid.querySelectorAll('[data-slot="card"]');
    expect(cards).toHaveLength(2);
    expect(within(grid).getByText(teamsFixture[0].description)).toHaveClass('line-clamp-2');
    for (const card of cards) {
      expect(card).toHaveClass('self-stretch');
      expect(card.querySelector('[data-slot="card-content"]')).toHaveClass('flex', 'flex-col', 'flex-1');
      expect(card.querySelector('dl')).toHaveClass('mt-auto');
    }
  });

  it('counts all humans and agents while retaining admin and leader identities', () => {
    renderSection();
    const cards = screen.getByLabelText('团队卡片');
    expect(within(cards).getAllByText('Team Admin')).toHaveLength(2);
    expect(within(cards).getByText('成员 · 2')).toBeInTheDocument();
    for (const admin of within(cards).getAllByRole('button', { name: '查看 boss 的主页' })) expect(admin).toHaveTextContent('团队管理员');
    expect(within(cards).getByRole('button', { name: '查看 reviewer 的主页' })).toHaveTextContent('评审成员');
    expect(within(cards).getByText('Agent · 2')).toBeInTheDocument();
    expect(screen.queryByLabelText('Agent 卡片')).not.toBeInTheDocument();
  });

  it('shows all agents in their own tab with models and edit controls', () => {
    renderSection();
    selectTab(/^Agent/);
    const cards = screen.getByLabelText('Agent 卡片');
    for (const name of ['lead', 'w1', 'lead2', 'solo']) expect(within(cards).getByRole('heading', { name })).toBeInTheDocument();
    expect(within(cards).queryByRole('heading', { name: 'boss' })).not.toBeInTheDocument();
    expect(within(cards).getByText('w1-model')).toBeInTheDocument();
    expect(within(cards).getAllByRole('button', { name: '编辑' })).toHaveLength(4);
    expect(window.location.hash).toContain('console/resources/workers');
  });

  it('opens the clicked member homepage and restores the Agent list', () => {
    renderSection();
    fireEvent.click(screen.getByRole('button', { name: '查看 w1 的主页' }));
    expect(screen.getByText('agent-profile:w1')).toBeInTheDocument();
    expect(window.location.hash).toContain('agent=w1');
    fireEvent.click(screen.getByRole('button', { name: '返回列表' }));
    expect(screen.getByLabelText('Agent 卡片')).toBeInTheDocument();
  });

  it('preserves a direct profile link on refresh and responds to browser navigation', async () => {
    renderSection('#console/resources/team-agents?tab=agents&agent=solo&edit=true');
    expect(window.location.hash).toContain('edit=true');
    expect(screen.queryByRole('heading', { name: '编辑 · solo' })).toBeNull();
    expect(screen.getByText('agent-profile:solo')).toBeInTheDocument();
    window.history.replaceState({}, '', '#console/resources/team-agents?tab=teams&team=beta');
    fireEvent(window, new Event('hashchange'));
    await waitFor(() => expect(screen.getByText('team-profile:beta')).toBeInTheDocument());
  });

  it('links human chips to the user profile and keeps list search usable', () => {
    renderSection();
    fireEvent.click(screen.getByRole('button', { name: '查看 reviewer 的主页' }));
    expect(window.location.hash).toContain('human=reviewer');
  });

  it('opens the team settings and retains the team configuration tool', () => {
    renderSection();
    fireEvent.click(screen.getAllByRole('button', { name: '编辑' })[0]);
    expect(screen.getByText('team-profile:alpha')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '千锻 · 团队配置' }));
    expect(screen.getByTestId('mock-millforge-dialog')).toHaveTextContent('millforge-dialog:alpha');
  });

  it('supports legacy Agent links and searches model names', () => {
    renderSection('#console/resources/workers');
    fireEvent.change(screen.getByLabelText('搜索团队或 Agent'), { target: { value: 'solo-model' } });
    expect(screen.getByRole('heading', { name: 'solo' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'w1' })).not.toBeInTheDocument();
  });
});
