'use client';

import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso';
import { CHAT_COLUMN_CLASS } from '../layout';
import type { GroupedMessage } from '../grouper/MainGrouper';
import { TimelineRail, type TimelineRailHandle } from './TimelineRail';

export interface ScrollPanelHandle {
  scrollToBottom: (_options?: { smooth?: boolean }) => void;
  scrollToIndex: (_index: number, _options?: { smooth?: boolean }) => void;
  /** Scrolls the first timeline item whose key matches (read-marker divider, message id/event id). */
  scrollToItem: (_key: string) => void;
}

interface ScrollPanelProps {
  items: GroupedMessage[];
  itemContent: (_index: number, _item: GroupedMessage) => React.ReactNode;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  onLoadMore: () => void;
  loading?: boolean;
  emptyContent?: React.ReactNode;
  className?: string;
  /** Called whenever the scroller enters or leaves the bottom (sticky) position. */
  onAtBottomChange?: (_atBottom: boolean) => void;
}

/**
 * How close to the bottom counts as "at bottom". While the user is within this
 * window new messages keep the list pinned to the latest message; scrolling
 * further up pauses the auto-follow (matching the v1.2.0 behavior).
 */
const BOTTOM_THRESHOLD = 100;
const HISTORY_THRESHOLD = 24;

/**
 * Virtualized lists identify items by number, not by React key. When a page
 * of older messages is prepended the numbers shift, so Virtuoso must be told
 * through `firstItemIndex`; otherwise the viewport jumps to the top and the
 * scroll position appears to "stick" or get lost.
 */
const FIRST_ITEM_INDEX = 1_000_000;

/**
 * A programmatic jump (rail dash, reply anchor, unread divider) animates for a
 * few hundred milliseconds. Until it lands, the list still reports "at bottom",
 * so an appended message would re-pin the view to the latest message and drag
 * the user back down. Bottom-follow stays suppressed for this window after a jump.
 */
const JUMP_FOLLOW_WINDOW_MS = 900;

function keyOf(item: GroupedMessage, index: number): string {
  const timelineItem = item as unknown as { key?: string; gm?: GroupedMessage };
  const message = timelineItem.gm?.message ?? item.message;
  return String(timelineItem.key ?? timelineItem.gm?.renderKey ?? item.renderKey ?? message?.executionStartId ?? message?.id ?? index);
}

/**
 * Virtualized timeline that preserves the chat behavior: a freshly opened room
 * lands on the latest message, appended messages follow only while pinned to
 * the bottom, and older messages load from the top edge.
 */
