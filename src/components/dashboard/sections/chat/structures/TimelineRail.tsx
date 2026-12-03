'use client';

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  useId,
} from 'react';
import { createPortal } from 'react-dom';
import type { DisplayMessage } from '@/hooks/use-matrix';
import type { GroupedMessage } from '../grouper/MainGrouper';
import { formatMessageTime } from '../format';
import { interactionActivity } from '../confirmation-reply';
import { $t, getLocale } from '@/lib/i18n';

export interface TimelineRailHandle {
  /** Reports the data indices currently rendered in the viewport. */
  setRange: (_startIndex: number, _endIndex: number) => void;
}

interface TimelineRailProps {
  items: GroupedMessage[];
  onJump: (_index: number) => void;
}

/** A short conversation does not need a jump rail. */
const MIN_ITEMS = 6;
/** Dash height and the fixed gap between dashes: the rail keeps this pitch. */
const TICK_HEIGHT = 2;
const TICK_GAP = 10;
const TICK_PITCH = TICK_HEIGHT + TICK_GAP;
/** Past this many dashes the buckets stop getting finer. */
const MAX_TICKS = 120;
/** Used before the rail has been measured (SSR, jsdom, first paint). */
const UNMEASURED_TICKS = 40;

interface RailTick {
  index: number;
  count: number;
  label: string;
  unread: boolean;
  message: DisplayMessage | null;
}

/**
 * Dash count follows the rail height so the pitch stays constant: a tall
 * scroller gets a denser map instead of a handful of dashes stretched apart,
 * and the column never overflows its container.
 */
export function tickLimitFor(railHeight: number): number {
  if (railHeight <= 0) return UNMEASURED_TICKS;
  return Math.max(1, Math.min(MAX_TICKS, Math.floor((railHeight + TICK_GAP) / TICK_PITCH)));
}

function messageOf(item: GroupedMessage): DisplayMessage | null {
  const entry = item as unknown as { gm?: GroupedMessage; message?: DisplayMessage };
  return entry.gm?.message ?? entry.message ?? null;
}

function isReadMarker(item: GroupedMessage): boolean {
  return (item as unknown as { kind?: string }).kind === 'read-marker';
}

/**
 * The rail is a position map, not a 1:1 message list: rooms longer than the
 * dash budget are bucketed so one dash stands for a stretch of messages.
 */
function buildTicks(items: GroupedMessage[], tickLimit: number): RailTick[] {
  if (items.length < MIN_ITEMS) return [];
  const bucketSize = Math.max(1, Math.ceil(items.length / Math.min(items.length, tickLimit)));
  const ticks: RailTick[] = [];

  for (let start = 0; start < items.length; start += bucketSize) {
    const end = Math.min(start + bucketSize, items.length);
    const slice = items.slice(start, end);
    const unread = slice.some(isReadMarker);
    const first = slice.map(messageOf).find((message) => message !== null);
    const span = end - start;
    const label = unread
      ? $t('components.dashboard.sections.chat.structures.TimelineRail.buildTicks.1')
      : first
        ? `${first.senderShort} · ${formatMessageTime(first.timestamp)}${span > 1 ? $t('components.dashboard.sections.chat.structures.TimelineRail.buildTicks.2', span) : ''}`
        : $t('components.dashboard.sections.chat.structures.TimelineRail.buildTicks.3', start + 1);
    ticks.push({ index: start, count: span, label, unread, message: first ?? null });
  }

  return ticks;
}

/**
 * Qoder-style scroll rail: one dash per stretch of the conversation, the
 * dashes covering the current viewport widen, and a dash is clickable.
 */
