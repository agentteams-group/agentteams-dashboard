import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TeamUsersPanel } from './team-users-panel';
import { agentteamsApi, type TeamResponse } from '@/lib/agentteams-api';

vi.mock('@/hooks/use-agentteams-humans', () => ({ useHumans: () => ({ data: [{ name: 'alice' }, { name: 'bob' }, { name: 'carol', accessibleTeams: ['alpha', 'other'] }] }) }));
const team = { name: 'alpha', admin: { name: 'alice' }, humanMembers: [{ name: 'bob', role: 'member', matrixUserId: '@bob:matrix' }] } as TeamResponse;
function setup(input = team) {
  const client = new QueryClient();
  const panel = (value: TeamResponse) => <QueryClientProvider client={client}><TeamUsersPanel team={value} /></QueryClientProvider>;
  vi.mocked(agentteamsApi.getTeam).mockResolvedValue(input);
  const view = render(panel(input));
  return (value: TeamResponse) => {
    vi.mocked(agentteamsApi.getTeam).mockResolvedValue(value);
    view.rerender(panel(value));
  };
}
beforeEach(() => {
  vi.spyOn(agentteamsApi, 'getTeam');
  vi.spyOn(agentteamsApi, 'updateTeam').mockImplementation(async (_name, data) => ({ ...team, ...data }) as TeamResponse);
  vi.spyOn(agentteamsApi, 'getHuman').mockResolvedValue({ name: 'carol', accessibleTeams: ['alpha', 'other'] } as never);
  vi.spyOn(agentteamsApi, 'updateHuman').mockResolvedValue({} as never);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('distinguishes API authorization checks from delayed Matrix removal', () => {
  setup();
  const notice = screen.getByText(/任务访问和审批接口会重新核验当前资格/);
  expect(notice).toHaveTextContent('Matrix 任务房间清退可能延迟');
  expect(notice).toHaveTextContent('已同步的历史消息无法收回');
});

it('saves admin replacement, member promotion and Matrix identity without promoting inherited users', async () => {
  setup();
  fireEvent.change(screen.getByLabelText('Team Admin'), { target: { value: 'bob' } });
  fireEvent.change(screen.getByLabelText('bob 的角色'), { target: { value: 'coordinator' } });
  fireEvent.click(screen.getByRole('button', { name: '保存用户角色' }));
  await screen.findByText('用户角色已保存');
  expect(agentteamsApi.updateTeam).toHaveBeenCalledWith('alpha', { admin: { name: 'bob' }, humanMembers: [{ name: 'bob', role: 'coordinator', matrixUserId: '@bob:matrix' }] });
  expect(screen.getByRole('button', { name: '保存用户角色' })).toBeDisabled();
});

it('adds a normal user, demotes a coordinator and clears admin with explicit null', async () => {
  setup({ ...team, humanMembers: [{ name: 'carol', role: 'coordinator' }] });
  fireEvent.change(screen.getByLabelText('Team Admin'), { target: { value: '' } });
  fireEvent.change(screen.getByLabelText('添加用户'), { target: { value: 'alice' } });
  fireEvent.change(screen.getByLabelText('carol 的角色'), { target: { value: 'member' } });
  fireEvent.click(screen.getByRole('button', { name: '保存用户角色' }));
  await screen.findByText('用户角色已保存');
  expect(agentteamsApi.updateTeam).toHaveBeenCalledWith('alpha', expect.objectContaining({ admin: null, humanMembers: expect.arrayContaining([{ name: 'alice', role: 'member' }, { name: 'carol', role: 'member' }]) }));
});

it('removes both explicit and accessibleTeams membership, preserving other team grants', async () => {
  setup();
  fireEvent.click(screen.getByRole('button', { name: '移除用户 bob' }));
  fireEvent.click(screen.getByRole('button', { name: '移除用户 carol' }));
  fireEvent.click(screen.getByRole('button', { name: '保存用户角色' }));
  await screen.findByText('用户角色已保存');
  expect(agentteamsApi.updateTeam).toHaveBeenCalledWith('alpha', { humanMembers: [] });
  expect(agentteamsApi.updateHuman).toHaveBeenCalledWith('carol', { accessibleTeams: ['other'] });
});

it('does not report success when an older controller silently ignores changes', async () => {
  vi.mocked(agentteamsApi.updateTeam).mockResolvedValue(team);
  setup();
  fireEvent.change(screen.getByLabelText('Team Admin'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: '保存用户角色' }));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('服务端未应用'));
  expect(screen.queryByText('用户角色已保存')).not.toBeInTheDocument();
});

