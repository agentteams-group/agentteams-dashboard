'use client';

import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ChevronDown, ChevronRight, FileCode2, FileSearch, FolderTree, HelpCircle, Search, Terminal, Wrench } from 'lucide-react';
import { EventDebugInfo } from '@/components/dashboard/event-debug-info';
import type { ToolCallPayload } from './index';
import { $t } from '@/lib/i18n';

export interface ToolCallCardProps {
  payload: ToolCallPayload;
  icon: typeof Wrench;
  title: string;
  accent: string;
  detailLabel?: string;
  detail?: unknown;
  /** Runtime that produced this tool call (drives the corner badge). */
  runtime?: string | null;
  /** Root Matrix event id, available via the debug affordance (AC-C7). */
  eventId?: string;
  /** Number of m.replace revisions merged into the message. */
  revisionCount?: number;
  /** Rendered as a step inside the run-process disclosure. */
  embedded?: boolean;
}

function parseArguments(payload: ToolCallPayload): Record<string, unknown> {
  const value = payload.arguments ?? payload.args;
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value;
  if (typeof value !== 'string') return {};
  try {
    const parsed = JSON.parse(value);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed : { value };
  } catch {
    return { value };
  }
}

function displayValue(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function statusLabel(status?: string) {
  // `succeeded` is the v1 runtime protocol spelling; the legacy spellings are
  // kept for heuristic cards.
  if (status === 'success' || status === 'succeeded' || status === 'completed') return $t('components.dashboard.sections.chat.views.toolcalls.tool-call-card.statusLabel.1');
  if (status === 'error' || status === 'failed') return $t('components.dashboard.sections.chat.views.toolcalls.tool-call-card.statusLabel.2');
  if (status === 'running' || status === 'in_progress') return $t('components.dashboard.sections.chat.views.toolcalls.tool-call-card.statusLabel.3');
  return status || $t('components.dashboard.sections.chat.views.toolcalls.tool-call-card.statusLabel.4');
}

function isErrorStatus(status?: string) {
  return status === 'error' || status === 'failed';
}

function isRunningStatus(status?: string) {
  return status === 'running' || status === 'in_progress';
}

/** First error line of a tool result/note, truncated for the collapsed summary. */
function errorSummaryOf(payload: ToolCallPayload): string | null {
  const raw = typeof payload.result === 'string'
    ? payload.result
    : typeof payload.note === 'string'
      ? payload.note
      : null;
  if (!raw) return null;
  const firstLine = raw.split('\n').map((line) => line.trim()).find(Boolean);
  if (!firstLine) return null;
  return firstLine.length > 120 ? `${firstLine.slice(0, 119)}…` : firstLine;
}

function ToolCallCard({ payload, icon: Icon, title, accent, detailLabel, detail, eventId, revisionCount, embedded }: ToolCallCardProps) {
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const open = userOpen ?? (isRunningStatus(payload.status) || payload.isStreaming);
  const args = parseArguments(payload);
  const hasArguments = Object.keys(args).length > 0;
  const hasResult = payload.result !== undefined;
  const hasDetail = detail !== undefined;
  const lowConfidence = payload.confidence === 'low';
  const isError = isErrorStatus(payload.status);
  const isRunning = isRunningStatus(payload.status) || !!payload.isStreaming;
  const errorSummary = isError ? errorSummaryOf(payload) : null;

  return (
    <section
      className={
        embedded
          ? `w-full overflow-hidden rounded-sm border-l-2 ${accent}`
          : `my-2 w-full overflow-hidden rounded-lg border border-l-4 ${accent}`
      }
    >
      <Button
        variant="ghost"
        size="sm"
        className={`h-auto w-full justify-between hover:bg-muted/50 ${embedded ? 'px-2.5 py-1.5' : 'px-3 py-2'}`}
        onClick={() => setUserOpen((previous) => !(previous ?? open))}
        aria-expanded={open}
      >
        <span className="flex min-w-0 items-center gap-2 text-xs font-medium">
          <span className="relative shrink-0">
            <Icon className={`h-3.5 w-3.5 ${isRunning ? 'animate-pulse' : ''}`} aria-hidden="true" />
            {isError && (
              <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-red-500" aria-hidden="true" />
            )}
          </span>
          <span className="truncate">{title}</span>
          <Badge variant={isError ? 'destructive' : isRunning ? 'default' : 'secondary'}>
            {statusLabel(payload.status)}
          </Badge>
          {lowConfidence && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex" aria-label={$t('components.dashboard.sections.chat.views.toolcalls.tool-call-card.ToolCallCard.1')}>
                  <HelpCircle className="h-3 w-3 text-muted-foreground/70" aria-hidden="true" />
                </span>
              </TooltipTrigger>
              <TooltipContent>
                <p className="text-xs">{$t('components.dashboard.sections.chat.views.toolcalls.tool-call-card.ToolCallCard.2')}</p>
              </TooltipContent>
            </Tooltip>
          )}
        </span>
        {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
      </Button>
      {isError && errorSummary && !open && (
        <p
          className={`max-w-full overflow-hidden text-ellipsis whitespace-nowrap border-t border-red-500/10 bg-red-500/5 text-xs text-red-600 ${embedded ? 'px-2.5 py-1.5' : 'px-3 py-1.5'}`}
          data-testid="tool-error-summary"
        >
          {errorSummary}
        </p>
      )}
      {open && (
        <div className={`space-y-2 text-xs ${embedded ? 'px-2.5 pb-2.5' : 'px-3 pb-3'}`}>
          {hasDetail && (
            <ToolValue label={detailLabel || $t('components.dashboard.sections.chat.views.toolcalls.tool-call-card.ToolCallCard.3')} value={detail} kind="detail" />
          )}
          {hasArguments && <ToolValue label={$t('components.dashboard.sections.chat.views.toolcalls.tool-call-card.ToolCallCard.4')} value={args} kind="in" />}
          {hasResult && <ToolValue label={$t('components.dashboard.sections.chat.views.toolcalls.tool-call-card.ToolCallCard.5')} value={payload.result} kind={isError ? 'out-error' : 'out'} />}
          {typeof payload.note === 'string' && payload.note && (
            <p className="text-xs text-muted-foreground whitespace-pre-wrap">{payload.note}</p>
          )}
          {eventId && <EventDebugInfo eventId={eventId} revisionCount={revisionCount} />}
        </div>
      )}
    </section>
  );
}

function ToolValue({ label, value, kind }: { label: string; value: unknown; kind?: 'in' | 'out' | 'out-error' | 'detail' }) {
  const badge =
    kind === 'in'
      ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20'
      : kind === 'out-error'
        ? 'bg-red-500/10 text-red-600 border-red-500/20'
        : 'bg-sky-500/10 text-sky-600 border-sky-500/20';
  return (
    <div className="rounded-lg bg-muted/40 border border-border/30">
      <div className="flex items-center gap-1.5 px-3 py-1.5 border-b border-border/20">
        {kind === 'in' || kind === 'out' || kind === 'out-error' ? (
          <Badge variant="outline" className={`h-4 px-1.5 text-xs font-semibold leading-none ${badge}`}>
            {kind === 'in' ? 'IN' : 'OUT'}
          </Badge>
        ) : null}
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{label}</p>
      </div>
      <pre className="max-h-80 overflow-auto whitespace-pre-wrap p-3 font-mono text-xs text-foreground">{displayValue(value)}</pre>
    </div>
  );
}

function pathFrom(payload: ToolCallPayload) {
  const args = parseArguments(payload);
  return args.filePath || args.path || args.file;
}

export interface ToolRendererProps {
  payload: ToolCallPayload;
  runtime?: string | null;
  eventId?: string;
  revisionCount?: number;
  /** Rendered as a step inside the run-process disclosure. */
  embedded?: boolean;
}

export function ReadFileToolCall({ payload, runtime, eventId, revisionCount, embedded }: ToolRendererProps) {
  return <ToolCallCard payload={payload} icon={FileSearch} title={$t('components.dashboard.sections.chat.views.toolcalls.tool-call-card.ReadFileToolCall.1', pathFrom(payload) ? ` · ${pathFrom(payload)}` : '')} accent="border-l-emerald-500" runtime={runtime} eventId={eventId} revisionCount={revisionCount} embedded={embedded} />;
}

export function WriteFileToolCall({ payload, runtime, eventId, revisionCount, embedded }: ToolRendererProps) {
  return <ToolCallCard payload={payload} icon={FileCode2} title={$t('components.dashboard.sections.chat.views.toolcalls.tool-call-card.WriteFileToolCall.1', pathFrom(payload) ? ` · ${pathFrom(payload)}` : '')} accent="border-l-amber-500" runtime={runtime} eventId={eventId} revisionCount={revisionCount} embedded={embedded} />;
}

export function ApplyPatchToolCall({ payload, runtime, eventId, revisionCount, embedded }: ToolRendererProps) {
  const args = parseArguments(payload);
  return <ToolCallCard payload={payload} icon={FileCode2} title={$t('components.dashboard.sections.chat.views.toolcalls.tool-call-card.ApplyPatchToolCall.1')} accent="border-l-violet-500" detailLabel={$t('components.dashboard.sections.chat.views.toolcalls.tool-call-card.ApplyPatchToolCall.2')} detail={args.patch || args.patchText} runtime={runtime} eventId={eventId} revisionCount={revisionCount} embedded={embedded} />;
}

export function WebSearchToolCall({ payload, runtime, eventId, revisionCount, embedded }: ToolRendererProps) {
  const args = parseArguments(payload);
  return <ToolCallCard payload={payload} icon={Search} title={$t('components.dashboard.sections.chat.views.toolcalls.tool-call-card.WebSearchToolCall.1', args.query ? ` · ${args.query}` : '')} accent="border-l-sky-500" runtime={runtime} eventId={eventId} revisionCount={revisionCount} embedded={embedded} />;
}

export function ExecuteCommandToolCall({ payload, runtime, eventId, revisionCount, embedded }: ToolRendererProps) {
  const args = parseArguments(payload);
  return <ToolCallCard payload={payload} icon={Terminal} title={$t('components.dashboard.sections.chat.views.toolcalls.tool-call-card.ExecuteCommandToolCall.1', args.command ? ` · ${args.command}` : '')} accent="border-l-orange-500" runtime={runtime} eventId={eventId} revisionCount={revisionCount} embedded={embedded} />;
}

export function ListDirectoryToolCall({ payload, runtime, eventId, revisionCount, embedded }: ToolRendererProps) {
  const args = parseArguments(payload);
  return <ToolCallCard payload={payload} icon={FolderTree} title={$t('components.dashboard.sections.chat.views.toolcalls.tool-call-card.ListDirectoryToolCall.1', args.path ? ` · ${args.path}` : '')} accent="border-l-cyan-500" runtime={runtime} eventId={eventId} revisionCount={revisionCount} embedded={embedded} />;
}

export function FallbackToolCall({ payload, runtime, eventId, revisionCount, embedded }: ToolRendererProps) {
  return <ToolCallCard payload={payload} icon={Wrench} title={payload.tool_name || $t('components.dashboard.sections.chat.views.toolcalls.tool-call-card.FallbackToolCall.1')} accent="border-l-blue-500" runtime={runtime} eventId={eventId} revisionCount={revisionCount} embedded={embedded} />;
}
