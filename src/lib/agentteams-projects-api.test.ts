import { expect, it, vi } from 'vitest';
import { groupTasks, listTaskRows, taskGraph } from './agentteams-projects-api';
import { requestJson } from './api-base';

vi.mock('./api-base', () => ({ apiUrl: (url: string) => url, requestJson: vi.fn() }));

it('keeps matching IDs isolated across teams and reads all task pages', async () => {
  const root = { task_id: 'main', main_task_id: 'main', team_id: 'alpha', title: 'A', status: 'in_progress' };
  const child = { ...root, task_id: 'step', depends_on: ['prepare'] };
  vi.mocked(requestJson).mockResolvedValueOnce({tasks:[root,child],has_more:true,next_from:1})
    .mockResolvedValueOnce({tasks:[{...root,team_id:'beta'}]});
  const groups = groupTasks((await listTaskRows()).tasks);
  expect(groups.map(g => g.rows.length)).toEqual([2,1]);
  expect(taskGraph(root, groups[0].rows).edges).toEqual([{source:'prepare',target:'step'}]);
  expect(vi.mocked(requestJson).mock.calls.map(([url]) => url)).toEqual([
    '/api/agentteams/tasks?from=0', '/api/agentteams/tasks?from=1',
  ]);
});
