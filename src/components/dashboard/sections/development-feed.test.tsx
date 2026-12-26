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
  const view = render(<DevelopmentFeed calls={calls} now={120} branchHost={document.body} />);
  expect(screen.getByText('来源未确认')).toBeTruthy();
  expect(screen.getByText('test.ts')).toBeTruthy();
  const picker = screen.getByRole('combobox') as HTMLSelectElement;
  fireEvent.change(picker, { target: { value: picker.options[1].value } });
  expect(screen.queryByText('test.ts')).toBeNull();
  expect(screen.getAllByText('正在编辑')).toHaveLength(2);
  fireEvent.change(picker, { target: { value: '' } });
  view.rerender(<DevelopmentFeed calls={calls} now={120101} />);
  expect(screen.queryByText('正在编辑')).toBeNull();
  expect(screen.getAllByText('编辑失败')).toHaveLength(2);
});

it('follows the next write, keeps saved paths unique and lets viewers inspect a previous file', () => {
  const first: TaskCall = {
    id: '1', sender: '@a:local', tool: 'write', status: 'running', run: 'r', start: 100,
    file: { path: 'src/a.txt', workspace: 'web', branch: 'feat/edit', base_branch: 'main' },
  };
  const saved: TaskCall = { ...first, status: 'succeeded', finish: 130 };
  const next = { ...first, sender: '@b:local', id: '2', start: 140, file: { ...first.file!, path: 'src/b.txt' } };
  const previews = new Map([['1', { text: 'first change' }], ['repeat', { text: 'second change' }], ['2', { text: 'next change' }]]);
  const feed = (calls: TaskCall[]) => <DevelopmentFeed calls={calls} now={150} previews={previews} />;
  const view = render(feed([first]));
  expect(screen.getByText('基于 main')).toBeTruthy();
  expect(screen.getByText('当前 feat/edit')).toBeTruthy();
  expect(screen.getByRole('status').textContent).toBe('正在编辑');
  view.rerender(feed([saved]));
  expect(screen.getByRole('status').textContent).toBe('已保存');
  expect(screen.getByRole('status').closest('section')?.dataset.recentSave).toBe('true');
  view.rerender(feed([saved, { ...saved, id: 'repeat' }, next]));
  expect(screen.getByText('1 个已保存 · 2 位 Agent')).toBeTruthy();
  expect(screen.getByText('next change')).toBeTruthy();
  fireEvent.click(screen.getByText('a.txt'));
  expect(screen.getByText('second change')).toBeTruthy();
  fireEvent.click(screen.getAllByRole('button', { name: /已保存.*src\/a.txt/ })[0]);
  expect(screen.getByText('first change')).toBeTruthy();
  fireEvent.click(screen.getByText('恢复跟随'));
  expect(screen.getByText('next change')).toBeTruthy();
});

it('highlights a fast write received already saved without inventing a running state', () => {
  const calls: TaskCall[] = [{ id: 'batch', sender: '@dev:local', run: 'r', tool: 'write_file',
    start: 1000, finish: 1010, status: 'succeeded', file: { path: 'file.txt' } }];
  const view = render(<DevelopmentFeed calls={calls} now={1012} />);
  expect(screen.getByRole('status').textContent).toBe('已保存');
  expect(screen.queryByText('正在编辑')).toBeNull();
  expect(view.container.querySelector('[data-recent-save="true"]')).toBeTruthy();
  view.rerender(<DevelopmentFeed calls={calls} now={20000} />);
  expect(view.container.querySelector('[data-recent-save="true"]')).toBeNull();
});
