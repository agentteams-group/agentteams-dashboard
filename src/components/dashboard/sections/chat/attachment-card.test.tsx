import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render as renderComponent, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { parseTaskFileWarning } from '@/lib/a2ui/parser';
import { AttachmentCard } from './attachment-card';
import { AttachmentPreviewContext } from './attachment-preview';

vi.mock('@/lib/matrix-store', () => ({
  useMatrixStore: () => ({ homeserver: 'https://hs.test' }),
}));

vi.mock('@/components/dashboard/document-preview', () => ({
  DocumentPreview: ({ filename }: { filename: string }) => <div>分页预览 {filename}</div>,
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

function render(ui: React.ReactElement) {
  return renderComponent(ui, {
    wrapper: ({ children }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>,
  });
}

function makePayload(overrides: Partial<{ url: string; filename: string; mimetype: string }> = {}) {
  return {
    url: 'mxc://example.com/abc123',
    filename: 'full-reply.txt',
    mimetype: 'text/plain',
    ...overrides,
  };
}

describe('AttachmentCard', () => {
  it('groups task WAV metadata, playback and download and retains sensitive confirmation', () => {
    const file = { referenceOnly: true, kind: 'output', team: 'music', taskId: 'exec-1',
      name: 'v05.WAV', size: 46080044, version: 'a'.repeat(64), sha256: 'a'.repeat(64), artifactId: 'b'.repeat(64) };
    const view = render(<AttachmentCard payload={parseTaskFileWarning(file)!} />);
    expect(screen.getByText('WAV · 43.9 MB')).toBeInTheDocument();
    const player = screen.getByLabelText('播放 v05.WAV');
    expect(player).not.toBeVisible();
    expect(screen.getByLabelText('下载 v05.WAV').getAttribute('href')).toEqual(player.getAttribute('src'));
    fireEvent.loadedMetadata(player);
    expect(player).toBeVisible();
    fireEvent.error(player);
    expect(screen.getByRole('alert')).toHaveTextContent('试听失败');
    view.unmount();
    render(<AttachmentCard payload={parseTaskFileWarning({ ...file, sensitive: true })!} />);
    expect(screen.queryByLabelText('试听 v05.WAV')).toBeNull();
    expect(screen.getByText('确认下载')).toBeInTheDocument();
  });
  it.each([true, false])('plays MP3 file messages inline without preloading (chat=%s)', chat => {
    render(<AttachmentCard chat={chat} payload={makePayload({ filename: 'mix.MP3', mimetype: 'application/octet-stream' })} />);
    const audio = screen.getByLabelText('播放 mix.MP3');
    expect(audio).toHaveAttribute('controls');
    expect(audio).toHaveAttribute('preload', 'none');
    expect(audio.getAttribute('src')).toContain('abc123');
  });
  it('keeps my saved HTML compact and opens the preview only on click', () => {
    const open = vi.fn();
    const payload = { ...makePayload({ filename: '控制台.html', mimetype: 'text/html' }), size: 3200000 };
    render(<AttachmentPreviewContext.Provider value={open}>
      <AttachmentCard chat outgoing payload={payload} />
    </AttachmentPreviewContext.Provider>);
    const card = screen.getByRole('button', { name: '查看 控制台.html' });
    expect(card.closest('[data-outgoing-file]')).toHaveClass('ml-auto');
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(card);
    expect(open).toHaveBeenCalledWith(expect.objectContaining(payload));
  });
  it.each(['ppt', 'pptx', 'pdf'])('keeps a long %s filename available with its chat preview and download', extension => {
    const open = vi.fn();
    const filename = '项目周报'.repeat(22) + '.' + extension;
    render(<AttachmentPreviewContext.Provider value={open}>
      <AttachmentCard chat payload={makePayload({ filename, mimetype: 'application/octet-stream' })} />
    </AttachmentPreviewContext.Provider>);
    expect(screen.getByTitle(filename)).toHaveClass('line-clamp-2');
    fireEvent.click(screen.getByRole('button', { name: '查看 ' + filename }));
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ filename }));
    fireEvent.click(screen.getByLabelText('文件操作'));
    expect(screen.getByLabelText('下载 ' + filename)).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByLabelText('下载 ' + filename)).toBeNull();
  });

  it('offers a confirmed task download bound to the flagged file version without fetching it', () => {
    const read = vi.fn();
    vi.stubGlobal('fetch', read);
    const taskFile = { team: 'alpha', taskId: 't1', artifactId: 'a'.repeat(64), version: 'b'.repeat(64) };
    render(<AttachmentCard payload={{ ...makePayload(), taskFile }} />);
    expect(screen.getByText(/可能含有敏感信息/)).toBeVisible();
    expect(screen.getByRole('link', { name: '确认下载' })).toHaveAttribute('href',
      `/api/agentteams/tasks/t1/files/?team=alpha&artifactId=${taskFile.artifactId}&version=${taskFile.version}`);
    expect(screen.queryByRole('button', { name: /保存|查看/ })).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });

  it.each(['pdf', 'pptx', 'ppt'])('opens a %s file through the existing room preview', (extension) => {
    const open = vi.fn();
    render(<AttachmentPreviewContext.Provider value={open}><AttachmentCard payload={makePayload({ filename: `report.${extension}`, mimetype: 'application/octet-stream' })} compact /></AttachmentPreviewContext.Provider>);
    fireEvent.click(screen.getByRole('button', { name: `查看 report.${extension}` }));
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ filename: `report.${extension}` }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('uses the document renderer in the standalone preview without a text fetch', async () => {
    const read = vi.fn();
    vi.stubGlobal('fetch', read);
    render(<AttachmentCard payload={makePayload({ filename: 'report.pdf', mimetype: 'application/pdf' })} />);
    fireEvent.click(screen.getByRole('button', { name: '查看 report.pdf' }));
    expect(await screen.findByText('分页预览 report.pdf')).toBeInTheDocument();
    expect(read).not.toHaveBeenCalled();
  });
  it('renders filename, friendly type and download link', () => {
    render(<AttachmentCard payload={makePayload()} />);

    expect(screen.getByText('full-reply.txt')).toBeInTheDocument();
    expect(screen.getByText('文本')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '保存到我的文件' })).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /下载/ });
    // Media is proxied through the Next.js API (browsers cannot reach the
    // homeserver directly); ?download=true forces Content-Disposition.
    expect(link).toHaveAttribute(
      'href',
      '/api/matrix/media/v3/download/example.com/abc123/?homeserver=https%3A%2F%2Fhs.test&download=true'
    );
  });

  it('renders an http url as the download link directly', () => {
    render(<AttachmentCard payload={makePayload({ url: 'https://cdn.test/full.txt' })} />);

    const link = screen.getByRole('link', { name: /下载/ });
    expect(link).toHaveAttribute('href', 'https://cdn.test/full.txt?download=true');
  });

  it('shows no download link for an unusable url', () => {
    render(<AttachmentCard payload={makePayload({ url: 'not-a-matrix-uri' })} />);

    expect(screen.queryByRole('link', { name: /下载/ })).toBeNull();
  });

  it('opens the room preview from a compact attachment', () => {
    const open = vi.fn();
    render(<AttachmentPreviewContext.Provider value={open}><AttachmentCard payload={makePayload()} compact /></AttachmentPreviewContext.Provider>);
    expect(screen.getByText('full-reply.txt')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /下载/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '保存到我的文件' })).toHaveAttribute('title', '添加到个人文件区');
    fireEvent.click(screen.getByRole('button', { name: '查看 full-reply.txt' }));
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ filename: 'full-reply.txt' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('renders Markdown returned with a binary MIME type as headings and tables', async () => {
    const read = vi.fn().mockResolvedValue(new Response('# 项目计划\n\n| 名称 | 状态 |\n|---|---|\n| 验收 | 完成 |'));
    vi.stubGlobal('fetch', read);
    render(<AttachmentCard payload={makePayload({ filename: 'plan.md', mimetype: 'application/octet-stream' })} />);
    expect(read).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '查看 plan.md' }));
    expect(await screen.findByRole('heading', { name: '项目计划' })).toBeInTheDocument();
    expect(screen.getByRole('table')).toHaveTextContent('完成');
  });

  it('shows authenticated screenshots inside the report preview without separate file cards', async () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '/agentteams');
    const source = '/api/agentteams/tasks/exec-test/files?team=own&artifactId=image&version=frozen';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(`# 测试报告\n\n![桌面功能界面](${source})`)));
    render(<AttachmentCard payload={makePayload({ filename: 'test-report.md', mimetype: 'text/markdown' })} />);
    fireEvent.click(screen.getByRole('button', { name: '查看 test-report.md' }));
    expect(await screen.findByRole('img', { name: '桌面功能界面' })).toHaveAttribute('src',
      '/agentteams/api/agentteams/tasks/exec-test/files/?team=own&artifactId=image&version=frozen');
    expect(screen.queryByRole('button', { name: '查看 desktop.png' })).toBeNull();
  });

  it('bounds text preview size', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('x'.repeat(530 * 1024))));
    render(<AttachmentCard payload={makePayload()} />);
    fireEvent.click(screen.getByRole('button', { name: '查看 full-reply.txt' }));
    expect(await screen.findByText(/内容已截断/)).toBeInTheDocument();
  });

  it('shows a retryable error when the preview download fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
    render(<AttachmentCard payload={makePayload()} />);
    fireEvent.click(screen.getByRole('button', { name: '查看 full-reply.txt' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('预览加载失败');
    expect(screen.getByRole('button', { name: '重试' })).toBeEnabled();
  });

  it('renders an HTML attachment in a script-free sandbox after clicking View', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html><body><h1>Hello</h1></body></html>')));
    render(<AttachmentCard payload={makePayload({ filename: 'index.html', mimetype: 'application/octet-stream' })} />);
    expect(document.querySelector('iframe')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '查看 index.html' }));
    const frame = await waitFor(() => {
      const iframe = document.querySelector('iframe[title="index.html"]');
      expect(iframe).not.toBeNull();
      return iframe!;
    });
    expect(frame).toHaveAttribute('sandbox', '');
    expect(frame.getAttribute('srcdoc')).toContain('<h1>Hello</h1>');
    fireEvent.click(screen.getByRole('button', { name: '关闭文件预览' }));
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('only offers download for binary formats without a preview renderer', () => {
    render(<AttachmentCard payload={makePayload({ filename: 'backup.zip', mimetype: 'application/zip' })} />);
    expect(screen.queryByRole('button', { name: /查看/ })).toBeNull();
    expect(screen.getByText('压缩包')).toBeInTheDocument();
  });
});