export const ScrollPanel = React.forwardRef<ScrollPanelHandle, ScrollPanelProps>(function ScrollPanel(
  {
    items,
    itemContent,
    hasNextPage,
    isFetchingNextPage,
    onLoadMore,
    loading,
    emptyContent,
    className,
    onAtBottomChange,
  },
  ref
) {
  const virtuosoRef = useRef<VirtuosoHandle>(null);
  const railRef = useRef<TimelineRailHandle>(null);
  const atBottomRef = useRef(true);
  const followLatestRef = useRef(true);
  const followFrameRef = useRef<number | null>(null);
  const previousScrollTop = useRef(0);
  const initialMountRef = useRef(true);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jumpWindowUntilRef = useRef(0);
  const [highlightedKey, setHighlightedKey] = useState<string | null>(null);
  const highlightedIndex = highlightedKey === null ? -1 : items.findIndex((item, i) => keyOf(item, i) === highlightedKey);
  const indexStateRef = useRef({ firstIndex: FIRST_ITEM_INDEX, keys: [] as string[] });

  const firstItemIndex = useMemo(() => {
    const keys = items.map(keyOf);
    const state = indexStateRef.current;
    let nextFirst = state.firstIndex;

    // Anchor on the first item that also existed in the previous list so its
    // absolute index (firstItemIndex + position) stays constant. Prepending a
    // page moves the anchor right, lowering firstItemIndex; appending leaves
    // it untouched.
    if (state.keys.length > 0 && keys.length > 0) {
      const previousPositions = new Map<string, number>();
      state.keys.forEach((key, index) => previousPositions.set(key, index));
      for (let index = 0; index < keys.length; index += 1) {
        const previousIndex = previousPositions.get(keys[index]);
        if (previousIndex !== undefined) {
          nextFirst = state.firstIndex + previousIndex - index;
          break;
        }
      }
    }

    const changed =
      nextFirst !== state.firstIndex ||
      state.keys.length !== keys.length ||
      state.keys[0] !== keys[0] ||
      state.keys[state.keys.length - 1] !== keys[keys.length - 1];
    if (changed) indexStateRef.current = { firstIndex: nextFirst, keys };

    return nextFirst;
  }, [items]);

  const handleAtBottomChange = useCallback((atBottom: boolean) => {
    if (atBottomRef.current !== atBottom) {
      atBottomRef.current = atBottom;
      onAtBottomChange?.(atBottom);
    }
  }, [onAtBottomChange]);

  const requestEarlier = () => {
    if (hasNextPage && !isFetchingNextPage) {
      followLatestRef.current = false;
      onLoadMore();
    }
  };
  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    // An upward wheel gesture at the edge may not change scrollTop.
    if (!event.ctrlKey && event.deltaY < 0 && event.currentTarget.scrollTop <= HISTORY_THRESHOLD) {
      requestEarlier();
    }
  };

  // A freshly opened room should land on the unread divider when one exists
  // (read position behind the latest message) and otherwise on the latest
  // message. Landing on the divider must NOT push the read position forward,
  // so the initial mount never reports "at bottom" while a divider is shown.
  useEffect(() => {
    if (items.length === 0 || !initialMountRef.current) return;
    initialMountRef.current = false;
    const markerIndex = items.findIndex(
      (item) => (item as unknown as { kind?: string }).kind === 'read-marker'
    );
    if (markerIndex >= 0) {
      virtuosoRef.current?.scrollToIndex({ index: markerIndex, align: 'start' });
      atBottomRef.current = false;
      followLatestRef.current = false;
    } else {
      virtuosoRef.current?.scrollToIndex({ index: items.length - 1, align: 'end' });
      atBottomRef.current = true;
    }
  }, [items]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      if (followFrameRef.current !== null) cancelAnimationFrame(followFrameRef.current);
    };
  }, []);

  const isFollowingLatest = () =>
    followLatestRef.current && Date.now() >= jumpWindowUntilRef.current;

  const followGrowingMessage = () => {
    if (initialMountRef.current || !isFollowingLatest() || followFrameRef.current !== null) return;
    followFrameRef.current = requestAnimationFrame(() => {
      followFrameRef.current = null;
      if (isFollowingLatest()) {
        virtuosoRef.current?.scrollToIndex({ index: 'LAST', align: 'end', behavior: 'auto' });
      }
    });
  };

  const highlightIndex = useCallback((index: number) => {
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    setHighlightedKey(keyOf(items[index], index));
    highlightTimerRef.current = setTimeout(() => setHighlightedKey(null), 1300);
  }, [items]);

  // Virtuoso reports indices in the shifted space; the rail speaks data indices.
  const toDataIndex = useCallback(
    (index: number) => {
      const shifted = index >= firstItemIndex ? index - firstItemIndex : index;
      return Math.min(Math.max(shifted, 0), Math.max(items.length - 1, 0));
    },
    [firstItemIndex, items.length]
  );

  const handleRangeChanged = useCallback(
    (range: { startIndex: number; endIndex: number }) => {
      railRef.current?.setRange(toDataIndex(range.startIndex), toDataIndex(range.endIndex));
    },
    [toDataIndex]
  );

  const jumpToIndex = useCallback(
    (index: number, options?: { smooth?: boolean }) => {
      if (index < 0 || index >= items.length) return;
      // Leaving the bottom is an explicit user intent: report it before the
      // animation starts, while the list still measures itself at the bottom.
      handleAtBottomChange(false);
      followLatestRef.current = false;
      jumpWindowUntilRef.current = Date.now() + JUMP_FOLLOW_WINDOW_MS;
      virtuosoRef.current?.scrollToIndex({ index, align: 'center', behavior: options?.smooth === false ? 'auto' : 'smooth' });
      highlightIndex(index);
    },
    [handleAtBottomChange, highlightIndex, items.length]
  );

  useImperativeHandle(ref, () => ({
    scrollToBottom: (_options = { smooth: true }) => {
      if (items.length === 0) return;
      virtuosoRef.current?.scrollToIndex({
        index: items.length - 1,
        align: 'end',
        behavior: _options.smooth ? 'smooth' : 'auto',
      });
      atBottomRef.current = true;
      followLatestRef.current = true;
      jumpWindowUntilRef.current = 0;
      onAtBottomChange?.(true);
    },
    scrollToIndex: jumpToIndex,
    scrollToItem: (key: string) => {
      const index = items.findIndex((item) => {
        const t = item as unknown as { key?: string; gm?: GroupedMessage };
        return (
          t.key === key ||
          t.gm?.message.id === key ||
          (item as { message?: { id: string } }).message?.id === key
        );
      });
      jumpToIndex(index);
    },
  }), [items, jumpToIndex, onAtBottomChange]);

  if (loading && items.length === 0) {
    return (
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {Array.from({ length: 8 }).map((_e, i) => (
          <div key={i} className={`mx-auto flex w-full ${CHAT_COLUMN_CLASS} gap-3`}>
            <div className="w-[30px] h-[30px] rounded-[9px] bg-muted animate-pulse shrink-0" />
            <div className="flex-1 space-y-2">
              <div className="h-3 w-20 bg-muted rounded animate-pulse" />
              <div className="h-16 w-3/4 bg-muted rounded-lg animate-pulse" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (items.length === 0 && !loading) {
    return (
      <div className="flex-1 overflow-y-auto flex items-center justify-center" onWheel={handleWheel}>
        {emptyContent || (
          <div className="text-center text-muted-foreground">
            <p>暂无消息</p>
            <p className="text-xs mt-1">发送第一条消息开始对话</p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <span className="sr-only" aria-live="polite">
        {highlightedIndex < 0 ? '' : `已定位到第 ${highlightedIndex + 1} 条消息`}
      </span>
      <Virtuoso
        ref={virtuosoRef}
        className={`flex-1 min-h-0 overscroll-contain custom-scrollbar ${className ?? ''}`}
        data={items}
        firstItemIndex={firstItemIndex}
        computeItemKey={(index, item) => keyOf(item, index)}
        itemContent={(index, item) => {
          // Virtuoso reports offsets in the shifted space (data index +
          // firstItemIndex), while scrollToIndex expects data indices.
          const dataIndex = index >= firstItemIndex ? index - firstItemIndex : index;
          return (
            <div
              data-timeline-index={dataIndex}
              data-chat-timeline-item
              data-chat-jump-highlight={highlightedIndex === dataIndex ? '' : undefined}
              className={`mx-auto w-full ${CHAT_COLUMN_CLASS} px-4 py-0.5`}
            >
              {itemContent(dataIndex, item)}
            </div>
          );
        }}
        increaseViewportBy={{ top: 600, bottom: 600 }}
        atBottomThreshold={BOTTOM_THRESHOLD}
        atBottomStateChange={handleAtBottomChange}
        rangeChanged={handleRangeChanged}
        totalListHeightChanged={followGrowingMessage}
        onScroll={(event) => {
          const { scrollTop: top, scrollHeight, clientHeight } = event.currentTarget;
          const movingUp = top < previousScrollTop.current;
          const nearBottom = scrollHeight - clientHeight - top <= BOTTOM_THRESHOLD;
          if (movingUp && !nearBottom) followLatestRef.current = false;
          if (top > previousScrollTop.current && nearBottom) followLatestRef.current = true;
          previousScrollTop.current = top;
          if (movingUp && top <= HISTORY_THRESHOLD) requestEarlier();
        }}
        onWheel={handleWheel}
      />
      <TimelineRail ref={railRef} items={items} onJump={jumpToIndex} />
    </div>
  );
});
