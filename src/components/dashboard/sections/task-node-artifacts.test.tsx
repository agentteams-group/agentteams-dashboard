import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { BoardTask } from '@/hooks/use-task-board';
import { TaskNodeArtifacts } from './task-node-artifacts';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

vi.mock('./chat/save-to-human-files', () => ({ SaveTaskFile: () => null }));
vi.mock('@/components/dashboard/document-preview', () => ({
  DocumentPreview: function DocumentStub({ url, filename }: { url: string; filename: string }) {
    const [page, setPage] = useState(1);
    return <section aria-label={`${filename} 分页预览`}>
      <span>{url}</span>
      <button onClick={() => setPage(page + 1)}>下一页</button>
      <span>{`第 ${page} 页`}</span>
    </section>;
  },
}));

const task: BoardTask = {
  runId: 'node-1', title: '生成报告', status: 'completed', assignedTo: '', roomId: '', dependsOn: [],
  createdAt: 0, outcome: null, source: 'api', teamId: 'demo',
};

function renderFiles(files: Record<string, string>) {
  const fetch = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://dashboard.test');
    const name = url.searchParams.get('name');
    return Response.json(name
      ? { text: files[name], truncated: false }
      : { files: Object.keys(files).map(name => ({ name, version: 'v1' })) });
  });
  vi.stubGlobal('fetch', fetch);
  render(<QueryClientProvider client={new QueryClient()}>
    <TaskNodeArtifacts task={task} nodes={[task]} scope={task.runId} onScope={vi.fn()} />
  </QueryClientProvider>);
  return fetch;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('waits for confirmation per flagged file, including older text previews', async () => {
  const read = vi.fn(async (input: string) => {
    const name = new URL(input, 'http://dashboard.test').searchParams.get('name');
    return Response.json(name
      ? { text: `# 内容 ${name}`, sensitive: true, truncated: false }
      : { files: [{ name: 'a.md', version: 'v1', sensitive: true }, { name: 'b.md', version: 'v2' }] });
  });
  vi.stubGlobal('fetch', read);
  render(<QueryClientProvider client={new QueryClient()}>
    <TaskNodeArtifacts task={task} nodes={[task]} scope={task.runId} onScope={vi.fn()} />
  </QueryClientProvider>);
  const confirm = await screen.findByRole('button', { name: '确认查看' });
  expect(read).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('link', { name: '下载' })).toBeNull();
  fireEvent.click(confirm);
  expect(await screen.findByRole('heading', { name: '内容 a.md' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'b.md' }));
  expect(await screen.findByRole('button', { name: '确认查看' })).toBeVisible();
  expect(screen.queryByText('内容 b.md')).toBeNull();
});

it('renders Markdown by default and switches to the unchanged source', async () => {
  renderFiles({ '报告.md': '# 验收报告' });
  await screen.findByRole('heading', { name: '报告.md' });
  const preview = within(screen.getByRole('region', { name: '文件预览' }));
  expect(await preview.findByRole('heading', { name: '验收报告' })).toBeVisible();
  fireEvent.mouseDown(preview.getByRole('tab', { name: '源码' }), { button: 0 });
  expect(preview.getByText('# 验收报告')).toBeVisible();
});

it('uses a sandboxed HTML frame and expands without changing the selected file', async () => {
  const fetch = renderFiles({ 'index.html': '<h1>Hello</h1>', 'data.json': '{"key":1}' });
  await screen.findByRole('heading', { name: 'index.html' });
  const preview = within(screen.getByRole('region', { name: '文件预览' }));
  const panel = await preview.findByRole('tabpanel', { name: '预览' });
  const frame = panel.querySelector('iframe[title="index.html"]');
  expect(frame).toHaveAttribute('sandbox', '');
  expect(frame).toHaveAttribute('srcdoc', '<h1>Hello</h1>');
  fireEvent.click(preview.getByRole('button', { name: '放大预览' }));
  expect(preview.getByRole('button', { name: '还原预览' })).toHaveAttribute('aria-expanded', 'true');
  expect(screen.queryByRole('region', { name: '节点产物' })).not.toBeInTheDocument();
  expect(panel.querySelector('iframe[title="index.html"]')).toBe(frame);
  fireEvent.click(preview.getByRole('button', { name: '还原预览' }));
  fireEvent.click(screen.getByRole('button', { name: 'data.json' }));
  const jsonPreview = within(screen.getByRole('region', { name: '文件预览' }));
  expect(await jsonPreview.findByText('"key": 1')).toBeVisible();
  fireEvent.mouseDown(jsonPreview.getByRole('tab', { name: '源码' }), { button: 0 });
  expect(jsonPreview.getByText('{"key":1}')).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(3);
});

it.each(['slides.pptx', 'report.pdf'])('uses the shared paginated preview for %s and keeps its page when expanding', async (filename) => {
  const fetch = renderFiles({ [filename]: '' });
  await screen.findByRole('heading', { name: filename });
  const preview = within(screen.getByRole('region', { name: '文件预览' }));
  const pages = within(preview.getByRole('region', { name: `${filename} 分页预览` }));
  expect(pages.getByText(`${basePath}/api/agentteams/tasks/node-1/files/?team=demo&name=${filename}&version=v1`)).toBeVisible();
  expect(preview.queryByRole('tab', { name: '源码' })).not.toBeInTheDocument();
  fireEvent.click(pages.getByRole('button', { name: '下一页' }));
  fireEvent.click(preview.getByRole('button', { name: '放大预览' }));
  expect(preview.getByText('第 2 页')).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('shows outputs from all nodes in the room and opens only the chosen version on demand', async () => {
  const read = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://dashboard.test');
    expect(url.searchParams.get('team')).toBe('demo');
    return Response.json({ files: url.pathname.includes('/node-2/')
      ? [{ name: 'input.jpg', kind: 'input' }, { name: 'deliverable.mp4', version: 'v2', artifactId: 'delivery' }]
      : [{ name: 'result.md', version: 'v1' }] });
  });
  vi.stubGlobal('fetch', read);
  render(<QueryClientProvider client={new QueryClient()}>
    <TaskNodeArtifacts compact task={task} nodes={[task, { ...task, runId: 'node-2', title: '制作' }]} scope={null} onScope={vi.fn()} />
  </QueryClientProvider>);
  expect(await screen.findByText('2 个文件')).toBeVisible();
  expect(screen.getByText('result.md')).toBeVisible();
  expect(screen.queryByText('input.jpg')).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(read).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByText('deliverable.mp4'));
  const dialog = await screen.findByRole('dialog');
  const url = `${basePath}/api/agentteams/tasks/node-2/files/?team=demo&artifactId=delivery&version=v2`;
  expect(within(dialog).getByRole('link', { name: '下载' })).toHaveAttribute('href', url);
  expect(dialog.querySelector('video')).toHaveAttribute('src', url);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
});