it('keeps filtered-out explicit members when saving a role change', async () => {
  setup({ ...team, humanMembers: [...team.humanMembers, { name: 'carol', role: 'coordinator' }] });
  fireEvent.change(screen.getByLabelText('搜索成员'), { target: { value: 'bob' } });
  expect(screen.queryByLabelText('carol 的角色')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('bob 的角色'), { target: { value: 'coordinator' } });
  fireEvent.click(screen.getByRole('button', { name: '保存用户角色' }));
  await screen.findByText('用户角色已保存');
  expect(agentteamsApi.updateTeam).toHaveBeenCalledWith('alpha', { humanMembers: [
    { name: 'bob', role: 'coordinator', matrixUserId: '@bob:matrix' },
    { name: 'carol', role: 'coordinator' },
  ] });
});

it('keeps legacy and blank roles unprivileged when explicitly promoting an inherited user', async () => {
  setup({ ...team, humanMembers: ['lee', { name: 'bob', role: '' }, { name: 'kim' }] });
  for (const name of ['lee', 'bob', 'kim']) {
    expect(screen.getByLabelText(`${name} 的角色`)).toHaveValue('member');
  }
  expect(screen.getByLabelText('carol 的角色')).toHaveValue('');
  fireEvent.change(screen.getByLabelText('carol 的角色'), { target: { value: 'coordinator' } });
  fireEvent.click(screen.getByRole('button', { name: '保存用户角色' }));
  await screen.findByText('用户角色已保存');
  expect(agentteamsApi.updateTeam).toHaveBeenCalledWith('alpha', { humanMembers: [
    { name: 'lee', role: 'member' },
    { name: 'bob', role: '' },
    { name: 'kim' },
    { name: 'carol', role: 'coordinator' },
  ] });
});

it('rejects a missing role when confirming a coordinator grant', async () => {
  vi.mocked(agentteamsApi.updateTeam).mockResolvedValue({ ...team, humanMembers: ['bob'] });
  setup();
  fireEvent.change(screen.getByLabelText('bob 的角色'), { target: { value: 'coordinator' } });
  fireEvent.click(screen.getByRole('button', { name: '保存用户角色' }));
  await screen.findByText(/服务端未应用/);
});

it('removes inherited access without writing humanMembers', async () => {
  setup();
  fireEvent.click(screen.getByRole('button', { name: '移除用户 carol' }));
  fireEvent.click(screen.getByRole('button', { name: '保存用户角色' }));
  await screen.findByText('用户角色已保存');
  expect(agentteamsApi.updateTeam).not.toHaveBeenCalled();
  expect(agentteamsApi.updateHuman).toHaveBeenCalledWith('carol', { accessibleTeams: ['other'] });
});

// jsdom does not implement native select navigation. Apply the browser's
// adjacent enabled option after dispatching each arrow key.
function moveRole(select: HTMLSelectElement, key: 'ArrowDown' | 'ArrowUp') {
  const step = key === 'ArrowDown' ? 1 : -1;
  if (!fireEvent.keyDown(select, { key })) return;
  for (let i = select.selectedIndex + step; select.options[i]; i += step) {
    const option = select.options[i];
    if (!option.disabled) {
      fireEvent.change(select, { target: { value: option.value } });
      break;
    }
  }
  fireEvent.keyUp(select, { key });
}

it.each(['untouched', 'reverted'])('preserves %s access-only membership across another edit and reload', async (mode) => {
  setup();
  const carol = screen.getByLabelText<HTMLSelectElement>('carol 的角色');
  const save = screen.getByRole('button', { name: '保存用户角色' });
  if (mode === 'reverted') {
    carol.focus();
    moveRole(carol, 'ArrowDown');
    expect(carol).toHaveValue('coordinator');
    moveRole(carol, 'ArrowUp');
    expect(carol).toHaveFocus();
  }
  expect(carol).toHaveValue('');
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText('bob 的角色'), { target: { value: 'coordinator' } });
  fireEvent.click(save);
  await screen.findByText('用户角色已保存');
  expect(agentteamsApi.updateTeam).toHaveBeenCalledTimes(1);
  expect(agentteamsApi.updateTeam).toHaveBeenCalledWith('alpha', {
    humanMembers: [{ name: 'bob', role: 'coordinator', matrixUserId: '@bob:matrix' }],
  });
  expect(agentteamsApi.getHuman).not.toHaveBeenCalled();
  expect(agentteamsApi.updateHuman).not.toHaveBeenCalled();
  const saved = await vi.mocked(agentteamsApi.updateTeam).mock.results[0].value;
  cleanup();
  setup(saved);
  expect(screen.getByLabelText('carol 的角色')).toHaveDisplayValue('仅访问');
  expect(screen.getByLabelText('bob 的角色')).toHaveValue('coordinator');
});

it('keeps an intentional keyboard promotion explicit after saving', async () => {
  setup();
  const carol = screen.getByLabelText<HTMLSelectElement>('carol 的角色');
  moveRole(carol, 'ArrowDown');
  fireEvent.click(screen.getByRole('button', { name: '保存用户角色' }));
  await screen.findByText('用户角色已保存');
  expect(agentteamsApi.updateTeam).toHaveBeenCalledWith('alpha', {
    humanMembers: [...team.humanMembers, { name: 'carol', role: 'coordinator' }],
  });
  expect(agentteamsApi.updateHuman).not.toHaveBeenCalled();
  expect(carol).toHaveValue('coordinator');
  expect(screen.queryByRole('option', { name: '仅访问' })).not.toBeInTheDocument();
});

