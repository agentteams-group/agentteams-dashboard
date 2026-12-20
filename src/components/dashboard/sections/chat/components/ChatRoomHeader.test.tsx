import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { ChatRoomHeader } from './ChatRoomHeader';

afterEach(cleanup);

describe('assistant context controls', () => {
  it('keeps idle assistants animated only while online and preserves shortcuts offline', () => {
    const header = (online?: boolean) => <ChatRoomHeader compact agentRole="operations"
      roomName="平台助手" headerTitle="平台助手" directAssistantId="@manager:test"
      workerMatrixUserIds={['@manager:test']} assistantOnline={online}
      avatarActions={<button>提醒设置</button>}
      sessionDot={{ state: 'idle', runningOnly: false }} memberCount={2} threadCount={0}
      activePanel={null} onTogglePanel={vi.fn()} />;
    const { container, rerender } = render(header(true));
    const avatar = container.querySelector('[data-assistant-avatar]')!;
    expect(avatar).toHaveAttribute('data-avatar-motion');
    expect(screen.queryByLabelText('空闲')).toBeNull();
    const animate = vi.fn();
    Object.defineProperty(avatar, 'animate', { value: animate });
    fireEvent.pointerDown(avatar);
    expect(animate).toHaveBeenCalledTimes(1);
    rerender(header(false));
    expect(avatar).not.toHaveAttribute('data-avatar-motion');
    fireEvent.pointerDown(avatar);
    expect(animate).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('tooltip')).toHaveTextContent('助手当前不在线');
    expect(screen.getByRole('button', { name: '提醒设置' })).toBeInTheDocument();
    rerender(header());
    expect(avatar).not.toHaveAttribute('data-avatar-motion');
    expect(screen.queryByRole('tooltip')).toBeNull();
    rerender(header(true));
    expect(avatar).toHaveAttribute('data-avatar-motion');
  });

  it('anchors deployment to the avatar even while membership is loading', () => {
    const { container } = render(<ChatRoomHeader compact agentRole="operations" roomName="平台助手"
      avatarActions={<div className="assistant-shortcut"><button>部署小队</button></div>}
      sessionDot={{ state: 'idle', runningOnly: false }} memberCount={0} threadCount={0}
      activePanel={null} onTogglePanel={vi.fn()} />);
    const anchor = container.querySelector('.assistant-avatar-anchor')!;
    expect(anchor).toContainElement(screen.getByRole('button', { name: '部署小队' }));
    expect(anchor.querySelector('[tabindex="0"]')).not.toBeNull();
  });

  it('keeps the compact assistant header clear of context chips', () => {
    render(<ChatRoomHeader compact agentRole="operations" headerActions={<button>待我处理 · 2</button>} roomName="平台助手" sessionDot={{ state: 'idle', runningOnly: false }} memberCount={2} threadCount={0} activePanel={null} onTogglePanel={vi.fn()} />);
    expect(screen.getByRole('heading', { name: '平台助手' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '显示成员' })).toBeNull();
    expect(screen.queryByRole('button', { name: '显示任务' })).toBeNull();
    expect(screen.queryByRole('button', { name: /空间概览/ })).toBeNull();
    expect(screen.getByRole('button', { name: '待我处理 · 2' })).toBeInTheDocument();
  });
  it('uses the conversation switcher as the sole title with a list entry in the same header', () => {
    render(<ChatRoomHeader compact roomName="平台助手" headerTitle={<button>切换会话</button>} headerLeading={<button>打开空间列表</button>} sessionDot={{ state: 'idle', runningOnly: false }} memberCount={2} threadCount={0} activePanel={null} onTogglePanel={vi.fn()} />);
    expect(screen.queryByRole('heading', { name: '平台助手' })).toBeNull();
    expect(screen.getByRole('button', { name: '切换会话' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '打开空间列表' })).toBeInTheDocument();
  });
  it('shows one Worker status on the avatar and omits generic copy beside a custom title', () => {
    render(<ChatRoomHeader compact agentRole="leader" roomName="design" headerTitle={<button>design</button>} workerMatrixUserIds={['@lead:test']} sessionDot={{ state: 'idle', runningOnly: false }} memberCount={2} threadCount={0} activePanel={null} onTogglePanel={vi.fn()} />);
    expect(screen.queryByTitle('实时同步')).toBeNull();
    expect(screen.getAllByLabelText('空闲')).toHaveLength(1);
    expect(screen.queryByText(/你的团队助手/)).toBeNull();
    expect(screen.getByRole('button', { name: 'design' })).toBeInTheDocument();
  });
  it('names counted controls by their purpose and opens the corresponding panel', () => {
    const onTogglePanel = vi.fn();
    render(<ChatRoomHeader roomName="设计团队助手" sessionDot={{ state: 'idle', runningOnly: false }} memberCount={2} threadCount={7} activePanel={null} onTogglePanel={onTogglePanel} />);
    fireEvent.pointerEnter(screen.getByRole('button', { name: '显示成员' }), { pointerType: 'mouse' });
    expect(onTogglePanel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '显示成员' }));
    expect(onTogglePanel).toHaveBeenLastCalledWith('members');
    fireEvent.click(screen.getByRole('button', { name: '显示话题' }));
    expect(onTogglePanel).toHaveBeenLastCalledWith('thread');
  });

  it('announces the active panel and supports closing it', () => {
    const onTogglePanel = vi.fn();
    render(<ChatRoomHeader roomName="平台助手" sessionDot={{ state: 'idle', runningOnly: false }} memberCount={2} threadCount={0} activePanel="members" onTogglePanel={onTogglePanel} />);
    const members = screen.getByRole('button', { name: '隐藏成员' });
    expect(members).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(members);
    expect(onTogglePanel).toHaveBeenCalledWith('members');
  });
});
