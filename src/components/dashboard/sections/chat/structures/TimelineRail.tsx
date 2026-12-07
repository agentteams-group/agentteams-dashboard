'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale } from '@/lib/dashboard-locale';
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
import { isAgentPlaceholderBody, normalizeToBlocks } from '@/lib/a2ui/normalize';
import type { GroupedMessage } from '../grouper/MainGrouper';
import { formatMessageTime } from '../format';
import { interactionActivity } from '../confirmation-reply';
import type { TimelineItem } from './TimelinePanel';

export interface TimelineRailHandle {
  /** Reports the data indices currently rendered in the viewport. */
  setRange: (_startIndex: number, _endIndex: number) => void;
}

interface TimelineRailProps {
  items: (TimelineItem | GroupedMessage)[];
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
  entries: RailEntry[];
  label: string;
  unread: boolean;
  message: DisplayMessage | null;
}

interface RailEntry {
  index: number;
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

function messageForRail(message: DisplayMessage): DisplayMessage | null {
  if (message.isMe) return message;
  if (message.isStreaming || message.turnState === 'pending' || message.turnState === 'running') return null;
  if (message.mediaUrl) return message;
  if (!message.precomputedBlocks && (message.type === 'm.notice' || message.rawContent?.['org.agentteams.progress_only'] === true)) return null;

  const blocks = message.precomputedBlocks ?? normalizeToBlocks({
    body: message.content,
    formattedBody: message.formattedContent,
    content: message.rawContent ?? {},
    isStreaming: false,
    isMine: false,
    runtime: message.runtime,
  });
  const content = blocks.flatMap(block => (
    block.type === 'text' && !block.inProcess && !block.isStreaming
      && block.text?.trim() && !isAgentPlaceholderBody(block.text) ? [block.text] : []
  )).join('\n\n');
  if (content) return content === message.content ? message : { ...message, content };
  if (blocks.some(block => !block.inProcess && (block.type === 'attachment' || block.type === 'file_refs'))) return message;
  return null;
}

/**
 * The rail is a position map, not a 1:1 message list: rooms longer than the
 * dash budget are bucketed so one dash stands for a stretch of messages.
 */
function buildTicks(entries: RailEntry[], tickLimit: number): RailTick[] {
  const bucketSize = Math.max(1, Math.ceil(entries.length / tickLimit));
  const ticks: RailTick[] = [];

  for (let start = 0; start < entries.length; start += bucketSize) {
    const slice = entries.slice(start, start + bucketSize);
    const marker = slice.find(entry => entry.message === null);
    const first = (marker ?? slice[0]).message;
    const span = slice.length;
    const unread = marker !== undefined;
    const label = unread
      ? tr('未读消息')
      : first
        ? `${first.senderShort} · ${formatMessageTime(first.timestamp)}${span > 1 ? tr('（{1} 条）', { 1: span }) : ''}`
        : tr('第 {1} 条', { 1: start + 1 });
    ticks.push({ index: (marker ?? slice[0]).index, entries: slice, label, unread, message: first });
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
  const { t: translate } = useDashboardLocale();
  const [range, setRange] = useState<{ start: number; end: number } | null>(null);
  const [railHeight, setRailHeight] = useState(0);
  const railRef = useRef<HTMLElement>(null);
  const previewId = useId();
  const [preview, setPreview] = useState<{ index: number; top: number; right: number } | null>(null);
  // Keep the original indices so filtering the rail never retargets a jump.
  const entries = useMemo(() => items.flatMap((item, index): RailEntry[] => {
    if ('kind' in item && item.kind === 'read-marker') return [{ index, message: null }];
    const message = messageForRail('kind' in item ? item.gm.message : item.message);
    return message ? [{ index, message }] : [];
  }), [items]);
  const mounted = entries.length >= MIN_ITEMS;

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

  const ticks = useMemo(() => mounted ? buildTicks(entries, tickLimitFor(railHeight)) : [], [entries, mounted, railHeight]);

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
      aria-label={translate('会话导航')}
      data-testid="timeline-rail"
      style={{ gap: `${TICK_GAP}px` }}
      className="pointer-events-none absolute inset-y-3 right-1.5 z-10 flex w-3.5 flex-col items-center overflow-hidden"
    >
      {ticks.map((tick, tickIndex) => {
        const active = range !== null && tick.entries.some(({ index }) => range.start <= index && index <= range.end);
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
            {previewTick.message && <time dateTime={new Date(previewTick.message.timestamp).toISOString()}>{new Date(previewTick.message.timestamp).toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}</time>}
          </div>
          <p className="line-clamp-4 whitespace-pre-wrap break-words text-sm">{previewTick.message ? interactionActivity(previewTick.message.content, previewTick.message.rawContent, previewTick.message.isMe) ?? previewTick.message.content : previewTick.label}</p>
          <p className="mt-2 text-xs text-muted-foreground">{translate('点击定位')}{previewTick.entries.length > 1 ? translate(' · 此处包含 {1} 条', { 1: previewTick.entries.length }) : ''}</p>
        </div>, document.body,
      )}
    </>
  );
});
