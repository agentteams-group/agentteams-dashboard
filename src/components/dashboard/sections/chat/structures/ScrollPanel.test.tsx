import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { createRef, forwardRef, useImperativeHandle } from 'react';
import type { ForwardedRef, ReactNode, UIEventHandler, WheelEventHandler } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GroupedMessage } from '../grouper/MainGrouper';
import { ScrollPanel, type ScrollPanelHandle } from './ScrollPanel';

const virtuosoMock = vi.hoisted(() => ({
  scrollToIndex: vi.fn(),
  props: null as Record<string, unknown> | null,
}));

vi.mock('react-virtuoso', () => ({
  Virtuoso: forwardRef(function VirtuosoMock(
    props: Record<string, unknown>,
    ref: ForwardedRef<{ scrollToIndex: typeof virtuosoMock.scrollToIndex }>
  ) {
    virtuosoMock.props = props;
    useImperativeHandle(ref, () => ({ scrollToIndex: virtuosoMock.scrollToIndex }));
    const data = props.data as GroupedMessage[];
    const itemContent = props.itemContent as (_index: number, _item: GroupedMessage) => ReactNode;
    // Mirror Virtuoso: itemContent indices live in the shifted space.
    const firstItemIndex = (props.firstItemIndex as number | undefined) ?? 0;
    return (
      <div
        data-testid="virtuoso"
        onScroll={props.onScroll as UIEventHandler<HTMLDivElement>}
        onWheel={props.onWheel as WheelEventHandler<HTMLDivElement>}
      >
        {data.map((item, index) => itemContent(index + firstItemIndex, item))}
      </div>
    );
  }),
}));

function message(id: string): GroupedMessage {
  return {
    message: {
      id,
      sender: '@user:example.com',
      senderShort: 'user',
      content: id,
      timestamp: 0,
      type: 'm.text',
      isMe: false,
    },
    showSender: true,
    isContinuation: false,
  };
}

