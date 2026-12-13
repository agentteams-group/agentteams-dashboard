import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import axe from 'axe-core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { matrixApi } from '@/lib/matrix-api';
import { useMatrixStore } from '@/lib/matrix-store';
import { WorkspaceHome } from './workspace-home';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useSectionStore } from '@/lib/section-store';
import { useNotificationStore, type Notification } from '@/lib/notification-store';
import type { BoardTask } from '@/hooks/use-task-board';
import type { ManagerResponse, TeamResponse } from '@/lib/agentteams-api';

const env = vi.hoisted(() => ({
  userLevel: 3,
  models: { isSuccess: true, isPlaceholderData: false, data: [{}, {}, {}] },
  skills: { isSuccess: true, isPlaceholderData: false, data: { total: 5 } },
  tools: { isSuccess: true, isPlaceholderData: false, data: [{}, {}] },
}));

vi.mock('@/lib/agentteams-store', () => ({
  useAgentTeamsStore: Object.assign((selector: (_state: { userLevel: number }) => unknown) => selector(env), { getState: () => env }),
}));
vi.mock('@/hooks/use-agentteams-models', () => ({ useModels: () => env.models }));
vi.mock('@/hooks/use-skill-center', () => ({ useSkills: () => env.skills }));
vi.mock('@/hooks/use-agentteams-mcps', () => ({ useMcpServers: () => env.tools }));

const MANAGER = { name: 'default', roomID: '!assistant:test', matrixUserID: '@manager:test' } as ManagerResponse;
const TEAM = { name: 'alpha', teamName: 'Alpha 团队' } as TeamResponse;

function task(overrides: Partial<BoardTask> & { runId: string }): BoardTask {
  return {
    title: '协作任务',
    status: 'in_progress',
    assignedTo: '@worker-1:test',
    teamId: 'alpha',
    roomId: '!room:test',
    dependsOn: [],
    createdAt: 1_700_000_000_000,
    outcome: null,
    source: 'test',
    ...overrides,
  };
}

function confirmation(id: string, toolName = 'shell_exec') {
  return {
    id, roomId: '!room:test', eventId: `$e1-${id}`, sender: '@worker-1:test',
    toolName, approveReply: 'approve', rejectReply: 'reject', timestamp: Date.now(),
  };
}

function renderHome(props: Partial<Parameters<typeof WorkspaceHome>[0]> = {}) {
  const query = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={query}><WorkspaceHome
      teams={[TEAM]}
      managers={[MANAGER]}
      workerCount={4}
      tasks={[]}
      loading={false}
      degraded={false}
      {...props}
    /></QueryClientProvider>,
  );
}

function metricValue(label: string): string {
  const button = screen.getByText(label).closest('button');
  return button?.querySelector('strong')?.textContent ?? '';
}

function sectionByTitle(title: string): HTMLElement {
  const heading = screen.getByRole('heading', { name: title });
  const section = heading.closest('section');
  if (!section) throw new Error(`missing section for ${title}`);
  return section as HTMLElement;
}