it.each(['untouched', 'reverted', 'promoted'])('preserves raw membership after saving and reloading (%s)', async (mode) => {
  const blank = { name: 'blank', role: '', matrixUserId: '@blank:test' };
  const missing = { name: 'missing' };
  const ordinary = { name: 'ordinary', role: 'member' };
  setup({ ...team, humanMembers: [{ name: 'bob', role: 'coordinator' }, blank, missing, ordinary] });
  const select = screen.getByLabelText('blank 的角色');
  expect(select).toHaveValue('member');
  if (mode !== 'untouched') fireEvent.change(select, { target: { value: 'coordinator' } });
  if (mode === 'reverted') {
    fireEvent.change(select, { target: { value: 'member' } });
    expect(screen.getByRole('button', { name: '保存用户角色' })).toBeDisabled();
  }
  fireEvent.change(screen.getByLabelText('bob 的角色'), { target: { value: 'member' } });
  fireEvent.click(screen.getByRole('button', { name: '保存用户角色' }));
  await screen.findByText('用户角色已保存');
  const expected = [
    { name: 'bob', role: 'member' },
    mode === 'promoted' ? { ...blank, role: 'coordinator' } : blank,
    missing, ordinary,
  ];
  expect(vi.mocked(agentteamsApi.updateTeam).mock.calls[0][1]).toStrictEqual({ humanMembers: expected });
  expect(agentteamsApi.updateHuman).not.toHaveBeenCalled();
  const saved = await vi.mocked(agentteamsApi.updateTeam).mock.results[0].value;
  cleanup();
  setup(saved);
  expect(screen.getByLabelText('blank 的角色')).toHaveValue(mode === 'promoted' ? 'coordinator' : 'member');
  expect(screen.getByLabelText('missing 的角色')).toHaveValue('member');
  expect(screen.getByLabelText('ordinary 的角色')).toHaveValue('member');
  expect(screen.getByLabelText('carol 的角色')).toHaveDisplayValue('仅访问');
});

it('detects an unexpected conversion of an omitted role to member', async () => {
  setup({ ...team, humanMembers: [...team.humanMembers, { name: 'missing' }] });
  vi.mocked(agentteamsApi.updateTeam).mockResolvedValue({
    ...team, humanMembers: [{ name: 'bob', role: 'coordinator' }, { name: 'missing', role: 'member' }],
  });
  fireEvent.change(screen.getByLabelText('bob 的角色'), { target: { value: 'coordinator' } });
  fireEvent.click(screen.getByRole('button', { name: '保存用户角色' }));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('服务端未应用'));
});

it('uses the refreshed demotion when editing only Carol after saving Bob', async () => {
  const refresh = setup();
  fireEvent.change(screen.getByLabelText('bob 的角色'), { target: { value: 'coordinator' } });
  fireEvent.click(screen.getByRole('button', { name: '保存用户角色' }));
  await screen.findByText('用户角色已保存');
  refresh({ ...team });
  expect(screen.getByLabelText('bob 的角色')).toHaveValue('member');
  fireEvent.change(screen.getByLabelText('carol 的角色'), { target: { value: 'member' } });
  fireEvent.click(screen.getByRole('button', { name: '保存用户角色' }));
  await screen.findByText('用户角色已保存');
  expect(agentteamsApi.updateTeam).toHaveBeenNthCalledWith(2, 'alpha', {
    humanMembers: [...team.humanMembers, { name: 'carol', role: 'member' }],
  });
});

it.each(['refresh', 'preflight'])('blocks a conflicting draft on %s', async (mode) => {
  const refresh = setup({ ...team, humanMembers: [{ name: 'bob', role: 'coordinator' }] });
  fireEvent.change(screen.getByLabelText('carol 的角色'), { target: { value: 'member' } });
  if (mode === 'refresh') refresh(team);
  else vi.mocked(agentteamsApi.getTeam).mockResolvedValue(team);
  const save = screen.getByRole('button', { name: '保存用户角色' });
  fireEvent.click(save);
  expect(await screen.findByRole('alert')).toHaveTextContent('团队成员或管理员已变更');
  expect(save).toBeDisabled();
  expect(agentteamsApi.updateTeam).not.toHaveBeenCalled();
  expect(agentteamsApi.updateHuman).not.toHaveBeenCalled();
  refresh(team);
  fireEvent.click(screen.getByRole('button', { name: '放弃草稿并重新加载' }));
  expect(screen.getByLabelText('bob 的角色')).toHaveValue('member');
  expect(screen.getByLabelText('carol 的角色')).toHaveValue('');
});
