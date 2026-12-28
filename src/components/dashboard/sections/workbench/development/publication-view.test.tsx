import { diffRows } from './unified-diff';
import { act, fireEvent, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PublicationView } from './publication-view';
import { publication } from './publication';

const file = { path: 'src/foo.ts', additions: 3, deletions: 1 };
const repo = { repo: 'org/web', branch: 'feat/test', base: 'main', head: 'abcdef0',
  status: 'draft', url: 'https://github.com/org/web/pull/23', files: [file] };
const data = { version: 1, taskId: 'task-1', repositories: [repo] };
const view = (hasEdits = false) => <PublicationView team='a+b' taskId='task-1'>
  {hasEdits ? '正在编辑' : '等待文件编辑事件'}
</PublicationView>;

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('uses the dashboard prefix and allows switching back to real edits', async () => {
  vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '/dashboard');
  const request = vi.fn().mockResolvedValue(Response.json(data));
  vi.stubGlobal('fetch', request);
  render(view(true));
  expect(await screen.findByText('foo.ts')).toBeTruthy();
  const url = new URL(request.mock.calls[0][0], 'https://example.org');
  expect(url.pathname).toBe('/dashboard/api/agentteams/collaboration-files/');
  expect(url.searchParams.get('team')).toBe('a+b');
  expect(url.searchParams.get('key')).toBe('development/task-1.json');
  expect(screen.getByText(/org\/web · 草稿/)).toBeTruthy();
  expect(screen.getByText(/文件变更 · 1/)).toBeTruthy();
  expect(screen.getAllByLabelText('新增 3 行，删除 1 行')).toHaveLength(2);
  expect(screen.getByRole('link').getAttribute('href')).toBe(repo.url);
  fireEvent.click(screen.getByText('编辑动态'));
  expect(screen.queryByText('foo.ts')).toBeNull();
  expect(screen.getByText('正在编辑')).toBeTruthy();
});

it.each([new Response(null, { status: 404 }), new Response('{'), Response.json({ ...data, version: 2 })])(
  'keeps the original fallback for missing or invalid data', async response => {
    const request = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', request);
    render(view());
    await waitFor(() => expect(request).toHaveBeenCalledOnce());
    expect(screen.getByText('等待文件编辑事件')).toBeTruthy();
  });

it('checks identity, refs, links and file statistics', () => {
  expect(publication({ ...data, taskId: 'other' }, data.taskId)).toBeNull();
  expect(publication({ ...data, version: 2 }, data.taskId)).toBeNull();
  const parse = (fields: object) => publication({ ...data, repositories: [{ ...repo, ...fields }] }, data.taskId);
  expect(parse({ base: 'release/1.3' })).toHaveLength(1);
  expect(parse({ status: 'candidate', url: undefined })).toHaveLength(1);
  for (const fields of [{ repo: '../web' }, { status: 'merged' }, { base: '..' }, { head: '' },
    { branch: '../test' }, { url: 'javascript:alert(1)' }, { url: 'https://github.com/org/api/pull/23' },
    { files: [file, file] }, { files: [] }]) expect(parse(fields)).toBeNull();
  for (const change of [{ path: '../file' }, { path: '/file' }, { path: 'a\\b' },
    { additions: -1 }, { deletions: 0.5 }, { additions: Number.MAX_SAFE_INTEGER + 1 }]) {
    expect(parse({ files: [{ ...file, ...change }] })).toBeNull();
  }
});

