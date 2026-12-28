import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { DevelopmentFeed } from './development-feed';
import type { TaskCall } from '../shared/task-activity';

afterEach(cleanup);

it('keeps the waiting area unchanged across short command invocations', () => {
  const command: TaskCall = { id: 'cli', sender: '@dev:local', run: 'one',
    tool: 'execute_command', start: 1, status: 'running' };
  const view = render(<DevelopmentFeed calls={[]} now={1} />);
  const waiting = view.container.innerHTML;
  view.rerender(<DevelopmentFeed calls={[command, { ...command, id: 'other' }]} now={2} />);
  expect(view.container.innerHTML).toBe(waiting);
  view.rerender(<DevelopmentFeed calls={[{ ...command, status: 'succeeded', finish: 3 }]} now={4} />);
  expect(view.container.innerHTML).toBe(waiting);
});

it('filters the timeline by checkout and stops animating stale writes', () => {
  const edit: TaskCall = {
    id: 'a', sender: '@alice:local', tool: 'edit_file', status: 'running', run: 'r', start: 100,
    file: { path: 'auth.ts', workspace: 'web', branch: 'feat/login' },
  };
  const calls: TaskCall[] = [edit, { ...edit, id: 'b', status: 'failed', finish: 110,
    file: { path: 'test.ts', workspace: 'qa', branch: 'test/login' } }];
  const view = render(<DevelopmentFeed calls={calls} now={120} />);
  expect(screen.getByText('工作区')).toBeTruthy();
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

it('keeps one pane per agent and counts concurrent agents separately from targets', () => {
  const first: TaskCall = { id: 'x', sender: '@a:local', run: 'r', tool: 'write',
    start: 10, status: 'running', file: { path: 'core/a', workspace: 'app', branch: 'feat' } };
  const second = { ...first, id: 'y', sender: '@b:local', file: { ...first.file!, path: 'ui/b' } };
  const view = render(<DevelopmentFeed calls={[first, second]} now={15} />);
  expect(screen.getByText('2 位 Agent 并行编辑')).toBeTruthy();
  expect(screen.getAllByRole('status')).toHaveLength(2);
  view.rerender(<DevelopmentFeed calls={[{ ...first, status: 'succeeded', finish: 18 }, second]} now={20} />);
  expect(screen.queryByText(/并行编辑/)).toBeNull();
  expect(screen.getAllByRole('status').map(el => el.textContent).sort()).toEqual(['已保存', '正在编辑'].sort());
  fireEvent.click(screen.getByRole('button', { name: 'a' }));
  expect(screen.getAllByRole('status')).toHaveLength(1);
  fireEvent.click(screen.getByText('恢复跟随'));
  expect(screen.getAllByRole('status')).toHaveLength(2);
});

it('shows live peers across branches until the viewer filters a checkout', () => {
  const first: TaskCall = { id: 'a', sender: '@dev:local', run: 'r', tool: 'edit',
    start: 10, status: 'running', file: { path: 'index', workspace: 'web', branch: 'feat/web' } };
  const second = { ...first, id: 'b', sender: '@api:local', file: { path: 'index', workspace: 'api', branch: 'feat/api' } };
  render(<DevelopmentFeed calls={[first, second]} now={15} />);
  expect(screen.getAllByRole('status')).toHaveLength(2);
  const picker = screen.getByRole('combobox') as HTMLSelectElement;
  fireEvent.change(picker, { target: { value: picker.options[1].value } });
  expect(screen.getAllByRole('status')).toHaveLength(1);
  expect(screen.queryByText(/并行编辑/)).toBeNull();
});

it('orders the activity log by displayed time and excludes submission-only events', () => {
  const base: TaskCall = { id: 'a', sender: '@dev:test', tool: 'edit_file', run: 'r', start: 10, status: 'succeeded' };
  const { container } = render(<DevelopmentFeed now={100} calls={[
    { ...base, file: { path: 'last.go' }, finish: 80 },
    { ...base, id: 'b', file: { path: 'first.go' }, finish: 20 },
    { ...base, id: 'c', submission: { taskId: 'qa', paths: ['report.md'] } },
    { ...base, id: 'd', file: { path: 'middle.go' }, finish: 50 },
  ]} />);
  expect(Array.from(container.querySelectorAll('time'), t => t.parentElement?.querySelector('code')?.textContent))
    .toEqual(['last.go', 'middle.go', 'first.go']);
  expect(screen.queryByText('report.md')).toBeNull();
});

it('only offers reported branches, keeping unbound edits in the unfiltered timeline', () => {
  const one: TaskCall = { id: '1', sender: '@qa:test', run: 'r', tool: 'edit', status: 'running', start: 1, file: { path: 'a' } };
  const two = { ...one, id: '2', file: { path: 'b', workspace: 'workspace' } };
  const view = render(<DevelopmentFeed calls={[one, two]} now={2} />);
  expect(screen.queryByRole('combobox')).toBeNull();
  const dev = { ...one, id: '3', file: { path: 'c', workspace: 'core', branch: 'fix/x' } };
  view.rerender(<DevelopmentFeed calls={[one, two, dev]} now={2} />);
  expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['自动跟随全部分支', 'core / fix/x']);
  expect(view.container.querySelectorAll('time')).toHaveLength(3);
});
