import { afterEach, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { TaskPersist } from './task-persist';

vi.mock('@/hooks/use-agentteams-teams', () => ({ useTeams: () => ({ data: [] }) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const goal = '等测试通过并核对最终结果';
const watch = { mode: 'follow_up', goal, generation: 'one', state: 'tracking', details: { done: 2, total: 3 } };

it('saves a goal for the selected team and allows stopping', async () => {
  useAgentTeamsStore.setState({ userLevel: 3 });
  const post = vi.fn().mockResolvedValueOnce(Response.json({ task: { id: 'm', team: 'a b', persist: watch } }))
    .mockResolvedValueOnce(Response.json({ task: { id: 'm', team: 'a b' } }));
  vi.stubGlobal('fetch', post);
  const client = new QueryClient();
  const panel = (persist?: typeof watch) => <QueryClientProvider client={client}>
    <TaskPersist id="m" team="a b" meta={{ persist }} />
  </QueryClientProvider>;
  const view = render(panel());
  fireEvent.click(screen.getByText('设置'));
  fireEvent.change(screen.getByLabelText('目标与验收条件'), { target: { value: goal } });
  fireEvent.click(screen.getByText('开启持续模式'));
  await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  expect(post.mock.calls[0][0]).toContain('persist/?team=a%20b');
  expect(JSON.parse(post.mock.calls[0][1].body)).toEqual({ mode: 'follow_up', goal });
  view.rerender(panel(watch));
  screen.getByText('步骤 2/3');
  fireEvent.click(screen.getByText('关闭'));
  await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
  expect(JSON.parse(post.mock.calls[1][1].body)).toEqual({ mode: 'off', goal: '' });
});

it('explains the deadline without offering a viewer a way to resume', () => {
  useAgentTeamsStore.setState({ userLevel: 1 });
  render(<QueryClientProvider client={new QueryClient()}>
    <TaskPersist id="m" meta={{ persist: { ...watch, deadline: '2020-04-01T00:00:00Z' } }} />
  </QueryClientProvider>);
  screen.getByText('已暂停 · 已到截止时间');
  screen.getByText(/请延长截止时间/);
  expect(screen.queryByRole('button')).toBeNull();
});

it('requires a total budget above usage and preserves the goal on resume', async () => {
  useAgentTeamsStore.setState({ userLevel: 3 });
  const post = vi.fn().mockResolvedValue(Response.json({ task: { id: 'm', persist: { ...watch, generation: 'two' } } }));
  vi.stubGlobal('fetch', post);
  render(<QueryClientProvider client={new QueryClient()}>
    <TaskPersist id="m" meta={{ persist: { ...watch, state: 'budget_reached', maxTokens: 1200, tokensUsed: 1300 } }} />
  </QueryClientProvider>);
  screen.getByText(/已上报 1300 Token，总预算为 1200/);
  const button = screen.getByText('调整并恢复');
  const input = screen.getByLabelText('新的 Token 总预算');
  fireEvent.change(input, { target: { value: '1300' } });
  expect(button.hasAttribute('disabled')).toBe(true);
  fireEvent.change(input, { target: { value: '2000' } });
  fireEvent.click(button);
  await waitFor(() => expect(post).toHaveBeenCalledOnce());
  expect(JSON.parse(post.mock.calls[0][1].body)).toEqual({ mode: 'follow_up', generation: 'one', goal, maxTokens: 2000 });
});

it('shows the state without controls to a viewer', () => {
  useAgentTeamsStore.setState({ userLevel: 1 });
  render(<QueryClientProvider client={new QueryClient()}>
    <TaskPersist id="m" meta={{ persist: watch }} />
  </QueryClientProvider>);
  screen.getByText('步骤 2/3');
  expect(screen.queryByRole('button')).toBeNull();
});
