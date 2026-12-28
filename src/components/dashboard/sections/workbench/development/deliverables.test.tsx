import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { BoardTask } from '@/hooks/use-task-board';
import { afterEach, expect, it, vi } from 'vitest';
import { Deliverables, documentCategory } from './deliverables';

it('groups design, plan, test and acceptance documents without counting source patches', () => {
  expect(documentCategory('docs/技术方案设计文档.md')).toBe('技术方案设计文档');
  expect(documentCategory('test-plan.xlsx')).toBe('测试计划');
  expect(documentCategory('集成测试报告.pdf')).toBe('测试报告');
  expect(documentCategory('acceptance_report.docx')).toBe('验收报告');
  expect(documentCategory('test-plan.patch')).toBeUndefined();
  expect(documentCategory('test-report.ts')).toBeUndefined();
});

vi.mock('../../chat/save-to-human-files', () => ({ SaveTaskFile: () => null }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('previews a versioned node output and a team document on demand with separate downloads', async () => {
  const request = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://dashboard.test');
    if (url.searchParams.get('prefix')) return Response.json({ objects: [
      { key: 'development/main/测试报告.md', size: 6 }, { key: 'development/other/外部.md' },
    ] });
    if (url.searchParams.get('key')) return new Response('# team', { headers: { 'Content-Length': '6' } });
    if (url.searchParams.get('view')) return Response.json({ text: '# node', truncated: false });
    return Response.json({ files: ['技术方案.md','repo.bundle','私密.md'].map(name => ({
      name, artifactId: 'id-'+name, version: 'v2', sensitive: name === '私密.md', kind: 'output',
    })) });
  });
  vi.stubGlobal('fetch', request);
  const task = { runId: 'child', assignedTo: 'qa', teamId: 'dev', status: 'completed' } as BoardTask;
  render(<QueryClientProvider client={new QueryClient()}><Deliverables team="dev" taskId="main" plan={[task]} repos={[]} /></QueryClientProvider>);
  const node = await screen.findByRole('button', { name: '技术方案.md' });
  await screen.findByRole('button', { name: '测试报告.md' });
  expect(request).toHaveBeenCalledTimes(2);
  expect(screen.queryByText('私密.md')).toBeNull();
  expect(screen.queryByText('外部.md')).toBeNull();
  expect(screen.queryByRole('button', { name: 'repo.bundle' })).toBeNull();
  expect(screen.getByRole('link', { name: '下载 repo.bundle' }).getAttribute('download')).toBe('repo.bundle');
  fireEvent.click(node);
  const dialog = within(await screen.findByRole('dialog'));
  expect(await dialog.findByRole('heading', { name: 'node' })).toBeTruthy();
  const params = new URL(request.mock.calls[2][0], 'http://localhost').searchParams;
  expect(Object.fromEntries(params)).toMatchObject({team:'dev', artifactId:'id-技术方案.md', version:'v2', view:'text'});
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '测试报告.md' }));
  expect(await screen.findByRole('heading', { name: 'team' })).toBeTruthy();
});
