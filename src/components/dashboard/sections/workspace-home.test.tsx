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

function sectionByTitle(title: string): HTMLElement {
  const heading = screen.getByRole('heading', { name: title });
  const section = heading.closest('section');
  if (!section) throw new Error(`missing section for ${title}`);
  return section as HTMLElement;
}

beforeEach(() => {
  env.userLevel = 3;
  useMatrixStore.setState({ homeserver: 'https://matrix.test', isLoggedIn: true, userId: '@human:test', accessToken: 'test-token', syncGeneration: 0,previousLogin:undefined });
  vi.spyOn(matrixApi, 'getJoinedRooms').mockResolvedValue({ joined_rooms: ['!assistant:test'] });
  vi.spyOn(matrixApi, 'sync').mockResolvedValue({next_batch:'home',rooms:{join:{}}});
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
    const section = screen.getByRole('region', { name: '助手主动消息' });
    expect(within(section).getByText('4 条未读')).toBeVisible();
    expect(within(section).queryByText(/助手提醒 (other|read|system|4)/)).toBeNull();
    fireEvent.click(within(section).getByRole('button', { name: '查看助手提醒 1' }));
    expect(useSectionStore.getState().reminderTarget).toEqual({ roomId: '!assistant:test', eventId: '$1' });
    expect(useNotificationStore.getState().notifications.find(item => item.id === '1')?.read).toBe(true);
    expect(within(section).getByText('助手提醒 4')).toBeVisible();
  });

  it('shows read messages only after expanding and scopes totals to the previous login', () => {
    useMatrixStore.setState({previousLogin:90});
    useNotificationStore.setState({notifications:[
      reminder('older',{sourceTimestamp:40, timestamp:40}),
      reminder('new',{sourceTimestamp:120,timestamp:120,read:true}),
    ]});
    renderHome();
    const section=within(sectionByTitle('助手主动消息'));
    expect(section.getByText(/上次登录后收到 1 条/)).toBeVisible();
    expect(section.queryByText('助手提醒 new')).toBeNull();
    fireEvent.click(section.getByRole('button',{name:'全部'}));
    expect(section.getByText('助手提醒 new')).toBeVisible();
    fireEvent.click(section.getByRole('button',{name:'收起'}));
    expect(section.queryByText('助手提醒 new')).toBeNull();
  });

  it('pages compact reminder previews and opens the original event on the last page', () => {
    useNotificationStore.setState({ notifications: [
      reminder('1', { message: '## 本周动态' }), reminder('2'), reminder('3'),
      reminder('4', { message: '**最新进度**：查看 `PR #186`' }),
    ] });
    renderHome();
    const cards = within(sectionByTitle('助手主动消息'));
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
    expect(screen.queryByRole('region', { name: '助手主动消息' })).toBeNull();
  });
});

