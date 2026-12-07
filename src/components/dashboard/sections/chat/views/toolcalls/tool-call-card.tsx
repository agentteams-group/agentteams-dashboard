'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale } from '@/lib/dashboard-locale';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ChevronDown, ChevronRight, FileCode2, FileSearch, FolderTree, HelpCircle, Info, Search, SquareTerminal, Wrench } from 'lucide-react';
import { EventDebugInfo } from '@/components/dashboard/event-debug-info';
import type { ToolCallPayload } from './index';
import { taskToolPresentation } from './task-tool';

export interface ToolCallCardProps extends ToolRendererProps {
  icon: typeof Wrench;
  title: string;
  accent: string;
  detailLabel?: string;
  detail?: unknown;
  successLabel?: string;
  failureReason?: string;
  showEmbeddedIcon?: boolean;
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

export function isSuccessfulToolStatus(status?: string) {
  return status === 'success' || status === 'succeeded' || status === 'completed';
}

function statusLabel(status?: string) {
  // `succeeded` is the v1 runtime protocol spelling; the legacy spellings are
  // kept for heuristic cards.
  if (isSuccessfulToolStatus(status)) return tr('已完成');
  if (status === 'error' || status === 'failed') return tr('失败');
  if (status === 'running' || status === 'in_progress') return tr('进行中');
  return status || tr('等待中');
}

function isErrorStatus(status?: string) {
  return status === 'error' || status === 'failed';
}

function isRunningStatus(status?: string) {
  return status === 'running' || status === 'in_progress';
}

/** First error line of a tool result/note, truncated for the collapsed summary. */
function errorSummaryOf(payload: ToolCallPayload, reason?: string): string | null {
  const raw = reason ?? (typeof payload.result === 'string'
    ? payload.result
    : typeof payload.note === 'string'
      ? payload.note
      : null);
  if (!raw) return null;
  const firstLine = raw.split('\n').map((line) => line.trim()).find(Boolean);
  if (!firstLine) return null;
  return firstLine.length > 120 ? `${firstLine.slice(0, 119)}…` : firstLine;
}

function ToolCallCard({ payload, icon: Icon, title, accent, detailLabel, detail, successLabel, failureReason, eventId, revisionCount, embedded, reasoning, showEmbeddedIcon }: ToolCallCardProps) {
  const { t: translate } = useDashboardLocale();
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const open = userOpen ?? (!embedded && (isRunningStatus(payload.status) || payload.isStreaming));
  const args = parseArguments(payload);
  const hasArguments = Object.keys(args).length > 0;
  const hasResult = payload.result !== undefined;
  const hasDetail = detail !== undefined;
  const lowConfidence = payload.confidence === 'low';
  const isError = isErrorStatus(payload.status);
  const isRunning = isRunningStatus(payload.status) || !!payload.isStreaming;
  const errorSummary = isError ? errorSummaryOf(payload, failureReason) : null;
  const isTerminal = Icon === SquareTerminal;
  const iconClass = isTerminal
    ? 'size-4 [&>rect]:fill-foreground [&>rect]:stroke-foreground [&>path]:stroke-background'
    : `size-3.5 ${embedded ? 'text-muted-foreground' : ''}`;

  return (
    <section
      className={
        embedded
          ? 'min-w-0 w-full rounded-md hover:bg-muted/35'
          : `my-2 w-full overflow-hidden rounded-lg border border-l-4 ${accent}`
      }
    >
      <div className="flex min-w-0 items-center">
        <Button
          variant="ghost"
          size="sm"
          className={`h-auto min-w-0 flex-1 justify-between hover:bg-muted/50 ${embedded ? 'px-1.5 py-1' : 'px-3 py-2'}`}
          onClick={() => setUserOpen((previous) => !(previous ?? open))}
          aria-expanded={open}
        >
          <span className="flex min-w-0 items-center gap-2 text-xs font-medium">
            {(!embedded || showEmbeddedIcon) && <span className="relative shrink-0">
              <Icon className={`${iconClass} ${isRunning ? 'animate-pulse' : ''}`} aria-hidden="true" />
              {!embedded && isError && (
                <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-red-500" aria-hidden="true" />
              )}
            </span>}
            {isTerminal && <span className="sr-only">{translate('执行命令')}</span>}
            {title && <span className="truncate">{title}</span>}
            <Badge variant={isError ? 'destructive' : isRunning ? 'default' : 'secondary'}>
              {successLabel && isSuccessfulToolStatus(payload.status) ? successLabel : statusLabel(payload.status)}
            </Badge>
            {lowConfidence && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex" aria-label={translate('识别置信度低')}>
                    <HelpCircle className="h-3 w-3 text-muted-foreground/70" aria-hidden="true" />
                  </span>
                </TooltipTrigger>
                <TooltipContent>
                  <p className="text-xs">{translate('运行时未提供结构化协议，按通用模式识别')}</p>
                </TooltipContent>
              </Tooltip>
            )}
          </span>
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </Button>
        {reasoning && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button type="button" variant="ghost" size="icon" aria-label={translate('查看思考过程')} className="mr-0.5 sm:size-7 text-muted-foreground">
                <Info aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="left" sideOffset={6} hideArrow className="w-96 max-w-[calc(100vw-2rem)] border border-border bg-popover p-3 text-left text-popover-foreground shadow-md">
              <p className="mb-1 font-medium">{translate('思考过程')}</p>
              <p className="max-h-60 overflow-y-auto whitespace-pre-wrap break-words leading-5 text-muted-foreground">{reasoning}</p>
            </TooltipContent>
          </Tooltip>
        )}
      </div>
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
            <ToolValue label={detailLabel || translate('详情')} value={detail} kind="detail" />
          )}
          {hasArguments && <ToolValue label={translate('参数')} value={args} kind="in" />}
          {hasResult && <ToolValue label={translate('结果')} value={payload.result} kind={isError ? 'out-error' : 'out'} />}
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
  /** Thinking immediately preceding this call in the same run. */
  reasoning?: string;
}

