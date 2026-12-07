'use client';

import { useDashboardLocale } from '@/lib/dashboard-locale';
import { useState } from 'react';
import { ChevronDown, ChevronRight, Lightbulb, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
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
  animate?: boolean;
}

export function ThinkingCard({
  title,
  content,
  isStreaming,
  eventId,
  revisionCount,
  embedded,
  animate = false,
}: ThinkingCardProps) {
  const { t: translate } = useDashboardLocale();
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const open = userOpen ?? Boolean(isStreaming);
  const resolvedTitle = title ?? translate('思考过程');
  const visibleContent = useProgressiveChatText(content, animate);

  if (embedded) {
    const expanded = userOpen ?? (animate || isStreaming === true);
    return (
      <div className="px-1 py-0.5">
        <button type="button" onClick={() => setUserOpen(!expanded)} aria-expanded={expanded}
          className="flex w-full items-center justify-between gap-2 rounded px-0.5 text-left text-xs font-medium text-foreground hover:bg-muted/50">
          <span className="truncate">{resolvedTitle}</span>
          {expanded ? <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" /> : <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden="true" />}
        </button>
        <p className={`mt-0.5 whitespace-pre-wrap break-words text-xs leading-5 text-muted-foreground ${expanded ? '' : 'line-clamp-2'}`}
          data-chat-revealing={visibleContent !== content || undefined}>
          {visibleContent || (isStreaming && !content ? translate('正在思考...') : '')}
        </p>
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
            <span className="text-xs text-emerald-500 animate-pulse">{translate('思考中...')}</span>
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
            {content || (isStreaming ? translate('正在思考...') : '')}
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
