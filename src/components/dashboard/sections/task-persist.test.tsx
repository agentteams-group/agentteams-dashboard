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

it('shows the state without controls to a viewer', () => {
  useAgentTeamsStore.setState({ userLevel: 1 });
  render(<QueryClientProvider client={new QueryClient()}>
    <TaskPersist id="m" meta={{ persist: watch }} />
  </QueryClientProvider>);
  screen.getByText('步骤 2/3');
  expect(screen.queryByRole('button')).toBeNull();
});
