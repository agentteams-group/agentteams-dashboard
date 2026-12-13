import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GroupedMessage } from '../grouper/MainGrouper';
import { TimelineRail, tickLimitFor, type TimelineRailHandle } from './TimelineRail';

afterEach(() => {
  document.body.innerHTML = '';
});

function item(id: string, minute: number): GroupedMessage {
  return {
    message: {
      id,
      sender: '@worker:example.com',
      senderShort: 'worker',
      content: id,
      timestamp: new Date(2026, 9, 26, 10, minute).getTime(),
      type: 'm.text',
      isMe: false,
    },
    showSender: true,
    isContinuation: false,
  };
}

function items(count: number): GroupedMessage[] {
  return Array.from({ length: count }, (_entry, index) => item(`$${index}`, index));
}

function readMarker(): GroupedMessage {
  return { kind: 'read-marker', key: 'read-marker-$1', unreadCount: 3 } as unknown as GroupedMessage;
}

describe('TimelineRail', () => {
  it('previews message content and its timestamp without jumping until clicked', () => {
    const onJump = vi.fn();
    render(<TimelineRail items={items(8)} onJump={onJump} />);
    const tick = screen.getByTestId('rail-tick-5');
    fireEvent.mouseEnter(tick);
    const preview = screen.getByRole('tooltip');
    expect(preview).toHaveTextContent('$5');
    expect(preview).toHaveTextContent('worker');
    expect(preview.querySelector('time')).toHaveAttribute('datetime', new Date(2026, 9, 26, 10, 5).toISOString());
    expect(preview.querySelector('time')).toHaveTextContent('10:05:00');
    expect(onJump).not.toHaveBeenCalled();
    fireEvent.click(tick);
    expect(onJump).toHaveBeenCalledWith(5);
    fireEvent.mouseLeave(tick);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('previews the same first message that a bucket targets, including keyboard focus', () => {
    const onJump = vi.fn();
    render(<TimelineRail items={items(500)} onJump={onJump} />);
    const tick = screen.getByTestId('rail-tick-38');
    fireEvent.focus(tick);
    expect(screen.getByRole('tooltip')).toHaveTextContent('$494');
    expect(screen.getByRole('tooltip')).toHaveTextContent('此处包含 6 条');
    fireEvent.click(tick);
    expect(onJump).toHaveBeenCalledWith(494);
    fireEvent.blur(tick);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('stays hidden for a short conversation', () => {
    render(<TimelineRail items={items(5)} onJump={() => {}} />);
    expect(screen.queryByTestId('timeline-rail')).toBeNull();
  });

  it('renders one dash per message and jumps to it on click', () => {
    const onJump = vi.fn();
    render(<TimelineRail items={items(8)} onJump={onJump} />);

    expect(screen.getAllByTestId(/^rail-tick-/)).toHaveLength(8);
    fireEvent.click(screen.getByTestId('rail-tick-5'));
    expect(onJump).toHaveBeenCalledWith(5);
  });

  it('indexes final replies at their real positions and skips process-only messages', () => {
    const onJump = vi.fn();
    const ref = createRef<TimelineRailHandle>();
    const conversation = items(6);
    conversation[0].message.isMe = true;
    conversation[1].message.rawContent = { 'org.agentteams.progress_only': true };
    conversation[1].message.precomputedBlocks = [
      { type: 'thinking', content: '内部思考' },
      { type: 'text', text: '最终回复', isStreaming: false },
    ];
    conversation[1].message.turnId = conversation[1].message.id;
    conversation[1].message.turnState = 'finalized';
    const thinking = item('中间过程', 6);
    thinking.message.precomputedBlocks = [{ type: 'text', text: '中间过程', isIntermediate: true }];
    const tool = item('工具调用', 7);
    tool.message.precomputedBlocks = [{ type: 'tool_call', payload: { tool_name: 'teamharness.task' } }];
    const live = item('回复仍在生成', 8);
    live.message.isStreaming = true;
    const legacy = item('Thinking:\n\n分析依赖关系', 9);
    conversation.splice(1, 0, thinking, tool, live, legacy);
    render(<TimelineRail ref={ref} items={conversation} onJump={onJump} />);

    expect(screen.getAllByTestId(/^rail-tick-/)).toHaveLength(6);
    const finalTick = screen.getByTestId('rail-tick-1');
    fireEvent.mouseEnter(finalTick);
    expect(screen.getByRole('tooltip')).toHaveTextContent('最终回复');
    expect(screen.getByRole('tooltip')).not.toHaveTextContent('内部思考');
    fireEvent.click(finalTick);
    expect(onJump).toHaveBeenCalledWith(5);
    act(() => ref.current?.setRange(1, 4));
    expect(finalTick).toHaveClass('w-2');
    act(() => ref.current?.setRange(5, 5));
    expect(finalTick).toHaveClass('w-3.5');
  });

  it('buckets long rooms so the dash count stays bounded', () => {
    const onJump = vi.fn();
    render(<TimelineRail items={items(500)} onJump={onJump} />);

    const ticks = screen.getAllByTestId(/^rail-tick-/);
    // ceil(500 / 40) = 13 messages per dash → 39 dashes, none past the end.
    expect(ticks).toHaveLength(39);
    expect(ticks[0]).toHaveAccessibleName(/worker · (?:昨天 |\d{2}-\d{2} )?10:00（13 条）/);
    expect(ticks[38]).toHaveAccessibleName(/worker · (?:昨天 |\d{2}-\d{2} )?18:14（6 条）/);

    fireEvent.click(ticks[38]);
    expect(onJump).toHaveBeenCalledWith(494);
  });

  it('widens the dashes covering the reported viewport range', () => {
    const ref = createRef<TimelineRailHandle>();
    render(<TimelineRail ref={ref} items={items(10)} onJump={() => {}} />);

    expect(screen.getByTestId('rail-tick-4')).toHaveClass('w-2');
    act(() => ref.current?.setRange(3, 5));

    expect(screen.getByTestId('rail-tick-3')).toHaveClass('w-3.5');
    expect(screen.getByTestId('rail-tick-5')).toHaveClass('w-3.5');
    expect(screen.getByTestId('rail-tick-6')).toHaveClass('w-2');
  });

  it('densifies the map once the rail reports its height', () => {
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: 250 });
    try {
      render(<TimelineRail items={items(500)} onJump={() => {}} />);
      // floor((250 + 10) / 12) = 21 dashes → ceil(500 / 21) = 24 messages each.
      expect(screen.getAllByTestId(/^rail-tick-/)).toHaveLength(21);
    } finally {
      if (original) {
        Object.defineProperty(HTMLElement.prototype, 'clientHeight', original);
      }
    }
  });

  it('marks the dash that holds the unread divider', () => {
    const withMarker = items(8);
    withMarker.splice(2, 0, readMarker());
    render(<TimelineRail items={withMarker} onJump={() => {}} />);

    const unread = screen.getByTestId('rail-tick-2');
    expect(unread).toHaveAccessibleName('未读消息');
    expect(unread).toHaveClass('bg-primary/45');
  });
});

describe('tickLimitFor', () => {
  it('keeps a constant dash pitch and bounds the map', () => {
    expect(tickLimitFor(0)).toBe(40); // unmeasured (SSR / first paint)
    expect(tickLimitFor(100)).toBe(9);
    expect(tickLimitFor(250)).toBe(21);
    expect(tickLimitFor(2000)).toBe(120);
  });
});