export const TimelineRail = forwardRef<TimelineRailHandle, TimelineRailProps>(function TimelineRail(
  { items, onJump },
  ref
) {
  const [range, setRange] = useState<{ start: number; end: number } | null>(null);
  const [railHeight, setRailHeight] = useState(0);
  const railRef = useRef<HTMLElement>(null);
  const previewId = useId();
  const [preview, setPreview] = useState<{ index: number; top: number; right: number } | null>(null);
  const mounted = items.length >= MIN_ITEMS;

  useImperativeHandle(ref, () => ({
    setRange: (start, end) => {
      setRange((previous) =>
        previous && previous.start === start && previous.end === end
          ? previous
          : { start, end }
      );
    },
  }), []);

  // The rail spans the scroller height, so it only needs re-measuring when it
  // mounts or the panel resizes.
  useEffect(() => {
    const element = railRef.current;
    if (!element) return;
    setRailHeight(element.clientHeight);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setRailHeight(element.clientHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, [mounted]);

  const ticks = useMemo(() => buildTicks(items, tickLimitFor(railHeight)), [items, railHeight]);

  const jump = useCallback((index: number) => onJump(index), [onJump]);
  const showPreview = (index: number, element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    setPreview({ index, top: Math.min(Math.max(rect.top, 8), window.innerHeight - 180), right: window.innerWidth - rect.left + 12 });
  };

  if (ticks.length === 0) return null;
  const previewTick = preview ? ticks.find(tick => tick.index === preview.index) : undefined;

  return (
    <><nav
      ref={railRef}
      aria-label={$t('components.dashboard.sections.chat.structures.TimelineRail.TimelineRail.1')}
      data-testid="timeline-rail"
      style={{ gap: `${TICK_GAP}px` }}
      className="pointer-events-none absolute inset-y-3 right-1.5 z-10 flex w-3.5 flex-col items-center overflow-hidden"
    >
      {ticks.map((tick, tickIndex) => {
        const last = tick.index + tick.count - 1;
        const active = range !== null && range.start <= last && range.end >= tick.index;
        const tone = tick.unread
          ? active
            ? 'w-3.5 bg-primary'
            : 'w-2 bg-primary/45 hover:w-3.5 hover:bg-primary/75'
          : active
            ? 'w-3.5 bg-muted-foreground/70'
            : 'w-2 bg-muted-foreground/25 hover:w-3.5 hover:bg-muted-foreground/55';
        return (
          <button
            key={tick.index}
            type="button"
            aria-label={tick.label}
            aria-describedby={preview?.index === tick.index ? previewId : undefined}
            data-testid={`rail-tick-${tickIndex}`}
            onClick={() => jump(tick.index)}
            onMouseEnter={(event) => showPreview(tick.index, event.currentTarget)}
            onMouseLeave={() => setPreview(null)}
            onFocus={(event) => showPreview(tick.index, event.currentTarget)}
            onBlur={() => setPreview(null)}
            style={{ height: `${TICK_HEIGHT}px` }}
            className={`relative pointer-events-auto shrink-0 cursor-pointer rounded-full transition-all duration-200 ease-out before:absolute before:-inset-y-[5px] before:-inset-x-1 ${tone}`}
          />
        );
      })}
    </nav>
      {preview && previewTick && createPortal(
        <div id={previewId} role="tooltip" style={{ top: preview.top, right: preview.right }} className="pointer-events-none fixed z-50 w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-popover p-3 text-popover-foreground shadow-md">
          <div className="mb-2 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <span>{previewTick.message?.senderShort ?? previewTick.label}</span>
            {previewTick.message && <time dateTime={new Date(previewTick.message.timestamp).toISOString()}>{new Date(previewTick.message.timestamp).toLocaleString(getLocale(), { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}</time>}
          </div>
          <p className="line-clamp-4 whitespace-pre-wrap break-words text-sm">{previewTick.message ? interactionActivity(previewTick.message.content, previewTick.message.rawContent, previewTick.message.isMe) ?? previewTick.message.content : previewTick.label}</p>
          <p className="mt-2 text-xs text-muted-foreground">{$t('components.dashboard.sections.chat.structures.TimelineRail.TimelineRail.3', previewTick.count > 1 ? $t('components.dashboard.sections.chat.structures.TimelineRail.TimelineRail.2', previewTick.count) : '')}</p>
        </div>, document.body,
      )}
    </>
  );
});