export function ReadFileToolCall(props: ToolRendererProps) {
  return <ToolCallCard {...props} icon={FileSearch} title={`${tr('读取文件')}${pathFrom(props.payload) ? ` · ${pathFrom(props.payload)}` : ''}`} accent="border-l-emerald-500" />;
}

export function WriteFileToolCall(props: ToolRendererProps) {
  return <ToolCallCard {...props} icon={FileCode2} title={`${tr('写入文件')}${pathFrom(props.payload) ? ` · ${pathFrom(props.payload)}` : ''}`} accent="border-l-amber-500" />;
}

export function ApplyPatchToolCall(props: ToolRendererProps) {
  const args = parseArguments(props.payload);
  return <ToolCallCard {...props} icon={FileCode2} title={tr('应用补丁')} accent="border-l-violet-500" detailLabel={tr('补丁')} detail={args.patch || args.patchText} />;
}

export function WebSearchToolCall(props: ToolRendererProps) {
  const args = parseArguments(props.payload);
  return <ToolCallCard {...props} icon={Search} title={`${tr('网页搜索')}${args.query ? ` · ${args.query}` : ''}`} accent="border-l-sky-500" />;
}

export function ExecuteCommandToolCall(props: ToolRendererProps) {
  const args = parseArguments(props.payload);
  const command = args.command ?? args.value;
  return <ToolCallCard {...props} icon={SquareTerminal} showEmbeddedIcon title={typeof command === 'string' ? command : ''} accent="border-l-orange-500" />;
}

export function ListDirectoryToolCall(props: ToolRendererProps) {
  const args = parseArguments(props.payload);
  return <ToolCallCard {...props} icon={FolderTree} title={`${tr('列出目录')}${args.path ? ` · ${args.path}` : ''}`} accent="border-l-cyan-500" />;
}

export function TaskToolCall(props: ToolRendererProps) {
  const task = taskToolPresentation(props.payload);
  const payload = task.failed ? { ...props.payload, status: 'failed', isStreaming: false } : props.payload;
  return <ToolCallCard {...props} payload={payload} icon={Wrench} showEmbeddedIcon title={task.title} accent="border-l-blue-500" successLabel={task.success} failureReason={task.failureReason} />;
}

export function FallbackToolCall(props: ToolRendererProps) {
  const name = props.payload.tool_name;
  const isNamespacedTool = name?.includes('.') || name?.toLowerCase().startsWith('mcp__');
  return <ToolCallCard {...props} icon={Wrench} showEmbeddedIcon={isNamespacedTool} title={name || tr('工具调用')} accent="border-l-blue-500" />;
}
