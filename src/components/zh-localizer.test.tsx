import { cleanup, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { ZhLocalizer } from './zh-localizer';

afterEach(cleanup);

describe('ZhLocalizer', () => {
  it('translates visible terminology but leaves code and chat content untouched', () => {
    const { container } = render(
      <div>
        <ZhLocalizer />
        <span>Agent · Worker · Team Admin</span>
        <code>Agent</code>
        <p data-chat-bubble>Agent</p>
        <textarea defaultValue="Agent" />
      </div>,
    );

    expect(screen.getByText('智能体 · 执行成员 · 团队管理员')).toBeInTheDocument();
    expect(container.querySelector('code')?.textContent).toBe('Agent');
    expect(container.querySelector('[data-chat-bubble]')?.textContent).toBe('Agent');
    expect(container.querySelector('textarea')?.value).toBe('Agent');
  });

  it('does not re-apply a replacement to its own output', async () => {
    render(
      <div>
        <ZhLocalizer />
        <span data-testid="limit-label">限流与参考</span>
      </div>,
    );

    await waitFor(() => expect(screen.getByTestId('limit-label')).toHaveTextContent('限流与参考信息'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByTestId('limit-label')).toHaveTextContent('限流与参考信息');
  });

  it('translates content added after mount', async () => {
    const { container } = render(
      <div>
        <ZhLocalizer />
      </div>,
    );
    const node = document.createElement('p');
    node.textContent = 'Tracing';

    container.firstElementChild?.appendChild(node);

    await waitFor(() => expect(node.textContent).toBe('链路追踪'));
  });
});