it('summarizes repositories and shows branches in the plan sidebar', async () => {
  const branchHost = document.createElement('div');
  const api = { ...repo, repo: 'org/api', status: 'candidate', branch: 'fix/api', url: undefined,
    files: [file, { ...file, path: 'README.md' }] };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ...data, repositories: [repo, api] })));
  const page = render(<PublicationView team='a' taskId='task-1' branchHost={branchHost}>
    等待文件编辑事件
  </PublicationView>);
  expect(await screen.findByText('2 个仓库 · 3 个文件')).toBeTruthy();
  expect(screen.getByText('来自团队文件的分支快照')).toBeTruthy();
  expect(screen.getByRole('link', { name: /PR #23/ })).toBeTruthy();
  fireEvent.change(screen.getByRole('combobox'), { target: { value: JSON.stringify([api.repo, api.branch]) } });
  expect(screen.getByText('README.md')).toBeTruthy();
  expect(screen.queryByRole('link')).toBeNull();
  for (const value of [repo.repo, repo.branch, api.repo, api.branch]) expect(branchHost.textContent).toContain(value);
  page.rerender(view(true));
  expect(branchHost.textContent).toBe('');
});

it('serializes refreshes and ignores late results after switching tasks', async () => {
  vi.useFakeTimers();
  let finish!: (_response: Response) => void;
  const slow = new Promise<Response>(resolve => { finish = resolve; });
  const request = vi.fn().mockResolvedValueOnce(Response.json(data)).mockReturnValueOnce(slow)
    .mockResolvedValueOnce(new Response(null, { status: 404 }));
  vi.stubGlobal('fetch', request);
  const page = render(view());
  const tick = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
  await tick(0);
  expect(screen.getByText('foo.ts')).toBeTruthy();
  await tick(29_999);
  expect(request).toHaveBeenCalledOnce();
  await tick(1);
  expect(request).toHaveBeenCalledTimes(2);
  await tick(60_000);
  expect(request).toHaveBeenCalledTimes(2);
  page.rerender(<PublicationView team='a+b' taskId='task-2'>等待文件编辑事件</PublicationView>);
  expect(request.mock.calls[1][1].signal.aborted).toBe(true);
  finish(Response.json(data));
  await tick(60_000);
  expect(screen.getByText('等待文件编辑事件')).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(3);
});

const diff = [
  'diff --git a/b.ts b/b.ts', '--- a/b.ts', '+++ b/b.ts', '@@ -2,2 +4,2 @@',
  ' same', '-old', '+<img src=x>', '\\ No newline at end of file', '@@ -9,0 +12 @@', '+++value',
].join('\n');

it('counts both sides across hunks, excluding headers and no-newline markers', () => {
  expect(diffRows(diff).map(row => [row.oldLine, row.newLine])).toEqual([
    ...Array(4).fill([undefined, undefined]), [2, 4], [3, undefined], [undefined, 5],
    [undefined, undefined], [undefined, undefined], [undefined, 12],
  ]);
});

it('opens local changes even with patch activity, renders source as text and preserves selection', async () => {
  const local = { ...repo, status: 'local', baseSha: 'a'.repeat(40), head: 'b'.repeat(40),
    url: undefined, files: [file, { path: 'b.ts', additions: 2, deletions: 1, patchName: 'dev.patch', diff }] };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ...data, repositories: [local] })));
  render(<PublicationView team="team" taskId="task-1">正在编辑 · 交付 dev.patch</PublicationView>);
  expect(await screen.findByText('来源 main @aaaaaaaa → feat/test @bbbbbbbb')).toBeTruthy();
  expect(screen.getByText(/本地分支/)).toBeTruthy();
  fireEvent.click(screen.getByTitle('b.ts'));
  expect(screen.getByText(/交付补丁 dev.patch/)).toBeTruthy();
  expect(screen.getByText('+<img src=x>').parentElement?.dataset.kind).toBe('added');
  expect(screen.getByText('-old').parentElement?.dataset.kind).toBe('removed');
  expect(screen.queryByRole('img')).toBeNull();
  fireEvent.click(screen.getByText('编辑动态'));
  expect(screen.getByText('正在编辑 · 交付 dev.patch')).toBeTruthy();
  fireEvent.click(screen.getByText('文件变更'));
  expect(screen.getByText('+++value')).toBeTruthy();
});

it('rejects invalid extended metadata', () => {
  for (const fields of [{ baseSha: 'abc' }, { patchName: '../test.patch' },
    { files: [{ ...file, diff: 1 }] }, { files: [{ ...file, diff: '<html>' }] },
    { files: [{ ...file, patchName: '/tmp/bad' }] }]) {
    expect(publication({ ...data, repositories: [{ ...repo, ...fields }] }, data.taskId)).toBeNull();
  }
});

it('picks up an empty registered branch after the workflow opens and then shows the first change', async () => {
  vi.useFakeTimers();
  const initial = { ...repo, executionId: 'exec-1', worker: 'dev', baseSha: 'a'.repeat(40),
    head: 'a'.repeat(40), files: [], status: 'local' };
  const request = vi.fn().mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(Response.json({ ...data, repositories: [initial] }))
    .mockResolvedValueOnce(Response.json({ ...data, repositories: [{ ...initial, files: [file], dirty: true }] }));
  vi.stubGlobal('fetch', request);
  render(<PublicationView team="a+b" taskId="task-1" plan={[]}>编辑动态内容</PublicationView>);
  const tick = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
  await tick(0);
  expect(screen.getByText('等待分支上报')).toBeTruthy();
  await tick(30_000);
  expect(screen.getByText('分支已登记，暂无文件变更')).toBeTruthy();
  await tick(30_000);
  expect(screen.getByText('foo.ts')).toBeTruthy();
  expect(screen.getByText('dev · 含未提交变更')).toBeTruthy();
});
