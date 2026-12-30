// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { mergeMainTaskIndex } from './use-projects';

it('keeps a monitoring pause distinct from a blocked execution', () => {
  const [main, step] = mergeMainTaskIndex([], [
    { task_id: 'm', main_task_id: 'm', title: 'Plan', status: 'paused', persist: { state: 'expired' } },
    { task_id: 'e', main_task_id: 'm', title: 'Step', status: 'blocked' },
  ]);
  expect(main).toMatchObject({ status: 'paused', pauseReason: 'expired' });
  expect(step.status).toBe('blocked');
});

it('keeps recovery evidence on the affected execution only', () => {
  const issue = { kind: 'PREPARATION_FAILED', attempts: 3 };
  const tasks = mergeMainTaskIndex([], [
    { task_id: 'main', main_task_id: 'main', title: 'Plan', status: 'in_progress' },
    { task_id: 'exec', main_task_id: 'main', title: 'Step', status: 'submitted', execution_issue: issue },
  ]);
  expect(tasks[0].executionIssue).toBeUndefined();
  expect(tasks[1].executionIssue).toEqual(issue);
});

describe('main Task index', () => {
  it('shows a no-Project main task and its children without synthesizing a Project', () => {
    const tasks = mergeMainTaskIndex([], [
      { task_id: 'main', main_task_id: 'main', title: 'Main', team_id: 'alpha', status: 'in_progress', room_id: '!work:test', source_room_id: '!source:test' },
      { task_id: 'child', main_task_id: 'main', parent_task_id: 'main', title: 'Child', team_id: 'alpha', status: 'planned', depends_on: [] },
    ]);
    expect(tasks[0]).toMatchObject({ runId: 'main', status: 'in_progress', executionRoomId: '!work:test', roomId: '!source:test' });
    expect(tasks[1]).toMatchObject({ parentTaskId: 'main', status: 'pending' });
  });
  it('keeps same-named tasks in different teams separate', () => {
    const rows = ['alpha', 'beta'].map(team_id => ({ task_id: 'main', main_task_id: 'main', title: 'Main', team_id, status: 'completed' }));
    expect(mergeMainTaskIndex([], rows)).toHaveLength(2);
  });
});

it('preserves the original status and does not promote history to an executable main Task', () => {
  const [entry] = mergeMainTaskIndex([], [
    { task_id: 'legacy-1', main_task_id: 'legacy-1', task_kind: 'history', title: 'Old', status: 'blocked', legacy_status: 'active' },
  ]);
  expect(entry).toMatchObject({ kind: 'history', legacyStatus: 'active' });
});
