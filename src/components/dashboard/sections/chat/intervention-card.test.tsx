/**
 * 选项式干预卡（F2.1/F2.2）单测：推荐置顶默认选中、自由输入互斥、
 * 序号快捷键、提交禁用规则、降级回写文本、提交后只读 + 收件箱互通、
 * 超时置灰 + 升级通知、requested_of 权限门；回写结果决定卡片状态（C-3）。
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);

import { InterventionCard, composeAnswerText } from './intervention-card';
import type { RuntimeConfirmationBlock } from '@/lib/a2ui/protocol';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import type { ConfirmationAnswerField } from './confirmation-reply';
import { heuristicToInterventionPayload, parseInterventionHeuristic } from '@/lib/a2ui/intervention-heuristic';

const mockAddNotification = vi.fn();
// 默认回报「已写入房间」：C-3 后卡片只在拿到 true 时才翻成已答复。
const mockOnAnswer = vi.fn<(_text: string, _answer?: ConfirmationAnswerField) => boolean>(() => true);

vi.mock('@/lib/matrix-store', () => ({
  useMatrixStore: (selector: (_s: { userId: string | null }) => unknown) =>
    selector({ userId: '@me:example.org' }),
}));

vi.mock('@/lib/agentteams-store', () => ({
  useAgentTeamsStore: (selector: (_s: { userLevel: number }) => unknown) =>
    selector({ userLevel: 3 }),
}));

vi.mock('@/lib/notification-store', () => ({
  useNotificationStore: (selector: (_s: { addNotification: typeof mockAddNotification }) => unknown) =>
    selector({ addNotification: mockAddNotification }),
}));

const basePayload: RuntimeConfirmationBlock['payload'] = {
  tool_name: 'ask_human',
  confirmation_id: 'iv-test-1',
  question: '你希望泳道按什么维度划分？',
  options: [
    { id: 'module', label: '按模块', description: '每个模块一条泳道' },
    { id: 'role', label: '按角色', recommended: true },
  ],
};

function seedInbox(timestamp = Date.now()) {
  useHitlInboxStore.getState().upsertConfirmation({
    id: 'iv-test-1',
    roomId: '!r:example.org',
    eventId: '$e1',
    sender: '@agent:example.org',
    toolName: 'ask_human',
    approveReply: '/approve',
    rejectReply: '拒绝',
    question: '你希望泳道按什么维度划分？',
    timestamp,
  });
}

describe('composeAnswerText（降级自然语言回写）', () => {
  it('requires an explicit dropdown choice and sends the selected Human', async () => {
    render(<InterventionCard payload={{ ...basePayload, tool_name: 'select_team_admin', options: [{ id: 'alice', label: 'Alice（alice）' }, { id: 'bob', label: 'Bob（bob）' }] }} onAnswer={mockOnAnswer} />);
    const picker = screen.getByRole('combobox', { name: 'Team Admin' });
    expect(picker).toHaveValue('');
    expect(screen.getByRole('button', { name: /提交选择/ })).toBeDisabled();
    expect(screen.queryByLabelText('自由输入')).not.toBeInTheDocument();
    fireEvent.change(picker, { target: { value: 'bob' } });
    expect(picker).toHaveValue('bob');
    mockOnAnswer.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /提交选择/ }));
    await vi.waitFor(() => expect(mockOnAnswer).toHaveBeenCalledWith(expect.stringContaining('Bob（bob）'), expect.objectContaining({ tool_name: 'select_team_admin', confirmation_id: 'iv-test-1' })));
    expect(composeAnswerText([{ question: 'Admin', options: [{ id: 'bob', label: 'Bob（bob）' }] }], { selections: { 0: ['bob'] }, freeText: {} })).toContain('Bob（bob）');
  });
  it('选中项映射为 label，多问题 A1/A2 逐行', () => {
    const text = composeAnswerText(
      [
        { question: 'Q1', options: [{ id: 'role', label: '按角色' }] },
        { question: 'Q2', options: [{ id: 'a', label: '甲' }, { id: 'b', label: '乙' }] },
      ],
      { selections: { 0: ['role'], 1: ['a', 'b'] }, freeText: {} },
    );
    expect(text).toBe('【干预答复】\nA1：按角色\nA2：甲、乙');
  });

  it('无选项时回退自由输入，两者皆空标注未作答', () => {
    const text = composeAnswerText(
      [{ question: 'Q', options: [{ id: 'x', label: 'X' }] }],
      { selections: {}, freeText: { 0: '自定义想法' } },
    );
    expect(text).toContain('A1：自定义想法');
    const empty = composeAnswerText([{ question: 'Q' }], { selections: {}, freeText: {} });
    expect(empty).toContain('（未作答）');
  });
});

describe('InterventionCard（F2.1 交互契约）', () => {
  it('keeps one question compact and shows a counter only when paging', () => {
    const { unmount } = render(<InterventionCard payload={basePayload} onAnswer={mockOnAnswer} />);
    expect(screen.getAllByText(basePayload.question!)).toHaveLength(1);
    expect(screen.getByText('待确认').closest('[aria-label="干预请求"]')).toHaveClass('border');
    expect(screen.queryByText('需要你的选择')).toBeNull();
    expect(screen.queryByText('1 / 1')).toBeNull();
    expect(screen.getByRole('textbox', { name: '自由输入' })).toHaveAttribute('rows', '1');
    unmount();
    const questions = ['选择仓库', '选择分支'].map(question => ({ question, options: basePayload.options }));
    render(<InterventionCard payload={{ ...basePayload, questions }} onAnswer={mockOnAnswer} />);
    expect(screen.getByText('1 / 2')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '下一题' }));
    expect(screen.getByText('2 / 2')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '上一题' }));
    expect(screen.getByText('选择仓库')).toBeVisible();
  });

  it('wraps the complete choice when there is no distinct short title', () => {
    const label = '合并两个项目（中优先级，包含把失效的契约测试接入 test-controller.yml）';
    render(<InterventionCard payload={{ ...basePayload, options: [{ id: 'merge', label }] }} onAnswer={mockOnAnswer} />);
    expect(screen.getByRole('radio', { name: label })).toHaveTextContent(label);
    expect(screen.queryByText('选项说明')).toBeNull();
  });

  it('expires a submitted native question that has no owner receipt', () => {
    useHitlInboxStore.setState({ confirmations: {}, resolutions: { 'iv-test-1': { id: 'iv-test-1', status: 'submitted', timestamp: Date.now(), answer: 'A' } } });
    render(<InterventionCard payload={{ ...basePayload, reply_format: 'com.agentteams.answer', expires_at: Date.now() - 1000 }} onAnswer={mockOnAnswer} />);
    expect(screen.getByText('已超时')).toBeInTheDocument();
    expect(screen.queryByText('待确认')).toBeNull();
    expect(screen.getByRole('button', { name: /提交选择/ })).toBeDisabled();
    expect(useHitlInboxStore.getState().resolutions['iv-test-1'].status).toBe('submitted');
  });
  beforeEach(() => {
    vi.clearAllMocks();
    useHitlInboxStore.setState({ confirmations: {}, resolutions: {} });
  });

  it('shows short normal-weight choices with full conditions available and sends the original answer', async () => {
    const label = '只评审验证：检查接口写入、回读、校验及容器注入，输出完整报告，不修改任何实现代码。';
    render(<InterventionCard payload={{ ...basePayload, options: [
      { id: 'review', label, description: '发现缺口后先汇报，再确定是否修复。' },
      { id: 'implement', label: '直接实现修复' },
    ] }} onAnswer={mockOnAnswer} />);
    const radio = screen.getByRole('radio', { name: label });
    expect(radio).toHaveTextContent('只评审验证');
    expect(radio).not.toHaveTextContent('检查接口写入');
    expect(screen.getByText('只评审验证')).toHaveClass('font-normal');
    let details = screen.getByText('选项说明').closest('details');
    expect(details).not.toHaveAttribute('open');
    fireEvent.click(radio);
    details = screen.getByText('选项说明').closest('details');
    expect(details).toHaveAttribute('open');
    expect(details).toHaveTextContent(label);
    expect(details).toHaveTextContent('发现缺口后先汇报');
    fireEvent.click(screen.getByRole('button', { name: /提交选择/ }));
    await vi.waitFor(() => expect(mockOnAnswer).toHaveBeenCalledWith(`【干预答复】\nA1：${label}`, expect.anything()));
  });

  it('sends the actual nested choice instead of the numbered clarification question', async () => {
    const parsed = parseInterventionHeuristic('开工前需要您确认三点：\n1. 需求对象：以哪个为准？\n2. 任务边界：已有 PR。我们要 (a) 独立实现修复，(b) 只评审/验证该 PR，还是 (c) 其他？\n3. 建单授权：确认后创建 Project。');
    expect(parsed).not.toBeNull();
    render(<InterventionCard payload={heuristicToInterventionPayload(parsed!, 'heuristic:$nested:1')} onAnswer={mockOnAnswer} />);
    expect(screen.getByRole('button', { name: /提交选择/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: '只评审/验证该 PR' }));
    fireEvent.click(screen.getByRole('button', { name: /提交选择/ }));
    await vi.waitFor(() => expect(mockOnAnswer).toHaveBeenCalledWith('【干预答复】\nA1：只评审/验证该 PR', undefined));
  });

  it('① 推荐项置顶 + 默认选中；序号随展示序', () => {
    render(<InterventionCard payload={basePayload} onAnswer={mockOnAnswer} />);
    const buttons = screen.getAllByRole('radio');
    expect(buttons[0]).toHaveAttribute('aria-checked', 'true'); // 推荐项默认选中
    expect(buttons[0]).toHaveTextContent('按角色');
    expect(buttons[1]).toHaveTextContent('按模块');
    expect(buttons[1]).toHaveAttribute('aria-checked', 'false');
    // Codex 风格：序号快捷键提示为右侧方块（独立数字节点）
    expect(screen.getByText('1', { exact: true })).toBeInTheDocument();
    expect(screen.getByText('2', { exact: true })).toBeInTheDocument();
  });

  it('② 自由输入与选项互斥：输入后清空选项，再点选项清空输入', () => {
    render(<InterventionCard payload={basePayload} onAnswer={mockOnAnswer} />);
    fireEvent.change(screen.getByLabelText(/自由输入/), { target: { value: '自定义' } });
    expect(screen.getByRole('radio', { name: /按角色/ })).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(screen.getByRole('radio', { name: /按模块/ }));
    expect(screen.getByLabelText(/自由输入/)).toHaveValue('');
    expect(screen.getByRole('radio', { name: /按模块/ })).toHaveAttribute('aria-checked', 'true');
  });

  it('③ 序号快捷键 1-9 选中展示序选项（卡片获焦时；输入框聚焦时让位）', () => {
    render(<InterventionCard payload={basePayload} onAnswer={mockOnAnswer} />);
    fireEvent.keyDown(screen.getByRole('radiogroup', { name: /划分/ }), { key: '2' });
    expect(screen.getByRole('radio', { name: /按模块/ })).toHaveAttribute('aria-checked', 'true');
  });

  it('③b 未聚焦卡片时 window 按键不改动（多卡互不干扰）', () => {
    render(
      <>
        <InterventionCard payload={basePayload} onAnswer={mockOnAnswer} />
        <InterventionCard payload={basePayload} onAnswer={mockOnAnswer} />
      </>
    );
    fireEvent.keyDown(window, { key: '2' });
    expect(screen.getAllByRole('radio', { name: /按角色/ })).toHaveLength(2);
    for (const radio of screen.getAllByRole('radio', { name: /按角色/ })) {
      expect(radio).toHaveAttribute('aria-checked', 'true');
    }
    for (const radio of screen.getAllByRole('radio', { name: /按模块/ })) {
      expect(radio).toHaveAttribute('aria-checked', 'false');
    }
  });

  it('④ 提交按钮禁用规则：推荐默认选中即可提交；取消选中且无输入则禁用', () => {
    render(<InterventionCard payload={basePayload} onAnswer={mockOnAnswer} />);
    const submit = screen.getByRole('button', { name: /提交选择/ });
    expect(submit).toBeEnabled(); // 推荐项默认选中
    fireEvent.click(screen.getByRole('radio', { name: /按角色/ })); // 取消选中
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/自由输入/), { target: { value: '就这样' } });
    expect(submit).toBeEnabled();
  });

  it('⑤ 提交后：只读态显示提交人与时间、答案转自然语言经 onAnswer 发出、收件箱互通消失', async () => {
    seedInbox();
    render(<InterventionCard payload={basePayload} onAnswer={mockOnAnswer} />);
    fireEvent.click(screen.getByRole('radio', { name: /按模块/ }));
    fireEvent.click(screen.getByRole('button', { name: /提交选择/ }));
    expect(mockOnAnswer).toHaveBeenCalledTimes(1);
    expect(mockOnAnswer.mock.calls[0][0]).toContain('【干预答复】');
    expect(mockOnAnswer.mock.calls[0][0]).toContain('A1：按模块');
    // C-3：除了自然语言正文，还要带得上确认 id / 答案 / 提交人，才能追踪到那张卡。
    expect(mockOnAnswer.mock.calls[0][1]).toEqual({
      confirmation_id: 'iv-test-1',
      answer: expect.stringContaining('【干预答复】'),
      tool_name: 'ask_human',
      actor: '@me:example.org',
      responses: [{ id: '0', selected: ['module'] }],
    });
    // 只读态 + 提交人
    expect(await screen.findByText(/已提交选择/)).toBeInTheDocument();
    expect(screen.getByText(/已提交选择/)).toBeInTheDocument();
    // 降级可见：进了房间不等于回了运行时，卡上得标出来。
    expect(screen.getByText('答案已发送，等待 Agent 继续处理。')).toBeInTheDocument();
    // F2.3 收件箱互通
    expect(useHitlInboxStore.getState().confirmations['iv-test-1']).toBeUndefined();
    expect(useHitlInboxStore.getState().resolutions['iv-test-1']).toEqual(
      expect.objectContaining({ status: 'answered', actor: '@me:example.org' }),
    );
  });

  it('⑤c 未写入房间（回写回报 false）：不翻成已答复、给出重试提示、收件箱仍留这条待办', async () => {
    seedInbox();
    mockOnAnswer.mockImplementationOnce(() => false);
    render(<InterventionCard payload={basePayload} onAnswer={mockOnAnswer} />);
    fireEvent.click(screen.getByRole('radio', { name: /按模块/ }));
    fireEvent.click(screen.getByRole('button', { name: /提交选择/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('答复未写入房间');
    expect(screen.queryByText(/已提交选择/)).not.toBeInTheDocument();
    expect(useHitlInboxStore.getState().confirmations['iv-test-1']).toBeDefined();
    expect(useHitlInboxStore.getState().resolutions['iv-test-1']).toBeUndefined();
    // 卡片保持可再次提交
    expect(screen.getByRole('button', { name: /提交选择/ })).toBeEnabled();
  });

  it('⑤d 启发式卡不附结构化字段：那个 id 是本机造的，写进房间只会对不上号', async () => {
    render(
      <InterventionCard
        payload={{ ...basePayload, confirmation_id: 'heuristic:$e1:0' }}
        onAnswer={mockOnAnswer}
      />,
    );
    fireEvent.click(screen.getByRole('radio', { name: /按模块/ }));
    fireEvent.click(screen.getByRole('button', { name: /提交选择/ }));
    expect(await screen.findByText(/已提交选择/)).toBeInTheDocument();
    expect(mockOnAnswer.mock.calls[0][1]).toBeUndefined();
  });

  it('⑤b 重新挂载后从共享记录保留已答复状态', async () => {
    seedInbox();
    const first = render(<InterventionCard payload={basePayload} onAnswer={mockOnAnswer} />);
    fireEvent.click(screen.getByRole('button', { name: /提交选择/ }));
    // 回写结果在下一个微任务里才回到卡片，等它落定再卸载。
    expect(await screen.findByText(/已提交选择/)).toBeInTheDocument();
    first.unmount();

    render(<InterventionCard payload={basePayload} onAnswer={mockOnAnswer} />);
    expect(screen.getByText(/已提交选择/)).toBeInTheDocument();
    expect(screen.getByText(/已提交选择/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /提交选择/ })).not.toBeInTheDocument();
  });

  it('⑥ 超时（expires_at 已过）：置灰禁答 + 已超时徽标 + 升级通知一次', () => {
    render(
      <InterventionCard
        payload={{ ...basePayload, expires_at: Date.now() - 1000 }}
        onAnswer={mockOnAnswer}
      />,
    );
    expect(screen.getByText('已超时')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /提交选择/ })).toBeDisabled();
    expect(screen.getByRole('radio', { name: /按角色/ })).toBeDisabled();
    expect(mockAddNotification).toHaveBeenCalledTimes(1);
    expect(mockAddNotification.mock.calls[0][0].title).toContain('超时');
  });

  it('⑥b 超时移除共享待办，重新挂载仍超时且不重复通知', () => {
    seedInbox();
    const first = render(
      <InterventionCard
        payload={{ ...basePayload, expires_at: Date.now() - 1000 }}
        onAnswer={mockOnAnswer}
      />,
    );
    expect(useHitlInboxStore.getState().confirmations['iv-test-1']).toBeUndefined();
    expect(useHitlInboxStore.getState().resolutions['iv-test-1']?.status).toBe('expired');
    first.unmount();

    render(<InterventionCard payload={basePayload} onAnswer={mockOnAnswer} />);
    expect(screen.getByText('已超时')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /提交选择/ })).toBeDisabled();
    expect(mockAddNotification).toHaveBeenCalledTimes(1);
  });

  it('⑥c 缺省超时从共享请求时间起算，而不是卡片挂载时间', () => {
    seedInbox(Date.now() - 30 * 60 * 1000 - 1000);
    render(<InterventionCard payload={basePayload} onAnswer={mockOnAnswer} />);

    expect(screen.getByText('已超时')).toBeInTheDocument();
    expect(useHitlInboxStore.getState().resolutions['iv-test-1']?.status).toBe('expired');
  });

  it('⑦ requested_of 非本人且非管理员 → 不可操作提示；管理员可代答', () => {
    // 本模块 mock 固定 userLevel=3（管理员）→ 可代答
    render(
      <InterventionCard
        payload={{ ...basePayload, requested_of: '@alice:example.org' }}
        onAnswer={mockOnAnswer}
      />,
    );
    expect(screen.queryByText(/指定由/)).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /按角色/ })).toBeEnabled();
  });
});

it('does not print protocol values or waiting copy after a native receipt', () => {
  useHitlInboxStore.setState({ confirmations: {}, resolutions: { 'iv-test-1': { id: 'iv-test-1', status: 'answered', timestamp: Date.now(), answer: 'gpt-test' } } });
  render(<InterventionCard payload={{ ...basePayload, reply_format: 'com.agentteams.answer' }} onAnswer={vi.fn()} />);
  expect(screen.getByText('Agent 已确认答案')).toBeInTheDocument();
  expect(screen.getByText('提问')).toBeVisible();
  expect(screen.getByText('回复')).toBeVisible();
  expect(screen.getByText('gpt-test')).toBeInTheDocument();
  expect(screen.queryByText(/等待 Agent 继续处理/)).toBeNull();
});
