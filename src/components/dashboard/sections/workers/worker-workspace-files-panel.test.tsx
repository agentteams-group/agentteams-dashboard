import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { WorkerWorkspaceFilesPanel } from './worker-workspace-files-panel';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('WorkerWorkspaceFilesPanel', () => {
  it('loads workspace files under the configured base path', async () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '/dashboard');
    const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes('/tree')
        ? json(200, { entries: [{ kind: 'file', name: 'My notes.md', path: 'My notes.md' }] })
        : json(200, { content: 'hello' }),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<WorkerWorkspaceFilesPanel workerName="worker one" />);
    fireEvent.click(await screen.findByRole('button', { name: 'My notes.md' }));
    expect(fetchMock).toHaveBeenCalledWith(
      '/dashboard/api/agentteams/workers/worker%20one/workspace-files/tree/?path=',
      { cache: 'no-store' },
    );
    expect(screen.getByRole('link', { name: '下载' })).toHaveAttribute(
      'href',
      '/dashboard/api/agentteams/workers/worker%20one/workspace-files/file-content/?path=My%20notes.md&raw=1',
    );
  });
  it('degrades to 不支持 on 404 / 403', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(403, { error: 'forbidden' })));
    render(<WorkerWorkspaceFilesPanel workerName="w1" />);
    expect(await screen.findByText(/暂不支持工作区文件/)).toBeInTheDocument();
  });

  it('lists files and saves text edits', async () => {
    const calls: Array<{ url: string; method: string }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      calls.push({ url, method });
      if (url.includes('/tree')) {
        return json(200, {
          entries: [
            { kind: 'file', name: 'MEMORY.md', path: 'MEMORY.md', size: 5, preview_kind: 'markdown' },
          ],
        });
      }
      if (method === 'GET' && url.includes('/file-content')) {
        return json(200, { content: 'hello', etag: 'e1', preview_kind: 'markdown' });
      }
      if (method === 'PUT') {
        return json(200, { etag: 'e2', path: 'MEMORY.md', size: 5 });
      }
      return json(404, {});
    }));

    render(<WorkerWorkspaceFilesPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: /MEMORY\.md/ }));
    const editor = await screen.findByLabelText('编辑 MEMORY.md');
    fireEvent.change(editor, { target: { value: 'hello world' } });
    fireEvent.click(screen.getByRole('button', { name: /保存/ }));

    expect(await screen.findByText('已保存')).toBeInTheDocument();
    const put = calls.find((call) => call.method === 'PUT');
    expect(put?.url).toContain('/file-content/?path=MEMORY.md');
  });

  it('keeps top-level workspace files read-only with no save affordance', async () => {
    const calls: Array<{ url: string; method: string }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      calls.push({ url, method });
      if (url.includes('/tree')) {
        return json(200, {
          entries: [
            { kind: 'file', name: 'SOUL.md', path: 'SOUL.md', size: 5, preview_kind: 'markdown' },
          ],
        });
      }
      if (method === 'GET' && url.includes('/file-content')) {
        return json(200, { content: 'soul', etag: 'e1', preview_kind: 'markdown' });
      }
      return json(404, {});
    }));

    render(<WorkerWorkspaceFilesPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: /SOUL\.md/ }));
    const preview = await screen.findByLabelText('预览 SOUL.md');

    expect(preview).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: /保存/ })).not.toBeInTheDocument();
    expect(screen.getByText(/该路径不在知识库可写范围/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '下载' })).toBeInTheDocument();
    expect(calls.some((call) => call.method === 'PUT')).toBe(false);
  });

  it('degrades to read-only when PUT returns 404', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.includes('/tree')) {
        return json(200, { entries: [{ kind: 'file', name: 'MEMORY.md', path: 'MEMORY.md', preview_kind: 'markdown' }] });
      }
      if (method === 'GET') return json(200, { content: 'hello', etag: 'e1' });
      return json(404, { error: 'not found' });
    }));

    render(<WorkerWorkspaceFilesPanel workerName="w1" />);
    fireEvent.click(await screen.findByRole('button', { name: /MEMORY\.md/ }));
    const editor = await screen.findByLabelText('编辑 MEMORY.md');
    fireEvent.change(editor, { target: { value: 'changed' } });
    fireEvent.click(screen.getByRole('button', { name: /保存/ }));
    expect(await screen.findByText(/暂不支持在线编辑/)).toBeInTheDocument();
  });
});