beforeEach(() => {
  env.userLevel = 3;
  useMatrixStore.setState({ homeserver: 'https://matrix.test', isLoggedIn: true, userId: '@human:test', accessToken: 'test-token', syncGeneration: 0 });
  vi.spyOn(matrixApi, 'getJoinedRooms').mockResolvedValue({ joined_rooms: ['!assistant:test'] });
  vi.spyOn(matrixApi, 'getRoomState').mockResolvedValue([]);
  vi.spyOn(matrixApi, 'sendMessage').mockResolvedValue({ event_id: '$sent' });
  env.models.isSuccess = true;
  useHitlInboxStore.setState({ confirmations: {}, resolutions: {}, pendingChatRoomId: null, pendingProjectKey: null });
  useSectionStore.setState({ activeSection: 'overview', taskCollaboration: null, mentionRoomId: null, reminderTarget: null, notificationsOpen: false });
  useNotificationStore.setState({ notifications: [], seenAssistantReminders: {} });
  localStorage.clear();
  window.location.hash = '';
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('WorkspaceHome — unread assistant reminders', () => {
  const reminder = (id: string, overrides: Partial<Notification> = {}): Notification => ({
    id, sourceEventId: '$' + id, roomId: '!assistant:test', recipientId: '@human:test',
    type: 'info', kind: 'assistant', title: '助手提醒 ' + id, message: '动态摘要',
    timestamp: 100, read: false, ...overrides,
  });

  it('shows only the signed-in recipient’s unread reminders and opens the original message', () => {
    useNotificationStore.setState({ notifications: [
      reminder('other', { recipientId: '@other:test' }),
      reminder('read', { read: true }),
      reminder('system', { kind: undefined }),
      ...['1', '2', '3', '4'].map(id => reminder(id)),
    ] });
    renderHome({ degraded: true });
    const section = screen.getByRole('region', { name: '助手提醒' });
    expect(within(section).getByText('4 条未读')).toBeVisible();
    expect(within(section).queryByText(/助手提醒 (other|read|system|4)/)).toBeNull();
    fireEvent.click(within(section).getByRole('button', { name: '查看助手提醒 1' }));
    expect(useSectionStore.getState().reminderTarget).toEqual({ roomId: '!assistant:test', eventId: '$1' });
    expect(useNotificationStore.getState().notifications.find(item => item.id === '1')?.read).toBe(true);
    expect(within(section).getByText('助手提醒 4')).toBeVisible();
  });

  it('pages compact reminder previews and opens the original event on the last page', () => {
    useNotificationStore.setState({ notifications: [
      reminder('1', { message: '## 本周动态' }), reminder('2'), reminder('3'),
      reminder('4', { message: '**最新进度**：查看 `PR #186`' }),
    ] });
    renderHome();
    const cards = within(sectionByTitle('助手提醒'));
    expect(cards.getByText('本周动态')).toBeVisible();
    expect(cards.getByRole('button', { name: '上一页提醒' })).toBeDisabled();
    fireEvent.click(cards.getByRole('button', { name: '下一页提醒' }));
    expect(cards.queryByText('本周动态')).toBeNull();
    expect(cards.getByText('最新进度：查看 PR #186')).toBeVisible();
    expect(cards.getByRole('button', { name: '下一页提醒' })).toBeDisabled();
    fireEvent.click(cards.getByRole('button', { name: '查看助手提醒 4' }));
    expect(useSectionStore.getState().reminderTarget?.eventId).toBe('$4');
    expect(cards.getByText('本周动态')).toBeVisible();
    expect(cards.queryByRole('button', { name: '下一页提醒' })).toBeNull();
  });

  it('hides the section when the current recipient has no unread reminders', () => {
    useNotificationStore.setState({ notifications: [reminder('read', { read: true })] });
    renderHome();
    expect(screen.queryByRole('region', { name: '助手提醒' })).toBeNull();
  });
});

describe('WorkspaceHome — classic layout', () => {
  it('stacks recommendations above the board beside the assets column', () => {
    renderHome({ tasks: [task({ runId: 'r1' })] });

    const hero = screen.getByLabelText('你的协作工作区');
    const metrics = screen.getByLabelText('工作区摘要');
    const recommend = screen.getByRole('region', { name: '今日推荐' });
    const board = sectionByTitle('正在推进');
    const assets = sectionByTitle('工作区资产');
    expect(hero.compareDocumentPosition(metrics) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(metrics.compareDocumentPosition(recommend) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(recommend.parentElement).toBe(board.parentElement);
    expect(recommend.compareDocumentPosition(board) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(assets.parentElement).toBe(board.parentElement?.parentElement);
    expect(board.compareDocumentPosition(assets) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(hero).getByRole('heading', { level: 1 }).textContent).toBe('一站式AI工作台构建-协作-治理');
  });

  it('prints the localized date line once mounted', async () => {
    renderHome();
    await waitFor(() => expect(screen.getByText(/\d{4}-\d{2}-\d{2} \d{2}:\d{2} · 星期\S+/)).toBeInTheDocument());
  });

  it('counts teams, agents, tasks and assets in the metrics bar', () => {
    renderHome({ tasks: [task({ runId: 'r1' })] });

    expect(metricValue('协作团队')).toBe('01');
    expect(metricValue('Agent')).toBe('05');
    expect(metricValue('任务')).toBe('01');
    expect(metricValue('模型、技能和工具')).toBe('10');
  });

  it('hides task and asset counts while data is unresolved', () => {
    env.models.isSuccess = false;
    try {
      renderHome({ loading: true, tasks: [task({ runId: 'r1' })] });
      expect(metricValue('任务')).toBe('—');
      expect(metricValue('模型、技能和工具')).toBe('—');
      expect(metricValue('协作团队')).toBe('01');
    } finally {
      env.models.isSuccess = true;
    }
  });

  it('shows the featured task with subtask progress and deep-links to the board', () => {
    renderHome({
      tasks: [
        task({ runId: 'r1', title: 'Agent 协作流程 v2.0 校验', projectId: 'p-1' }),
        task({ runId: 'r1-a', parentTaskId: 'r1', projectId: 'p-1', status: 'completed' }),
        task({ runId: 'r1-b', parentTaskId: 'r1', projectId: 'p-1', status: 'in_progress' }),
      ],
    });

    const featured = within(screen.getByLabelText('你的协作工作区')).getByText('Agent 协作流程 v2.0 校验').closest('div') as HTMLElement;
    expect(featured.textContent).toContain('子任务 1 / 2');
    fireEvent.click(within(featured).getByRole('button', { name: /查看任务/ }));
    expect(window.location.hash).toBe('#workbench/tasks?project=p-1');
  });

  it('lists active tasks with status colors and opens one from the board link', () => {
    renderHome({
      tasks: [
        task({ runId: 'r1', title: '任务甲', status: 'in_progress', projectId: 'p-1' }),
        task({ runId: 'r2', title: '任务乙', status: 'submitted' }),
        task({ runId: 'r3', title: '任务丙', status: 'failed' }),
      ],
    });

    const board = sectionByTitle('正在推进');
    expect(within(board).getByText('任务甲')).toBeInTheDocument();
    expect(within(board).getByText('任务乙')).toBeInTheDocument();
    expect(within(board).queryByText('任务丙')).toBeNull();
    const row = within(board).getByText('任务甲').closest('div')?.parentElement as HTMLElement;
    expect(row.querySelector('span[style]')).toHaveStyle({ backgroundColor: '#CB9300' });
    fireEvent.click(within(row).getByRole('button', { name: /查看/ }));
    expect(window.location.hash).toBe('#workbench/tasks?project=p-1');
  });

  it('keeps the loading, degraded and empty states for the active task list', () => {
    const { unmount } = renderHome({ loading: true });
    expect(screen.getByText('正在加载任务…')).toBeInTheDocument();
    unmount();

    renderHome({ degraded: true });
    expect(within(sectionByTitle('正在推进')).getByText('任务暂时无法加载，请稍后重试。')).toBeInTheDocument();

    renderHome({ tasks: [] });
    expect(screen.getByText('暂无正在推进的任务')).toBeInTheDocument();
  });

  it('renders the asset rows and opens their sections', () => {
    renderHome();

    const assets = sectionByTitle('工作区资产');
    expect(within(assets).getByText('模型管理')).toBeInTheDocument();
    expect(within(assets).getByText('3 项资产')).toBeInTheDocument();
    expect(within(assets).getByText('5 项资产')).toBeInTheDocument();
    expect(within(assets).getByText('2 项资产')).toBeInTheDocument();
    fireEvent.click(within(assets).getAllByRole('button', { name: '打开' })[0]);
    expect(useSectionStore.getState().activeSection).toBe('models');
  });
});

describe('WorkspaceHome — command composer', () => {
  it('sends once to the permitted default Manager as the current user and opens the room after receipt', async () => {
    let finish!: (_receipt: { event_id: string }) => void;
    vi.mocked(matrixApi.sendMessage).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    renderHome({ managers: [{ ...MANAGER, name: 'other', roomID: '!other:test' }, MANAGER] });
    localStorage.setItem('agentteams-chat-draft:!assistant:test', '原来的聊天草稿');
    const input = await screen.findByLabelText('向 AgentTeams助手输入指令');
    expect(screen.queryByRole('button', { name: '自动分配 Agent' })).toBeNull();
    expect(screen.queryByRole('button', { name: '+ 添加上下文' })).toBeNull();
    expect(screen.getByRole('button', { name: '发送指令' })).toBeDisabled();
    fireEvent.change(input, { target: { value: '  汇总今天的阻塞项  ' } });
    fireEvent.submit(input.closest('form')!);
    fireEvent.submit(input.closest('form')!);
    expect(matrixApi.sendMessage).toHaveBeenCalledExactlyOnceWith('https://matrix.test', 'test-token', '!assistant:test', '汇总今天的阻塞项',
      expect.objectContaining({ mentions: { user_ids: ['@manager:test'] } }));
    expect(useSectionStore.getState().activeSection).toBe('overview');
    finish({ event_id: '$sent' });
    await waitFor(() => expect(useSectionStore.getState().activeSection).toBe('chat'));
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBe('!assistant:test');
    expect(localStorage.getItem('agentteams-chat-draft:!assistant:test')).toBe('原来的聊天草稿');
  });

  it('keeps the text and does not navigate after a failed send', async () => {
    vi.mocked(matrixApi.sendMessage).mockRejectedValueOnce(new Error('matrix unavailable'));
    renderHome();
    const input = await screen.findByLabelText('向 AgentTeams助手输入指令');
    fireEvent.change(input, { target: { value: '保留这句话' } });
    fireEvent.click(screen.getByRole('button', { name: '发送指令' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('内容已保留');
    expect(input).toHaveValue('保留这句话');
    expect(screen.getByRole('button', { name: '发送指令' })).toBeEnabled();
    expect(useSectionStore.getState().activeSection).toBe('overview');
  });

  it('does not show the entry before Matrix permission is verified', async () => {
    vi.mocked(matrixApi.getRoomState).mockImplementationOnce(() => new Promise(() => {}));
    renderHome();
    await waitFor(() => expect(matrixApi.getRoomState).toHaveBeenCalled());
    expect(screen.queryByLabelText('向 AgentTeams助手输入指令')).toBeNull();
    expect(screen.queryByRole('button', { name: '今天先做什么' })).toBeNull();
  });

  it('hides the entry if the joined user cannot send m.room.message', async () => {
    vi.mocked(matrixApi.getRoomState).mockResolvedValue([{
      type: 'm.room.power_levels', state_key: '', content: { events_default: 0, events: { 'm.room.message': 50 }, users: { '@human:test': 10 } },
    }]);
    renderHome();
    await waitFor(() => expect(matrixApi.getRoomState).toHaveBeenCalled());
    expect(screen.queryByLabelText('向 AgentTeams助手输入指令')).toBeNull();
  });

  it('does not fall back to a different Manager if the default room is not joined', async () => {
    vi.mocked(matrixApi.getJoinedRooms).mockResolvedValue({ joined_rooms: ['!other:test'] });
    renderHome({ managers: [{ ...MANAGER, name: 'other', roomID: '!other:test' }, MANAGER] });
    await waitFor(() => expect(matrixApi.getJoinedRooms).toHaveBeenCalled());
    expect(matrixApi.getRoomState).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('向 AgentTeams助手输入指令')).toBeNull();
  });

  it('hides the entry without an assistant or for users below assistant access level', async () => {
    const first = renderHome({ managers: [] });
    await waitFor(() => expect(matrixApi.getJoinedRooms).toHaveBeenCalled());
    expect(screen.queryByLabelText('向 AgentTeams助手输入指令')).toBeNull();
    first.unmount();
    env.userLevel = 2;
    renderHome();
    expect(screen.queryByLabelText('向 AgentTeams助手输入指令')).toBeNull();
    expect(matrixApi.getRoomState).not.toHaveBeenCalled();
  });
});

describe('WorkspaceHome — today recommendations', () => {
  it('prioritizes pending confirmations and opens their room', () => {
    useHitlInboxStore.getState().upsertConfirmation(confirmation('c1', 'mcp_mail'));
    renderHome();

    const recommend = screen.getByRole('region', { name: '今日推荐' });
    expect(within(recommend).getByText('确认 mcp_mail')).toBeInTheDocument();
    fireEvent.click(within(recommend).getByRole('button', { name: '去处理' }));
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBe('!room:test');
    expect(useSectionStore.getState().activeSection).toBe('chat');
  });

  it('fills the remaining slots with active tasks and caps at three rows', () => {
    useHitlInboxStore.getState().upsertConfirmation(confirmation('c1'));
    renderHome({
      tasks: [
        task({ runId: 'r1', title: '任务甲' }),
        task({ runId: 'r2', title: '任务乙', status: 'submitted' }),
        task({ runId: 'r3', title: '任务丙', status: 'revision' }),
      ],
    });

    const recommend = screen.getByRole('region', { name: '今日推荐' });
    expect(within(recommend).getByText('确认 shell_exec')).toBeInTheDocument();
    expect(within(recommend).getByText('推进 任务甲')).toBeInTheDocument();
    expect(within(recommend).getByText('验收 任务乙')).toBeInTheDocument();
    expect(within(recommend).getAllByRole('button', { name: '去处理' })).toHaveLength(3);
  });

  it('opens the recommended task on the board', () => {
    renderHome({ tasks: [task({ runId: 'r1', title: '任务甲', projectId: 'p-1' })] });

    const recommend = screen.getByRole('region', { name: '今日推荐' });
    fireEvent.click(within(recommend).getByRole('button', { name: '去处理' }));
    expect(window.location.hash).toBe('#workbench/tasks?project=p-1');
  });

  it('prefills a quick command in the authorized assistant chat', async () => {
    renderHome();

    fireEvent.click(await screen.findByRole('button', { name: '今天先做什么' }));

    expect(localStorage.getItem('agentteams-chat-draft:!assistant:test')).toBe('今天先做什么');
    expect(useSectionStore.getState().activeSection).toBe('chat');
  });

  it('keeps the loading, degraded and empty recommendation states', () => {
    const first = renderHome({ loading: true });
    expect(within(screen.getByRole('region', { name: '今日推荐' })).getByText('正在加载推荐…')).toBeInTheDocument();
    first.unmount();

    const second = renderHome({ degraded: true });
    expect(within(screen.getByRole('region', { name: '今日推荐' })).getByText('任务暂时无法加载，请稍后重试。')).toBeInTheDocument();
    second.unmount();

    renderHome({ tasks: [] });
    expect(within(screen.getByRole('region', { name: '今日推荐' })).getByText('今日暂无推荐')).toBeInTheDocument();
  });
});

describe('WorkspaceHome — hero typography', () => {
  it('keeps the hero headline and slogan on the global font stack with no bundled display font', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/components/dashboard/sections/workspace-home.module.css'), 'utf8');
    expect(css).not.toMatch(/font-family|AlimamaDFK|Kaiti/);
  });
});

describe('WorkspaceHome — accessibility (axe-core)', () => {
  // jsdom has no real layout, so the color-contrast rule stays disabled here
  // (same scope as worker-card.a11y.test.tsx); AA contrast is covered by the
  // token-level assertions in a11y-axe.test.tsx.
  it('has no critical axe violations with the composer and recommendations present', async () => {
    useHitlInboxStore.getState().upsertConfirmation(confirmation('c1'));
    const { container } = renderHome({ tasks: [task({ runId: 'r1', title: 'Agent 协作流程校验' })] });

    const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations.filter(v => v.impact === 'critical')).toEqual([]);
  });
});
