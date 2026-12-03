'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight, Lightbulb, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EventDebugInfo } from '@/components/dashboard/event-debug-info';
import { $t } from '@/lib/i18n';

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
  /** Rendered as a step inside the run-process disclosure (no inner fold). */
  embedded?: boolean;
}

export function ThinkingCard({
  title,
  content,
  isStreaming,
  eventId,
  revisionCount,
  embedded,
}: ThinkingCardProps) {
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const open = userOpen ?? Boolean(isStreaming);
  const resolvedTitle = title ?? $t('components.dashboard.sections.chat.thinking-card.ThinkingCard.1');

  if (embedded) {
    return (
      <div className="px-1 py-0.5">
        <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-muted-foreground">
          {isStreaming ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-emerald-500" aria-hidden="true" />
          ) : (
            <Lightbulb className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          <span className="truncate">{resolvedTitle}</span>
          {isStreaming && (
            <span className="text-xs text-emerald-500 animate-pulse">{$t('components.dashboard.sections.chat.thinking-card.ThinkingCard.2')}</span>
          )}
        </div>
        <pre className={`mt-1 whitespace-pre-wrap font-mono text-xs text-muted-foreground ${isStreaming ? 'animate-pulse' : ''}`}>
          {content || (isStreaming ? $t('components.dashboard.sections.chat.thinking-card.ThinkingCard.3') : '')}
        </pre>
        {eventId && (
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
            <span className="text-xs text-emerald-500 animate-pulse">{$t('components.dashboard.sections.chat.thinking-card.ThinkingCard.4')}</span>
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
            {content || (isStreaming ? $t('components.dashboard.sections.chat.thinking-card.ThinkingCard.5') : '')}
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
