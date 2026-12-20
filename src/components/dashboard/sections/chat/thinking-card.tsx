'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Lightbulb, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { EventDebugInfo } from '@/components/dashboard/event-debug-info';
import { useProgressiveChatText } from './use-progressive-chat-text';

interface ThinkingCardProps {
  title?: string;
  content: string;
  isStreaming?: boolean;
  /** Runtime that produced this thinking block (kept for callers/tooling). */
  runtime?: string | null;
  /** Root Matrix event id, available via the debug affordance (AC-C7). */
  eventId?: string;
  /** Number of m.replace revisions merged into the message. */
  revisionCount?: number;
  /** Rendered as a compact step inside the run-process disclosure. */
  embedded?: boolean;
  compact?: boolean;
  animate?: boolean;
  live?: boolean;
}

export function ThinkingCard({
  title,
  content,
  isStreaming,
  eventId,
  revisionCount,
  embedded,
  compact,
  animate = false,
  live = false,
}: ThinkingCardProps) {
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const open = userOpen ?? Boolean(isStreaming);
  const resolvedTitle = title ?? '思考过程';
  const visibleContent = useProgressiveChatText(content, animate, live);
  const preview = useRef<HTMLSpanElement>(null);
  const previewLive = embedded && !userOpen && (animate || isStreaming);

  useEffect(() => {
    if (preview.current) preview.current.scrollLeft = previewLive ? preview.current.scrollWidth : 0;
  }, [previewLive, visibleContent]);

  if (compact) {
    return (
      <Popover>
        <PopoverTrigger asChild>
          <Button type="button" variant="ghost" size="icon" aria-label={resolvedTitle} title={resolvedTitle}
            onClick={event => event.stopPropagation()} className="size-6 shrink-0 self-center text-muted-foreground">
            <Lightbulb className="size-3" aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" aria-label={resolvedTitle}
          onClick={event => event.stopPropagation()}
          className="max-h-[40dvh] w-80 max-w-[calc(100vw-2rem)] overflow-y-auto whitespace-pre-wrap break-words text-xs text-muted-foreground">
          {content}
        </PopoverContent>
      </Popover>
    );
  }

  if (embedded) {
    const expanded = userOpen === true;
    return (
      <div className="min-w-0">
        <button type="button" onClick={() => setUserOpen(!expanded)} aria-expanded={expanded}
          aria-label={resolvedTitle}
          className="flex min-h-[var(--step,2rem)] w-full min-w-0 items-center justify-between gap-2 rounded px-1 text-left text-xs text-muted-foreground hover:bg-muted/50">
          <Lightbulb className="size-4 shrink-0" aria-hidden="true" />
          <span className="w-[var(--operation)] shrink-0 font-semibold text-foreground">思考</span>
          <span ref={preview} className={`min-w-0 flex-1 ${expanded ? 'break-words whitespace-pre-wrap'
            : previewLive ? 'overflow-hidden whitespace-nowrap' : 'truncate'}`}
            data-chat-revealing={visibleContent !== content || undefined}>
            {visibleContent || (isStreaming && !content ? '正在思考…' : '')}
          </span>
          {expanded ? <ChevronDown className="ml-[var(--timing)] size-4 shrink-0" aria-hidden="true" /> : <ChevronRight className="ml-[var(--timing)] size-4 shrink-0" aria-hidden="true" />}
        </button>
        {expanded && eventId && (
          <div className="mt-2">
            <EventDebugInfo eventId={eventId} revisionCount={revisionCount} />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="my-2 rounded-lg border border-border/60 bg-muted/30 overflow-hidden">
      <Button
        variant="ghost"
        size="sm"
        className="w-full justify-between px-3 py-2 h-auto"
        onClick={() => setUserOpen((previous) => !(previous ?? Boolean(isStreaming)))}
        aria-expanded={open}
      >
        <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground min-w-0">
          {isStreaming ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-500" />
          ) : (
            <Lightbulb className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span className="truncate">{resolvedTitle}</span>
          {isStreaming && (
            <span className="text-xs text-emerald-500 animate-pulse">思考中...</span>
          )}
        </span>
        {open ? (
          <ChevronDown className="w-4 h-4 text-muted-foreground" />
        ) : (
          <ChevronRight className="w-4 h-4 text-muted-foreground" />
        )}
      </Button>
      {open && (
        <div className="px-3 pb-3">
          <pre className={`text-xs whitespace-pre-wrap font-mono text-muted-foreground ${isStreaming ? 'animate-pulse' : ''}`}>
            {content || (isStreaming ? '正在思考...' : '')}
          </pre>
          {eventId && (
            <div className="mt-2">
              <EventDebugInfo eventId={eventId} revisionCount={revisionCount} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
