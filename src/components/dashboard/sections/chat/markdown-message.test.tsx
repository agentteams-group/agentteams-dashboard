import { describe, expect, it, vi, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render as renderUI, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom/vitest';
import { ProgressiveMarkdownMessage } from './progressive-markdown-message';
import { MarkdownMessage } from './markdown-message';
import { AttachmentTeamsContext } from './save-to-human-files';
import { useMatrixStore } from '@/lib/matrix-store';
import type { TeamResponse } from '@/lib/agentteams-api';

function render(ui: Parameters<typeof renderUI>[0]) {
  const client = new QueryClient();
  return renderUI(ui, { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
}

vi.mock('./mermaid-renderer', () => ({
  MermaidRenderer: () => null,
}));

it('renders a stage change as one line break inside the same paragraph', () => {
  const { container } = render(<MarkdownMessage content={'已校验  \n正在创建 `music-team`'} />);
  expect(container.querySelectorAll('p')).toHaveLength(1);
  expect(container.querySelectorAll('p > br')).toHaveLength(1);
  expect(container.querySelector('code')).toHaveTextContent('music-team');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('MarkdownMessage', () => {
  it('preserves a partial selection below a table when the conversation rerenders', () => {
    const content = '| 无关内容 |\n| --- |\n| 上文 |\n\n前缀 **需要复制** 的文字 后缀';
    const { rerender } = render(<MarkdownMessage content={content} />);
    const start = screen.getByText('需要复制').firstChild!;
    const end = start.parentElement!.nextSibling!;
    const selection = window.getSelection()!;
    selection.setBaseAndExtent(start, 0, end, 4);
    expect(selection.toString()).toBe('需要复制 的文字');

    rerender(<MarkdownMessage content={content} memberMap={{}} />);
    expect(selection.toString()).toBe('需要复制 的文字');
  });

  it('keeps expanded instructions open when the conversation rerenders', () => {
    const content = '<details>\n<summary>查看步骤</summary>\n\n- 第一步\n\n</details>';
    const { container, rerender } = render(<MarkdownMessage content={content} />);
    fireEvent.click(screen.getByText('查看步骤'));
    rerender(<MarkdownMessage content={content} memberMap={{}} />);
    expect(container.querySelector('details')?.open).toBe(true);
  });

  it.each([undefined, '<p>任务已完成，结果已通知 requester（admin）。</p>'])('integrates structured mentions into the message paragraph (HTML=%s)', formattedContent => {
    const { container } = render(<MarkdownMessage content="任务已完成，结果已通知 requester（admin）。" formattedContent={formattedContent} mentionedUserIds={['@admin:hs.test']} memberMap={{ '@admin:hs.test': '管理员' }} />);
    const mention = container.querySelector('.matrix-mention');
    expect(mention).toHaveTextContent('@管理员');
    expect(mention?.parentElement?.tagName).toBe('P');
    expect(mention?.parentElement).toHaveTextContent('@管理员 任务已完成');
    expect(screen.queryByText('@ 提到了你')).not.toBeInTheDocument();
  });

  it('resolves a task dispatch once when the worker joins after the message', () => {
    const id = '@debate-cup-con:matrix-local.agentteams.io:18080';
    const dispatch = { content: id + ' 请开始', mentionedUserIds: [id] };
    const { container, rerender } = render(<MarkdownMessage {...dispatch} memberMap={{}} />);
    rerender(<MarkdownMessage {...dispatch} memberMap={{ [id]: 'debate-cup-con' }} />);
    expect(container.querySelectorAll('.matrix-mention')).toHaveLength(1);
    expect(container.textContent).toBe('@debate-cup-con 请开始');
  });

  it('does not repeat a mention already written in the body', () => {
    const { container } = render(<MarkdownMessage content="xxx @admin 这样处理" mentionedUserIds={['@admin:hs.test']} memberMap={{ '@admin:hs.test': 'admin' }} />);
    expect(container.querySelectorAll('.matrix-mention')).toHaveLength(1);
    expect(container.querySelector('p')).toHaveTextContent('xxx @admin 这样处理');
  });

  it('does not repeat a mention represented by a Matrix user link', () => {
    const { container } = render(<MarkdownMessage content="请看" mentionedUserIds={['@admin:hs.test']} formattedContent={'<p><a href="https://matrix.to/#/%40admin%3Ahs.test">admin</a> 请看</p>'} />);
    expect(container.querySelectorAll('.matrix-mention')).toHaveLength(1);
    expect(container.querySelector('p')).toHaveTextContent('@admin 请看');
  });
  it('keeps the @ prefix and highlights known mentions without changing code or email addresses', () => {
    const { container } = render(<MarkdownMessage content={'@admin:hs.test 请看 **@张三**，联系 bob@example.com，代码 `@admin:hs.test`'} memberMap={{ '@admin:hs.test': '管理员', '@zhang:hs.test': '张三' }} />);
    expect([...container.querySelectorAll('.matrix-mention')].map(node => node.textContent)).toEqual(['@管理员', '@张三']);
    expect(container.querySelector('code')).toHaveTextContent('@admin:hs.test');
    expect(container.textContent).toContain('bob@example.com');
  });

  it('highlights mentions in formatted Matrix messages', () => {
    const { container } = render(<MarkdownMessage content="@admin 请看" formattedContent="<p>@admin 请看</p>" memberMap={{ '@admin:hs.test': 'admin' }} />);
    expect(container.querySelector('.matrix-mention')).toHaveTextContent('@admin');
    expect(container.querySelector('.matrix-mention')).toHaveClass('text-blue-600');
  });
  it('renders Matrix user links as blue @name mentions', () => {
    const { container } = render(<MarkdownMessage content="@罗承华 请看" formattedContent={'<p><a href="https://matrix.to/#/%40luo%3Ahs.test">罗承华</a> 请看</p>'} />);
    expect(container.querySelector('.matrix-mention')).toHaveTextContent('@罗承华');
    expect(container.querySelector('.matrix-mention')).toHaveClass('text-blue-600');
  });
  it('renders monitoring, logs and tracing as readable evidence blocks with same-page detail links', () => {
    const hrefs = ['#console/governance/monitoring?kind=worker&name=dev', '#console/governance/monitoring?kind=worker&name=dev&view=logs', '#console/governance/tracing?worker=dev&trace=abc&span=tool-1'];
    const content = hrefs.map((href, index) => `> **${['运行监控', '关键日志', 'Tracing'][index]} · dev**\n>\n> 采样 11:00 · CPU 0.22% · HTTP 429\n>\n> [查看详情](${href})`).join('\n\n');
    const { container } = render(<MarkdownMessage content={content} isStreaming />);
    expect(container.querySelectorAll('[data-observability-evidence]')).toHaveLength(3);
    for (const link of screen.getAllByRole('link', { name: '查看详情' })) {
      expect(link).not.toHaveAttribute('target', '_blank');
      expect(hrefs).toContain(link.getAttribute('href'));
    }
    expect(screen.getByText('关键日志 · dev')).toBeInTheDocument();
  });

  it.each([false, true])('supports formatted Matrix HTML evidence without changing normal quotes or external links (streaming=%s)', (isStreaming) => {
    const href = '#console/governance/monitoring?kind=component&name=controller&view=logs';
    const { container } = render(<MarkdownMessage content="日志查询结果" isStreaming={isStreaming} formattedContent={`<blockquote><p><strong>日志证据</strong></p><pre>11:00 request timed out</pre><p><a href="${href.replaceAll('&', '&amp;')}" target="_blank">查看日志</a></p></blockquote><blockquote><p>原消息引用</p></blockquote><a href="https://example.com">外部文档</a>`} />);
    expect(container.querySelectorAll('[data-observability-evidence]')).toHaveLength(1);
    expect(screen.getByRole('link', { name: '查看日志' })).not.toHaveAttribute('target', '_blank');
    expect(screen.getByRole('link', { name: '外部文档' })).toHaveAttribute('target', '_blank');
    expect(screen.getByText('原消息引用').closest('blockquote')).toHaveClass('italic');
    expect(screen.getByText('11:00 request timed out')).toBeInTheDocument();
  });

  it('renders plain text through markdown', () => {
    render(<MarkdownMessage content="hello **world**" />);

    expect(screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === 'hello world')).toBeInTheDocument();
  });

  it('renders a code fence as a highlighted code block', () => {
    const { container } = render(<MarkdownMessage content={'```js\nconst a = 1;\n```'} />);

    expect(container.querySelector('pre code')).not.toBeNull();
  });

  it('preserves highlighted command text for display and copying', async () => {
    const command = 'agt tracing worker demo-hermes --limit 5 --output table';
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const { container } = render(<MarkdownMessage content={'```bash\n' + command + '\n```'} />);
    expect(container.querySelector('pre code')?.textContent?.trim()).toBe(command);
    expect(screen.getByText('bash')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '复制代码' }));
    expect(writeText).toHaveBeenCalledWith(command);
    expect(await screen.findByRole('button', { name: '已复制' })).toBeInTheDocument();
  });

  it('copies only the code via the fallback on HTTP', async () => {
    vi.stubGlobal('navigator', {});
    const command = 'if true; then\n  echo "hello"\nfi';
    let copied = '';
    const original = document.execCommand;
    document.execCommand = (action) => {
      copied = document.querySelector('textarea')!.value;
      return action === 'copy';
    };
    try {
      render(<MarkdownMessage content={'上文\n\n```bash\n' + command + '\n```\n\n下文'} />);
      fireEvent.click(screen.getByRole('button', { name: '复制代码' }));
      expect(await screen.findByRole('button', { name: '已复制' })).toBeInTheDocument();
      expect(copied).toBe(command);
    } finally {
      document.execCommand = original;
    }
  });

  it('reports failure without claiming success when both copy methods fail', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
    render(<MarkdownMessage content={'```bash\necho hello\n```'} />);
    fireEvent.click(screen.getByRole('button', { name: '复制代码' }));
    expect(await screen.findByRole('status')).toHaveTextContent('复制失败');
    expect(screen.queryByRole('button', { name: '已复制' })).toBeNull();
    expect(document.querySelector('textarea')).toBeNull();
  });

  it.each([
    { copies: true, label: '已复制' },
    { copies: false, label: '复制代码' },
  ])('copies a code block without navigator.clipboard and reports the real result ($copies)', async ({ copies, label }) => {
    vi.stubGlobal('navigator', {});
    let copied: string | undefined;
    const execCommand = vi.fn(() => {
      copied = document.querySelector('textarea')?.value;
      return copies;
    });
    Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });
    try {
      render(<MarkdownMessage content={'```bash\nagt task list\n```'} />);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: '复制代码' }));
      });
      expect(execCommand).toHaveBeenCalledWith('copy');
      expect(copied).toBe('agt task list');
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    } finally {
      Reflect.deleteProperty(document, 'execCommand');
    }
  });

  it('preserves inline code text in task results and artifact paths', () => {
    const { container } = render(<MarkdownMessage content={'文件：`shared/tasks/demo/result.txt`，结果：`95`'} />);

    expect([...container.querySelectorAll('code')].map(node => node.textContent))
      .toEqual(['shared/tasks/demo/result.txt', '95']);
  });

  it('keeps a fully revealed preview visible between edits and animates only the appended text', () => {
    vi.useFakeTimers();
    const first = '甲'.repeat(50);
    const next = first + '乙'.repeat(286);
    const preview = (content: string, isStreaming = true) => (
      <ProgressiveMarkdownMessage content={content} animate live isStreaming={isStreaming} />
    );
    const { container, rerender } = render(preview(first));
    const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
    tick(32);
    expect(container.textContent).toBe('甲'.repeat(4));
    tick(468);
    expect(container.textContent).toBe(first);
    tick(1500);
    expect(container.textContent).toBe(first);
    rerender(preview(next));
    expect(container.textContent).toBe(first);
    tick(32);
    expect(container.textContent).toBe(first + '乙'.repeat(7));
    tick(1468);
    expect(container.textContent).toBe(next);
    rerender(preview(next, false));
    expect(container.textContent).toBe(next);
  });

  it('keeps rendered Markdown visible when the next edit starts', () => {
    vi.useFakeTimers();
    const preview = (content: string) => <ProgressiveMarkdownMessage content={content} animate live isStreaming />;
    const { container, rerender } = render(preview('**结果**'));
    act(() => { vi.advanceTimersByTime(500); });
    expect(container.querySelector('strong')).toHaveTextContent('结果');
    rerender(preview('**结果**已确认'));
    expect(container.querySelector('strong')).toHaveTextContent('结果');
    act(() => { vi.advanceTimersByTime(32); });
    expect(container.textContent).toBe('结果已');
  });

  it('streaming + plain text uses the lightweight pre path with a cursor', () => {
    vi.useFakeTimers();
    const { container } = render(<MarkdownMessage content="正在生成答案" isStreaming />);

    // Advance the typing effect to its full text (chained per-character timeouts;
    // each advance must flush inside its own act so the re-scheduled timer is seen).
    for (let i = 0; i < 10; i++) {
      act(() => { vi.advanceTimersByTime(12); });
    }

    expect(container.querySelector('pre.whitespace-pre-wrap')).toBeInTheDocument();
    expect(screen.getByText('正在生成答案')).toBeInTheDocument();
    expect(container.querySelector('.animate-pulse')).toBeInTheDocument();
  });

  it('streaming appends keep the typing head instead of resetting', () => {
    vi.useFakeTimers();
    const { rerender } = render(<MarkdownMessage content="正在生成" isStreaming />);

    // Let the head finish the first word (4 chars), then stream an appended tail.
    for (let i = 0; i < 10; i++) {
      act(() => { vi.advanceTimersByTime(12); });
    }
    expect(screen.getByText('正在生成')).toBeInTheDocument();

    rerender(<MarkdownMessage content="正在生成答案" isStreaming />);
    // An append must not reset the head to zero: two more ticks (2 chars) are
    // enough to land the full 6-char text only if the head kept its position.
    for (let i = 0; i < 2; i++) {
      act(() => { vi.advanceTimersByTime(12); });
    }
    expect(screen.getByText('正在生成答案')).toBeInTheDocument();
  });

  it('streaming + block-level features keeps the full markdown renderer', () => {
    const { container } = render(
      <MarkdownMessage content={'```js\nconst a = 1;\n```'} isStreaming />
    );

    expect(container.querySelector('pre.whitespace-pre-wrap')).not.toBeInTheDocument();
    expect(container.querySelector('pre code')).not.toBeNull();
  });

  it('renders a GFM table', () => {
    const { container } = render(
      <MarkdownMessage content={"| 列1 | 列2 |\n| --- | --- |\n| A | B |"} />
    );

    const table = container.querySelector('table');
    expect(table).toBeInTheDocument();
    expect(screen.getByText('列1')).toBeInTheDocument();
    expect(screen.getByText('列2')).toBeInTheDocument();
    expect(screen.getByText('A')).toBeInTheDocument();
    expect(screen.getByText('B')).toBeInTheDocument();
  });

  it('adds table styling to HTML formatted content', () => {
    const { container } = render(
      <MarkdownMessage
        content="| 列1 | 列2 |\n| --- | --- |\n| A | B |"
        formattedContent="<table><thead><tr><th>列1</th><th>列2</th></tr></thead><tbody><tr><td>A</td><td>B</td></tr></tbody></table>"
      />
    );

    // HTML formatted content takes precedence and should have table styling
    const table = container.querySelector('.matrix-message-content table');
    expect(table).toBeInTheDocument();
    expect(table?.className).toContain('border-collapse');
    expect(table?.className).toContain('border');
    expect(table?.parentElement?.className).toContain('overflow-x-auto');
    
    // Check that the HTML content is rendered (not parsed as markdown)
    const htmlContent = table?.innerHTML || '';
    expect(htmlContent).toContain('列1');
    expect(htmlContent).toContain('列2');
    expect(htmlContent).toContain('A');
    expect(htmlContent).toContain('B');
  });

  it('renders markdown pipes inside formatted_body as a GFM table when no real table element exists', () => {
    const { container } = render(
      <MarkdownMessage
        content={'| 名称 | 值 |\n| --- | --- |\n| CPU | 90% |'}
        formattedContent={'<p>| 名称 | 值 |<br />| --- | --- |<br />| CPU | 90% |</p>'}
      />
    );

    const table = container.querySelector('.matrix-message-content table');
    expect(table).toBeInTheDocument();
    const headers = table?.querySelectorAll('th') ?? [];
    expect(headers[0]?.textContent).toBe('名称');
    expect(headers[1]?.textContent).toBe('值');
    expect(table?.textContent).toContain('CPU');
    expect(table?.textContent).toContain('90%');
  });

  it('keeps the raw HTML path when formatted_body has no markdown table', () => {
    const { container } = render(
      <MarkdownMessage
        content="hello **world**"
        formattedContent="<p>hello <strong>world</strong></p>"
      />
    );

    expect(container.querySelector('.matrix-message-content table')).not.toBeInTheDocument();
    const strong = container.querySelector('.matrix-message-content strong');
    expect(strong?.textContent).toBe('world');
  });

  it('renders manager-style fenced tables from formatted_body as real tables', () => {
    const { container } = render(
      <MarkdownMessage
        content={'```\n| 维度 | 状态 |\n| ----- | --- |\n| 进行中任务 | 0 |\n```'}
        formattedContent={
          '<p>🎯 任务与项目</p>\n<pre><code>| 维度    | 状态 |\n| ----- | --- |\n| 进行中任务 | 0  |\n</code></pre>'
        }
      />
    );

    const table = container.querySelector('.matrix-message-content table');
    expect(table).toBeInTheDocument();
    expect(table?.className).toContain('border-collapse');
    const ths = table?.querySelectorAll('th') ?? [];
    expect(ths[0]?.textContent).toBe('维度');
    expect(ths[1]?.textContent).toBe('状态');
    expect(table?.textContent).toContain('进行中任务');
  });

  it('renders fenced tables from a plain body as GFM tables', () => {
    const { container } = render(
      <MarkdownMessage
        content={'汇报\n\n```\n| Team | 状态 |\n| --- | --- |\n| ceshi | Active |\n```'}
      />
    );

    const table = container.querySelector('.matrix-message-content table');
    expect(table).toBeInTheDocument();
    const ths = table?.querySelectorAll('th') ?? [];
    expect(ths[0]?.textContent).toBe('Team');
    expect(table?.textContent).toContain('ceshi');
    expect(table?.textContent).toContain('Active');
  });

  it('renders an image message as a clickable thumbnail', () => {
    const { container } = render(
      <MarkdownMessage
        content="截图.png"
        msgType="m.image"
        mediaUrl="mxc://example.org/abc123"
        homeserver="https://hs.example.org"
      />
    );

    const img = container.querySelector('img');
    expect(img).toBeInTheDocument();
    expect(img?.getAttribute('src')).toBe(
      '/api/matrix/media/v3/download/example.org/abc123/?homeserver=https%3A%2F%2Fhs.example.org'
    );
    // The thumbnail is wrapped in a zoom-in trigger button.
    const trigger = img?.closest('button');
    expect(trigger).toBeInTheDocument();
    expect(trigger?.className).toContain('cursor-zoom-in');
    // A forced-download link is offered next to the caption.
    fireEvent.click(screen.getByLabelText('文件操作'));
    const links = Array.from(document.querySelectorAll('a'));
    expect(links.some((a) => a.getAttribute('href')?.endsWith('download=true'))).toBe(true);
  });

  it('renders the complete reply above the image and moves its name into the actions', () => {
    const { getByRole, getByText } = render(
      <MarkdownMessage content={'检查标红按钮。\n\n第二行说明。'} msgType="m.image"
        mediaUrl="mxc://example.org/abc123" mediaFilename="screenshot.png" homeserver="https://hs.example.org" />
    );
    const image = getByRole('img', { name: 'screenshot.png' });
    const caption = getByText('第二行说明。');
    expect(caption.compareDocumentPosition(image) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(caption).toBeVisible();
    expect(screen.queryByText('screenshot.png')).toBeNull();
    fireEvent.click(screen.getByLabelText('文件操作'));
    expect(getByText('screenshot.png')).toBeVisible();
  });

  it.each(['检查右上角的按钮', '截图.png'])('keeps my photo compact and its caption separate from image controls (%s)', (content) => {
    const previous = useMatrixStore.getState().userId;
    useMatrixStore.setState({ userId: '@alice:test' });
    try {
      render(<AttachmentTeamsContext.Provider value={{ teams: [{ name: 'dev-team' } as TeamResponse] }}>
        <MarkdownMessage content={content} msgType="m.image" outgoingImage mediaFilename="截图.png"
          mediaUrl="mxc://example.org/abc123" homeserver="https://hs.example.org" saveImage />
      </AttachmentTeamsContext.Provider>);
      const image = screen.getByRole('img', { name: '截图.png' });
      expect(image).toHaveClass('object-contain');
      expect(image.parentElement?.parentElement).toHaveClass('w-80', 'max-w-full');
      expect(screen.queryByText('截图.png')).toBeNull();
      fireEvent.click(screen.getByLabelText('文件操作'));
      if (content !== '截图.png') expect(screen.getByText(content).closest('[data-chat-text]')).toBeVisible();
      expect(screen.getByRole('link', { name: '下载图片' })).toHaveAttribute('href', expect.stringContaining('download=true'));
      expect(screen.getByRole('button', { name: '保存到我的文件' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '保存到团队文件区' })).toBeInTheDocument();
      fireEvent.click(image);
      expect(screen.getByRole('dialog', { name: '图片预览 截图.png' })).toBeVisible();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      useMatrixStore.setState({ userId: previous });
    }
  });

  it('offers personal and team file actions for an existing chat image', () => {
    const previous = useMatrixStore.getState().userId;
    useMatrixStore.setState({ userId: '@alice:test' });
    try {
      render(<AttachmentTeamsContext.Provider value={{ teams: [{ name: 'dev-team' } as TeamResponse] }}>
        <MarkdownMessage content="截图.png" msgType="m.image" mediaUrl="mxc://example.org/abc123"
          homeserver="https://hs.example.org" saveImage />
      </AttachmentTeamsContext.Provider>);
      const options = screen.getByLabelText('文件操作');
      fireEvent.click(options);
      expect(screen.getByRole('button', { name: '保存到我的文件' })).toBeVisible();
      expect(screen.getByRole('button', { name: '保存到团队文件区' })).toBeVisible();
    } finally {
      useMatrixStore.setState({ userId: previous });
    }
  });

  it('opens the full-screen viewer when the thumbnail is clicked', async () => {
    const { container } = render(
      <MarkdownMessage
        content="架构图.png"
        msgType="m.image"
        mediaUrl="mxc://example.org/abc123"
        homeserver="https://hs.example.org"
      />
    );

    const trigger = container.querySelector('img')?.closest('button');
    trigger?.click();

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toBeInTheDocument();
    // The viewer header shows the filename (the only copy once opened).
    expect(screen.getAllByText('架构图.png').length).toBeGreaterThan(0);
  });

  it('shows the caption before the player for a single video message', () => {
    const { container } = render(<MarkdownMessage content="雨滴滑过一面暖色的窗。"
      collapseCaption msgType="m.video" mediaFilename="rain.mp4" mediaUrl="mxc://matrix.test/rain" />);
    const caption = screen.getByText('雨滴滑过一面暖色的窗。');
    const video = container.querySelector('video');
    expect(video).toBeInTheDocument();
    expect(caption.closest('[data-history-answer]')).not.toBeNull();
    expect(video!.closest('[data-history-answer]')).toBeNull();
    expect(caption.compareDocumentPosition(video!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    const actions = screen.getByLabelText('文件操作');
    const filename = screen.getByText('rain.mp4');
    expect(filename.closest('details')).toBeNull();
    fireEvent.click(actions);
    const menu = within(screen.getByRole('dialog', { name: '附件操作' }));
    expect(menu.getByRole('link', { name: '下载' })).toBeInTheDocument();
    expect(menu.queryByText('rain.mp4')).not.toBeInTheDocument();
    expect(menu.queryByRole('button', { name: '个人文件' })).not.toBeInTheDocument();
    fireEvent.click(menu.getByRole('button', { name: '保存' }));
    expect(menu.getByRole('button', { name: '个人文件' })).toBeInTheDocument();
    fireEvent.click(menu.getByRole('button', { name: '保存到' }));
    fireEvent.click(menu.getByRole('button', { name: '分享' }));
    expect(menu.getByRole('button', { name: '复制链接' })).toBeInTheDocument();
  });

  it('renders a video message with a native video element', () => {
    const { container } = render(
      <MarkdownMessage
        content="demo.mp4"
        msgType="m.video"
        mediaUrl="mxc://example.org/vid1"
        homeserver="https://hs.example.org"
      />
    );

    const video = container.querySelector('video');
    expect(video).toBeInTheDocument();
    expect(video).not.toHaveAttribute('controls');
    expect(screen.getByRole('button', { name: '播放视频' })).toBeInTheDocument();
    fireEvent.play(video!);
    expect(screen.getByRole('button', { name: '全屏播放' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '播放视频' })).not.toBeInTheDocument();
    expect(video?.getAttribute('src')).toBe(
      '/api/matrix/media/v3/download/example.org/vid1/?homeserver=https%3A%2F%2Fhs.example.org#t=0.001'
    );
  });

  it('shows the reply above a document card and retains the filename', () => {
    render(<MarkdownMessage content="拍摄说明已经整理好了。" msgType="m.file"
      mediaFilename="拍摄说明.pdf" mediaUrl="mxc://matrix.test/notes"
      mediaInfo={{ mimetype: 'application/pdf', size: 8192 }} />);
    const caption = screen.getByText('拍摄说明已经整理好了。');
    const filename = screen.getByText('拍摄说明.pdf');
    expect(caption.compareDocumentPosition(filename) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('plays historical video files inline and keeps a download link', () => {
    const { container } = render(
      <MarkdownMessage
        content="demo.mp4"
        msgType="m.file"
        mediaUrl="mxc://example.org/vid1"
        mediaInfo={{ mimetype: 'video/mp4', size: 2048 }}
        homeserver="https://hs.example.org"
      />
    );

    const video = container.querySelector('video');
    expect(video).not.toHaveAttribute('controls');
    expect(video).toHaveAttribute('playsinline');
    fireEvent.play(video!);
    expect(screen.getByRole('button', { name: '全屏播放' })).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('文件操作'));
    expect(screen.getByRole('link', { name: '下载' })).toHaveAttribute(
      'href',
      '/api/matrix/media/v3/download/example.org/vid1/?homeserver=https%3A%2F%2Fhs.example.org&download=true'
    );
  });

  it('uses the supplied Matrix video thumbnail as the poster', () => {
    const { container } = render(
      <MarkdownMessage content="demo.mp4" msgType="m.video" mediaUrl="mxc://example.org/vid1"
        mediaInfo={{ thumbnail_url: 'mxc://example.org/preview' }} homeserver="https://hs.example.org" />
    );

    expect(container.querySelector('video')).toHaveAttribute(
      'poster',
      '/api/matrix/media/v3/download/example.org/preview/?homeserver=https%3A%2F%2Fhs.example.org'
    );
  });

  it('renders an audio message with a native audio element', () => {
    const { container } = render(
      <MarkdownMessage
        content="voice.ogg"
        msgType="m.audio"
        mediaUrl="mxc://example.org/aud1"
        homeserver="https://hs.example.org"
      />
    );

    const audio = container.querySelector('audio');
    expect(audio).toBeInTheDocument();
    expect(audio?.getAttribute('controls')).not.toBeNull();
  });

  it('renders a file message with a forced download link and size', () => {
    const { container } = render(
      <MarkdownMessage
        content="report.pdf"
        mediaFilename="report.pdf"
        collapseCaption
        msgType="m.file"
        mediaUrl="mxc://example.org/doc1"
        mediaInfo={{ mimetype: 'application/pdf', size: 2048 }}
        homeserver="https://hs.example.org"
      />
    );

    expect(container.querySelector('[data-history-answer]')).toBeNull();
    fireEvent.click(screen.getByLabelText('文件操作'));
    const link = screen.getByRole('link', { name: /下载/ });
    expect(link).toBeInTheDocument();
    expect(link?.getAttribute('href')).toBe(
      '/api/matrix/media/v3/download/example.org/doc1/?homeserver=https%3A%2F%2Fhs.example.org&download=true'
    );
    expect(screen.getByText('PDF · 2.0 KB')).toBeInTheDocument();
  });

  it('uses the attachment card for HTML file messages, without loading a preview until clicked', async () => {
    const read = vi.fn().mockResolvedValue(new Response('<html><body><h1>Hello</h1></body></html>'));
    vi.stubGlobal('fetch', read);
    render(<MarkdownMessage content="index.html" msgType="m.file" mediaUrl="mxc://example.org/page1"
      mediaInfo={{ mimetype: 'text/html', size: 1234 }} homeserver="https://hs.example.org" />);

    expect(read).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText('文件操作'));
    expect(screen.getByRole('link', { name: '下载 index.html' })).toHaveAttribute('href',
      '/api/matrix/media/v3/download/example.org/page1/?homeserver=https%3A%2F%2Fhs.example.org&download=true');
    fireEvent.click(screen.getByRole('button', { name: '查看 index.html' }));
    const frame = await waitFor(() => {
      const iframe = document.querySelector('iframe[title="index.html"]');
      expect(iframe).not.toBeNull();
      return iframe!;
    });
    expect(frame.getAttribute('srcdoc')).toContain('<h1>Hello</h1>');
  });

  it('linkifies bare mxc:// URIs in plain text bodies', () => {
    render(
      <MarkdownMessage content="产物已上传: mxc://example.org/xyz789 可下载" homeserver="https://hs.example.org" />
    );

    const link = screen.getByRole('link', { name: /mxc:\/\/example\.org\/xyz789/ });
    expect(link.getAttribute('href')).toBe(
      '/api/matrix/media/v3/download/example.org/xyz789/?homeserver=https%3A%2F%2Fhs.example.org&download=true'
    );
  });
});