describe('ScrollPanel', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    virtuosoMock.scrollToIndex.mockReset();
    virtuosoMock.props = null;
  });

  it('centers a requested item and announces a temporary highlight', () => {
    vi.useFakeTimers();
    const ref = createRef<ScrollPanelHandle>();
    render(
      <ScrollPanel
        ref={ref}
        items={[message('first'), message('second')]}
        itemContent={(_index, item) => <span>{item.message.content}</span>}
        hasNextPage={false}
        isFetchingNextPage={false}
        onLoadMore={() => {}}
      />
    );

    act(() => ref.current?.scrollToIndex(1));

    expect(virtuosoMock.scrollToIndex).toHaveBeenCalledWith({
      index: 1,
      align: 'center',
      behavior: 'smooth',
    });
    expect(screen.getByText('second').parentElement).toHaveAttribute('data-chat-jump-highlight');
    expect(screen.getByText('first').parentElement).not.toHaveAttribute('data-chat-jump-highlight');
    expect(screen.getByText('second').parentElement).toHaveAttribute('data-timeline-index', '1');
    expect(screen.getByText('已定位到第 2 条消息')).toBeInTheDocument();

    act(() => vi.advanceTimersByTime(1800));
    expect(screen.getByText('second').parentElement).not.toHaveAttribute('data-chat-jump-highlight');
  });

  it('keeps the highlight on its target when an earlier page arrives during a jump', () => {
    vi.useFakeTimers();
    const ref = createRef<ScrollPanelHandle>();
    const panel = (ids: string[]) => <ScrollPanel
      ref={ref} items={ids.map(id => message(id))}
      itemContent={(_index, item) => <span>{item.message.content}</span>}
      hasNextPage={false} isFetchingNextPage={false} onLoadMore={() => {}}
    />;
    const { rerender } = render(panel(['first', 'mentioned']));
    act(() => ref.current?.scrollToIndex(1));
    rerender(panel(['older', 'first', 'mentioned']));
    expect(screen.getByText('first').parentElement).not.toHaveAttribute('data-chat-jump-highlight');
    expect(screen.getByText('mentioned').parentElement).toHaveAttribute('data-chat-jump-highlight');
    expect(screen.getByText('已定位到第 3 条消息')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1300));
    expect(screen.getByText('mentioned').parentElement).not.toHaveAttribute('data-chat-jump-highlight');
  });

  it('keeps an in-flight jump from being re-pinned to the latest message', () => {
    vi.useFakeTimers();
    const onAtBottomChange = vi.fn();
    const ref = createRef<ScrollPanelHandle>();
    render(
      <ScrollPanel
        ref={ref}
        items={[message('first'), message('second')]}
        itemContent={(_index, item) => <span>{item.message.content}</span>}
        hasNextPage={false}
        isFetchingNextPage={false}
        onLoadMore={() => {}}
        onAtBottomChange={onAtBottomChange}
      />
    );

    const { totalListHeightChanged } = virtuosoMock.props as {
      totalListHeightChanged: (_height: number) => void;
    };

    act(() => ref.current?.scrollToIndex(0));

    expect(onAtBottomChange).toHaveBeenCalledWith(false);
    virtuosoMock.scrollToIndex.mockClear();
    act(() => {
      totalListHeightChanged(900);
      vi.advanceTimersByTime(900);
      totalListHeightChanged(1200);
      vi.advanceTimersByTime(32);
    });
    expect(virtuosoMock.scrollToIndex).not.toHaveBeenCalled();
  });

  it('follows a growing reply until the reader scrolls up, then resumes at the bottom', () => {
    vi.useFakeTimers();
    render(
      <ScrollPanel
        items={[message('streaming-reply')]}
        itemContent={(_index, item) => <span>{item.message.content}</span>}
        hasNextPage={false}
        isFetchingNextPage={false}
        onLoadMore={() => {}}
      />
    );
    const { totalListHeightChanged, atBottomStateChange } = virtuosoMock.props as {
      totalListHeightChanged: (_height: number) => void;
      atBottomStateChange: (_atBottom: boolean) => void;
    };
    const scroller = screen.getByTestId('virtuoso');
    Object.defineProperties(scroller, {
      scrollHeight: { configurable: true, value: 1500 },
      clientHeight: { configurable: true, value: 500 },
    });
    fireEvent.scroll(scroller, { target: { scrollTop: 1000 } });
    virtuosoMock.scrollToIndex.mockClear();

    // The distance to the bottom can grow before the next render without user input.
    act(() => {
      atBottomStateChange(false);
      totalListHeightChanged(1650);
      totalListHeightChanged(1700);
      vi.advanceTimersByTime(32);
    });
    expect(virtuosoMock.scrollToIndex).toHaveBeenCalledExactlyOnceWith({
      index: 'LAST', align: 'end', behavior: 'auto',
    });

    virtuosoMock.scrollToIndex.mockClear();
    // An upward scroll before the resize frame cancels the follow.
    act(() => totalListHeightChanged(1800));
    fireEvent.scroll(scroller, { target: { scrollTop: 450 } });
    act(() => vi.advanceTimersByTime(32));
    expect(virtuosoMock.scrollToIndex).not.toHaveBeenCalled();

    fireEvent.scroll(scroller, { target: { scrollTop: 1000 } });
    act(() => {
      totalListHeightChanged(1850);
      vi.advanceTimersByTime(32);
    });
    expect(virtuosoMock.scrollToIndex).toHaveBeenCalledOnce();
  });

  it('resumes bottom following as soon as the user returns to the latest message', () => {
    vi.useFakeTimers();
    const ref = createRef<ScrollPanelHandle>();
    render(
      <ScrollPanel
        ref={ref}
        items={[message('first'), message('second')]}
        itemContent={(_index, item) => <span>{item.message.content}</span>}
        hasNextPage={false}
        isFetchingNextPage={false}
        onLoadMore={() => {}}
      />
    );

    const { totalListHeightChanged } = virtuosoMock.props as {
      totalListHeightChanged: (_height: number) => void;
    };
    act(() => ref.current?.scrollToIndex(0));
    act(() => ref.current?.scrollToBottom({ smooth: false }));
    virtuosoMock.scrollToIndex.mockClear();
    act(() => {
      totalListHeightChanged(1200);
      vi.advanceTimersByTime(32);
    });
    expect(virtuosoMock.scrollToIndex).toHaveBeenCalledExactlyOnceWith({
      index: 'LAST', align: 'end', behavior: 'auto',
    });
  });

  it('requests older messages from the top edge and reports bottom state changes', () => {
    const onLoadMore = vi.fn();
    const onAtBottomChange = vi.fn();
    render(
      <ScrollPanel
        items={[message('only')]}
        itemContent={(_index, item) => <span>{item.message.content}</span>}
        hasNextPage
        isFetchingNextPage={false}
        onLoadMore={onLoadMore}
        onAtBottomChange={onAtBottomChange}
      />
    );

    const props = virtuosoMock.props as {
      atBottomStateChange: (_atBottom: boolean) => void;
    };
    act(() => props.atBottomStateChange(false));
    const scroller = screen.getByTestId('virtuoso');
    fireEvent.scroll(scroller, { target: { scrollTop: 250 } });
    fireEvent.scroll(scroller, { target: { scrollTop: 20 } });

    expect(onAtBottomChange).toHaveBeenCalledWith(false);
    expect(onLoadMore).toHaveBeenCalledOnce();
  });

  it('loads again on an upward wheel at the top even if the rendered turn stays the same', () => {
    const onLoadMore = vi.fn();
    const panel = (isFetchingNextPage: boolean) => (
      <ScrollPanel
        items={[message('same-turn')]}
        itemContent={(_index, item) => <span>{item.message.content}</span>}
        hasNextPage
        isFetchingNextPage={isFetchingNextPage}
        onLoadMore={onLoadMore}
      />
    );
    const view = render(panel(false));
    const scroller = screen.getByTestId('virtuoso');

    fireEvent.wheel(scroller, { deltaY: 120 });
    fireEvent.wheel(scroller, { deltaY: -120, ctrlKey: true });
    expect(onLoadMore).not.toHaveBeenCalled();
    fireEvent.wheel(scroller, { deltaY: -120 });
    view.rerender(panel(true));
    fireEvent.wheel(scroller, { deltaY: -120 });
    expect(onLoadMore).toHaveBeenCalledOnce();
    view.rerender(panel(false));
    fireEvent.wheel(scroller, { deltaY: -120 });
    expect(onLoadMore).toHaveBeenCalledTimes(2);
  });

  it('does not request another page while a top-edge request is pending', () => {
    const onLoadMore = vi.fn();
    render(
      <ScrollPanel
        items={[message('only')]}
        itemContent={(_index, item) => <span>{item.message.content}</span>}
        hasNextPage
        isFetchingNextPage
        onLoadMore={onLoadMore}
      />
    );

    const scroller = screen.getByTestId('virtuoso');
    fireEvent.scroll(scroller, { target: { scrollTop: 250 } });
    fireEvent.scroll(scroller, { target: { scrollTop: 0 } });
    fireEvent.wheel(scroller, { deltaY: -120 });

    expect(onLoadMore).not.toHaveBeenCalled();
  });

  it('shifts firstItemIndex when older pages are prepended and keeps it on append', () => {
    const itemContent = (_index: number, item: GroupedMessage) => (
      <span>{item.message.content}</span>
    );
    const props = () =>
      virtuosoMock.props as { firstItemIndex: number };
    const view = render(
      <ScrollPanel
        items={[message('b'), message('c')]}
        itemContent={itemContent}
        hasNextPage
        isFetchingNextPage={false}
        onLoadMore={() => {}}
      />
    );
    const initialFirst = props().firstItemIndex;

    view.rerender(
      <ScrollPanel
        items={[message('a'), message('b'), message('c')]}
        itemContent={itemContent}
        hasNextPage
        isFetchingNextPage={false}
        onLoadMore={() => {}}
      />
    );
    const prependedFirst = props().firstItemIndex;
    expect(prependedFirst).toBe(initialFirst - 1);

    view.rerender(
      <ScrollPanel
        items={[message('a'), message('b'), message('c'), message('d')]}
        itemContent={itemContent}
        hasNextPage
        isFetchingNextPage={false}
        onLoadMore={() => {}}
      />
    );
    expect(props().firstItemIndex).toBe(prependedFirst);
  });

  it('follows appended messages only while the reader is at the bottom', () => {
    vi.useFakeTimers();
    const panel = (items: GroupedMessage[]) => (
      <ScrollPanel
        items={items}
        itemContent={(_index, item) => <span>{item.message.content}</span>}
        hasNextPage={false}
        isFetchingNextPage={false}
        onLoadMore={() => {}}
      />
    );

    const followResize = () => {
      const props = virtuosoMock.props as { totalListHeightChanged: (_height: number) => void };
      act(() => {
        props.totalListHeightChanged(1200);
        vi.advanceTimersByTime(32);
      });
    };
    const view = render(panel([message('first')]));
    const scroller = screen.getByTestId('virtuoso');
    Object.defineProperties(scroller, {
      scrollHeight: { value: 1200 },
      clientHeight: { value: 500 },
    });
    fireEvent.scroll(scroller, { target: { scrollTop: 700 } });
    virtuosoMock.scrollToIndex.mockClear();
    view.rerender(panel([message('first'), message('second')]));
    followResize();
    expect(virtuosoMock.scrollToIndex).toHaveBeenCalledOnce();
    virtuosoMock.scrollToIndex.mockClear();
    fireEvent.scroll(scroller, { target: { scrollTop: 350 } });
    view.rerender(panel([message('first'), message('second'), message('third')]));
    followResize();
    expect(virtuosoMock.scrollToIndex).not.toHaveBeenCalled();
  });

  it('hides the jump rail for a short conversation', () => {
    render(
      <ScrollPanel
        items={[message('a'), message('b'), message('c')]}
        itemContent={(_index, item) => <span>{item.message.content}</span>}
        hasNextPage={false}
        isFetchingNextPage={false}
        onLoadMore={() => {}}
      />
    );

    expect(screen.queryByTestId('timeline-rail')).toBeNull();
  });

  it('widens the rail dashes for the reported range and jumps on click', () => {
    render(
      <ScrollPanel
        items={Array.from({ length: 8 }, (_e, i) => message(`$${i}`))}
        itemContent={(_index, item) => <span>{item.message.content}</span>}
        hasNextPage={false}
        isFetchingNextPage={false}
        onLoadMore={() => {}}
      />
    );

    const firstItemIndex = (virtuosoMock.props as { firstItemIndex: number }).firstItemIndex;
    const props = virtuosoMock.props as {
      rangeChanged: (_range: { startIndex: number; endIndex: number }) => void;
    };
    expect(screen.getByTestId('rail-tick-5')).toHaveClass('w-2');

    act(() => props.rangeChanged({ startIndex: firstItemIndex + 4, endIndex: firstItemIndex + 6 }));
    expect(screen.getByTestId('rail-tick-5')).toHaveClass('w-3.5');

    fireEvent.click(screen.getByTestId('rail-tick-2'));
    expect(virtuosoMock.scrollToIndex).toHaveBeenCalledWith({
      index: 2,
      align: 'center',
      behavior: 'smooth',
    });
  });
});
