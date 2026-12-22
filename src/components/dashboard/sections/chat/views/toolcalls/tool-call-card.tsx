'use client';

import Image from 'next/image';
import github from './gh.png';
import a2a from './a2a.png';
import mcp from './mcp.png';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Bot, ChevronDown, ChevronRight, FileCode2, FileSearch, FolderTree, HelpCircle, Info, Search, SquareTerminal, Wrench } from 'lucide-react';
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

function githubSource(source: string) {
  return /^(?:github(?:[-_].+)?|release[-_]github)$/i.test(source);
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
  if (isSuccessfulToolStatus(status)) return '已完成';
  if (status === 'error' || status === 'failed') return '失败';
  if (status === 'running' || status === 'in_progress') return '进行中';
  return status || '等待中';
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
  const name = payload.tool_name?.toLowerCase() || '';
  const source = name.replace(/^mcp__/, '').split(/__|\./)[0];
  const logo = Icon === Bot ? null
    : githubSource(source) ? github
    : source === 'a2a' || /^(a2a_(invoke|discover)|teamharness\.a2a|mcp__teamharness__a2a)$/.test(name) ? a2a
    : name.startsWith('mcp__') ? mcp : null;
  const [label, ...rest] = title.split(' · ');
  const summary = rest.join(' · ');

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
          className={`min-w-0 flex-1 justify-between hover:bg-muted/50 ${embedded ? 'min-h-0 h-[var(--step,2rem)] px-1 py-0 has-[>svg]:px-1' : 'h-auto px-3 py-2'}`}
          onClick={() => setUserOpen((previous) => !(previous ?? open))}
          aria-expanded={open}
        >
          <span className="flex min-w-0 flex-1 items-center gap-2 text-xs font-medium group-open/child:font-normal group-open/child:text-muted-foreground">
            {(!embedded || showEmbeddedIcon || logo || title) && <span className="relative shrink-0">
              {logo ? <Image unoptimized src={logo} data-product={logo === github ? 'github' : logo === a2a ? 'a2a' : 'mcp'} width={16} height={16} alt="" className={logo === a2a ? 'size-4' : 'size-4 dark:invert'} />
                : <Icon className="size-4" aria-hidden="true" />}
              {!embedded && isError && (
                <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-red-500" aria-hidden="true" />
              )}
            </span>}
            {isTerminal && <span className="sr-only">执行命令</span>}
            {isTerminal && embedded && <span aria-hidden="true" className="w-[var(--operation)] shrink-0 text-left font-semibold">终端</span>}
            {title && <span className="flex min-w-0 items-center text-left" title={title}>
              <span className={isTerminal ? 'truncate font-normal text-muted-foreground' : summary ? 'w-[var(--operation)] shrink-0 truncate font-semibold' : 'truncate font-semibold'}>{label}</span>
              {summary && <span className="ml-2 truncate font-normal text-muted-foreground">{summary}</span>}
            </span>}
            {(!embedded || isError || (!isRunning && (!isSuccessfulToolStatus(payload.status) || successLabel))) && (
              <Badge variant={isError ? 'destructive' : isRunning ? 'default' : 'secondary'}>
                {successLabel && isSuccessfulToolStatus(payload.status) ? successLabel : statusLabel(payload.status)}
              </Badge>
            )}
            {lowConfidence && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex" aria-label="识别置信度低">
                    <HelpCircle className="h-3 w-3 text-muted-foreground/70" aria-hidden="true" />
                  </span>
                </TooltipTrigger>
                <TooltipContent>
                  <p className="text-xs">运行时未提供结构化协议，按通用模式识别</p>
                </TooltipContent>
              </Tooltip>
            )}
          </span>
          <span className={embedded ? 'ml-[var(--timing)] shrink-0' : 'shrink-0'}>
            {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          </span>
        </Button>
        {reasoning && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button type="button" variant="ghost" size="icon" aria-label="查看思考过程" className="mr-0.5 size-7 text-muted-foreground">
                <Info aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="left" sideOffset={6} hideArrow className="w-96 max-w-[calc(100vw-2rem)] border border-border bg-popover p-3 text-left text-popover-foreground shadow-md">
              <p className="mb-1 font-medium">思考过程</p>
              <p className="max-h-60 overflow-y-auto whitespace-pre-wrap break-words leading-5 text-muted-foreground">{reasoning}</p>
            </TooltipContent>
          </Tooltip>
        )}
      </div>
      {isError && errorSummary && !open && !embedded && (
        <p
          className="max-w-full overflow-hidden text-ellipsis whitespace-nowrap border-t border-red-500/10 bg-red-500/5 text-xs text-red-600 px-3 py-1.5"
          data-testid="tool-error-summary"
        >
          {errorSummary}
        </p>
      )}
      {open && (
        <div className={`space-y-2 text-xs ${embedded ? 'px-2.5 pb-2.5' : 'px-3 pb-3'}`}>
          {hasDetail && (
            <ToolValue label={detailLabel || '详情'} value={detail} kind="detail" />
          )}
          {hasArguments && <ToolValue label="参数" value={args} kind="in" />}
          {hasResult && <ToolValue label="结果" value={payload.result} kind={isError ? 'out-error' : 'out'} />}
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
  return <ToolCallCard {...props} icon={FileSearch} title={`读取文件${pathFrom(props.payload) ? ` · ${pathFrom(props.payload)}` : ''}`} accent="border-l-emerald-500" />;
}

export function WriteFileToolCall(props: ToolRendererProps) {
  return <ToolCallCard {...props} icon={FileCode2} title={`写入文件${pathFrom(props.payload) ? ` · ${pathFrom(props.payload)}` : ''}`} accent="border-l-amber-500" />;
}

export function ApplyPatchToolCall(props: ToolRendererProps) {
  const args = parseArguments(props.payload);
  return <ToolCallCard {...props} icon={FileCode2} title="应用补丁" accent="border-l-violet-500" detailLabel="补丁" detail={args.patch || args.patchText} />;
}

export function WebSearchToolCall(props: ToolRendererProps) {
  const args = parseArguments(props.payload);
  return <ToolCallCard {...props} icon={Search} title={`网页搜索${args.query ? ` · ${args.query}` : ''}`} accent="border-l-sky-500" />;
}

export function ExecuteCommandToolCall(props: ToolRendererProps) {
  const args = parseArguments(props.payload);
  const command = args.command ?? args.cmd ?? args.value;
  return <ToolCallCard {...props} icon={SquareTerminal} showEmbeddedIcon title={typeof command === 'string' ? command.replace(/^(?:\/bin\/)?(?:ba|z)?sh -lc (['"])(.*)\1$/, '$2') : '终端'} accent="border-l-orange-500" />;
}

export function ListDirectoryToolCall(props: ToolRendererProps) {
  const args = parseArguments(props.payload);
  return <ToolCallCard {...props} icon={FolderTree} title={`列出目录${args.path ? ` · ${args.path}` : ''}`} accent="border-l-cyan-500" />;
}

export function TaskToolCall(props: ToolRendererProps) {
  const task = taskToolPresentation(props.payload);
  const payload = task.failed ? { ...props.payload, status: 'failed', isStreaming: false } : props.payload;
  return <ToolCallCard {...props} payload={payload} icon={Wrench} showEmbeddedIcon title={task.title} accent="border-l-blue-500" successLabel={task.success} failureReason={task.failureReason} />;
}

export function FallbackToolCall(props: ToolRendererProps) {
  const name = props.payload.tool_name;
  const args = parseArguments(props.payload);
  const subagentLabels = new Map([
    ['spawn_agent', '创建子智能体'], ['send_input', '向子智能体发送消息'],
    ['resume_agent', '恢复子智能体'], ['wait_agent', '等待子智能体'],
    ['close_agent', '关闭子智能体'], ['subagent', '子智能体操作'],
  ]);
  const subagent = (typeof props.payload.subagent_action === 'string' ? subagentLabels.get(props.payload.subagent_action) : undefined)
    ?? subagentLabels.get(name ?? '');
  if (subagent) {
    const value = props.payload.subagent_target ?? args.target ?? args.agent_name ?? args.name;
    const target = typeof value === 'string' ? value.split('\n', 1)[0].trim().slice(0, 512) : '';
    return <ToolCallCard {...props} icon={Bot} showEmbeddedIcon title={target ? `${subagent} · ${target}` : subagent}
      accent="border-l-blue-500" />;
  }
  const namespace = name?.replace(/^mcp__/, '').split(/__|\./);
  const source = namespace?.[0]?.toLowerCase();
  const op = namespace?.at(-1);
  const value = args.target ?? args.agent_name ?? args.agent ?? args.query;
  const target = typeof value === 'string' ? value.split('\n', 1)[0].slice(0, 120) : '';
  const isA2A = source === 'a2a' || /^a2a_(discover|invoke)$/.test(name ?? '') || source === 'teamharness' && op === 'a2a';
  const action = op === 'a2a' ? args.action : op?.replace(/^a2a_/, '');
  const product = isA2A ? 'A2A' : githubSource(source ?? '') ? 'GitHub' : '';
  const operation = isA2A && action === 'discover' ? '发现 Agent' : isA2A && action === 'invoke' ? '调用 Agent' : op;
  const number = args.pull_number ?? args.pullNumber ?? args.issue_number ?? args.issueNumber;
  const item = product === 'GitHub' && (typeof number === 'number' || typeof number === 'string') ? ' #' + number : '';
  const mcpSummary = name?.startsWith('mcp__') && source && source !== 'teamharness' && op && op !== source
    ? 'MCP · ' + source + ' / ' + op + (target ? ' ' + target : '') : name;
  const display = product ? product + ' · ' + operation + item + (target ? ' ' + target : '') : mcpSummary;
  const isNamespacedTool = name?.includes('.') || name?.toLowerCase().startsWith('mcp__');
  return <ToolCallCard {...props} icon={Wrench} showEmbeddedIcon={isNamespacedTool} title={display || '工具调用'} accent="border-l-blue-500" />;
}