describe('WorkspaceHome — desktop overview', () => {
  it('uses spare space for joined team rooms and opens the intended room', async () => {
    vi.mocked(matrixApi.getJoinedRooms).mockResolvedValue({joined_rooms:['!alpha:test']});
    renderHome({teams:[
      {...TEAM,teamRoomID:'!alpha:test'},
      {...TEAM,name:'beta',teamName:'未加入',teamRoomID:'!beta:test'},
    ],tasks:[task({runId:'r1'})]});
    const panel = within((await screen.findByRole('heading',{name:'我的团队'})).closest('section')!);
    expect(panel.queryByText('未加入')).toBeNull();
    fireEvent.click(panel.getByText('1 个任务进行中'));
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBe('!alpha:test');
  });

  it('prioritizes pending approvals over team shortcuts', async () => {
    useHitlInboxStore.getState().upsertConfirmation(confirmation('c1'));
    renderHome({teams:[{...TEAM,teamRoomID:'!assistant:test'}]});
    await screen.findByLabelText('向 AgentTeams助手输入指令');
    expect(screen.getByText('需要你关注')).toBeVisible();
    expect(screen.queryByText('我的团队')).toBeNull();
  });

  it('keeps the greeting and asset strip before activity, without empty side panels', () => {
    renderHome({ tasks:[task({runId:'r1'})] });
    const assets = sectionByTitle('工作区资产');
    const board = sectionByTitle('任务动态');
    expect(screen.getByRole('heading',{ level:1 })).toHaveTextContent('human');
    expect(assets.compareDocumentPosition(board) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(board).toHaveTextContent('1 个团队 · 5 个 Agent · 1 个任务');
    expect(screen.queryByText('需要你关注')).toBeNull();
  });

  it('does not show a false zero or a restricted file link',()=>{
    env.models.isSuccess=false;
    env.userLevel=1;
    renderHome({loading:true});
    expect(sectionByTitle('工作区资产')).toHaveTextContent('模型 —');
    expect(screen.queryByText('文件')).toBeNull();
    expect(sectionByTitle('任务动态')).toHaveTextContent('— 个任务');
  });

  it('opens the precise task including its team, with progress for scoped children',()=>{
    renderHome({tasks:[task({runId:'main',title:'任务甲'}),task({runId:'a',parentTaskId:'main',status:'completed'}),task({runId:'b',parentTaskId:'main'})]});
    expect(screen.getByText('1/2')).toBeVisible();
    fireEvent.click(screen.getByText('任务甲'));
    expect(window.location.hash).toBe('#workbench/tasks?task=main&team=alpha');
  });

  it('keeps the loading, degraded and empty states for the active task list', () => {
    const { unmount } = renderHome({ loading: true });
    expect(screen.getByText('正在加载任务…')).toBeInTheDocument();
    unmount();

    renderHome({ degraded: true });
    expect(within(sectionByTitle('任务动态')).getByText('任务暂时无法加载，请稍后重试。')).toBeInTheDocument();

    renderHome({ tasks: [] });
    expect(screen.getByText('暂无任务动态')).toBeInTheDocument();
  });

  it('renders the asset rows and opens their sections', () => {
    renderHome();

    const assets = sectionByTitle('工作区资产');
    expect(assets).toHaveTextContent('模型 3');
    expect(assets).toHaveTextContent('技能 5');
    expect(assets).toHaveTextContent('MCP 工具 2');
    fireEvent.click(within(assets).getByRole('button',{name:/模型/}));
    expect(useSectionStore.getState().activeSection).toBe('models');
  });
});

describe('WorkspaceHome — command composer', () => {
  it('keeps creation examples out of the draft and message payload', async () => {
    renderHome({ managers: [MANAGER] });
    const input = await screen.findByLabelText('向 AgentTeams助手输入指令');
    expect(input).toHaveAccessibleDescription(/我想创建一个短视频制作团队.*Tab 或空格填入/);
    expect(input).toHaveValue('');
    fireEvent.submit(input.closest('form')!);
    expect(matrixApi.sendMessage).not.toHaveBeenCalled();
  });

  it.each(['Tab', ' '])('accepts only the visible example with %j without sending', async key => {
    renderHome({ managers: [MANAGER] });
    const input = await screen.findByLabelText<HTMLInputElement>('向 AgentTeams助手输入指令');
    input.focus();
    expect(fireEvent.keyDown(input, { key, isComposing: true })).toBe(true);
    expect(fireEvent.keyDown(input, { key, shiftKey: true })).toBe(true);
    expect(input).toHaveValue('');
    expect(fireEvent.keyDown(input, { key })).toBe(false);
    expect(input).toHaveValue(input.placeholder);
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: '我的草稿' } });
    expect(fireEvent.keyDown(input, { key })).toBe(true);
    expect(input).toHaveValue('我的草稿');
    expect(matrixApi.sendMessage).not.toHaveBeenCalled();
  });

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

describe('WorkspaceHome — actions', () => {
  it('opens only approvals in a side sheet without sending',async()=>{
    useHitlInboxStore.getState().upsertConfirmation(confirmation('c1','mcp_mail'));
    renderHome();
    fireEvent.click(screen.getByText('待审批 ›'));
    expect(await screen.findByRole('dialog')).toHaveTextContent('处理审批');
    expect(matrixApi.sendMessage).not.toHaveBeenCalled();
    expect(useSectionStore.getState().activeSection).toBe('overview');
  });

  it('sends a bound decision to the original room and stays on the homepage', async()=>{
    vi.mocked(matrixApi.getJoinedRooms).mockResolvedValue({joined_rooms:['!room:test']});
    useHitlInboxStore.getState().upsertConfirmation({...confirmation('c1'),requestId:'req',runtimeApproval:true,approveReply:'/approval approve req'});
    renderHome();
    fireEvent.click(screen.getByText('待审批 ›'));
    fireEvent.click(await screen.findByRole('button',{name:'批准本次'}));
    await waitFor(()=>expect(matrixApi.sendMessage).toHaveBeenCalledWith('https://matrix.test','test-token','!room:test',
      '@worker-1 /approval approve req',expect.objectContaining({
        relatesTo:{rel_type:'m.reference',event_id:'$e1-c1'},
        'com.agentteams.answer':expect.objectContaining({confirmation_id:'req',agent_id:'@worker-1:test',answer:'approved'})
      })));
    expect(useSectionStore.getState().activeSection).toBe('overview');
  });

  it('routes questions to the source event and reviews to the task',()=>{
    useHitlInboxStore.getState().upsertConfirmation({...confirmation('c1'),question:'是否继续'});
    renderHome({tasks:[task({runId:'review',status:'submitted'}),task({runId:'active'})]});
    expect(within(sectionByTitle('需要你关注')).getAllByRole('button')).toHaveLength(2);
    fireEvent.click(screen.getByText('待验收 ›'));
    expect(window.location.hash).toBe('#workbench/tasks?task=review&team=alpha');
    fireEvent.click(screen.getByText('待回复 ›'));
    expect(useSectionStore.getState().reminderTarget?.eventId).toBe('$e1-c1');
    expect(useSectionStore.getState().activeSection).toBe('chat');
  });

  it('prefills a quick command in the authorized assistant chat', async () => {
    renderHome();

    fireEvent.click(await screen.findByRole('button', { name: '今天先做什么' }));

    expect(localStorage.getItem('agentteams-chat-draft:!assistant:test')).toBe('今天先做什么');
    expect(useSectionStore.getState().activeSection).toBe('chat');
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
