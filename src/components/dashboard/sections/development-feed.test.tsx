import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { DevelopmentFeed } from './development-feed';
import type { TaskCall } from './task-activity';

afterEach(cleanup);

it('filters the timeline by checkout and stops animating stale writes', () => {
  const edit: TaskCall = {
    id: 'a', sender: '@alice:local', tool: 'edit_file', status: 'running', run: 'r', start: 100,
    file: { path: 'auth.ts', workspace: 'web', branch: 'feat/login' },
  };
  const calls: TaskCall[] = [edit, { ...edit, id: 'b', status: 'failed', finish: 110,
    file: { path: 'test.ts', workspace: 'qa', branch: 'test/login' } }];
  const view = render(<DevelopmentFeed calls={calls} now={120} />);
  expect(screen.getAllByText('test.ts')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: /feat\/login/ }));
  expect(screen.getAllByText('test.ts')).toHaveLength(1);
  expect(screen.getAllByText('正在编辑')).toHaveLength(2);
  fireEvent.click(screen.getByText('显示全部'));
  view.rerender(<DevelopmentFeed calls={calls} now={120101} />);
  expect(screen.queryByText('正在编辑')).toBeNull();
  expect(screen.getAllByText('编辑失败')).toHaveLength(2);
});
