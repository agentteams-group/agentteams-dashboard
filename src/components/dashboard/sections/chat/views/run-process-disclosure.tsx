'use client';

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, ChevronsDown, Circle, CircleAlert, CircleCheck, Lightbulb, ListTree, MessageSquareText, Loader2, TriangleAlert } from 'lucide-react';
import type { ParsedA2uiBlock } from '@/lib/a2ui/parser';
import { formatElapsedDuration } from '@/lib/assistant-task-notes';
import { ContextWand } from '../context-wand';
import { ThinkingCard } from '../thinking-card';
import { MarkdownMessage } from '../markdown-message';
import { ToolCallView, type ToolCallPayload } from './toolcalls';
import { isSuccessfulToolStatus } from './toolcalls/tool-call-card';
import { taskToolFailed } from './toolcalls/task-tool';
import { avatarAssetUrl } from '@/lib/avatars';
import { subagentRows } from './subagent-rows';
import Image from 'next/image';

interface RunProcessDisclosureProps {
  /** Execution steps in display order, including any earlier narration. */
  blocks: ParsedA2uiBlock[];
  /** Message-level streaming flag, used when a block carries no own flag. */
  isStreaming?: boolean;
  /** Turn is still open (pending/running): keep progress visible. */
  active?: boolean;
  completed?: boolean;
  directAssistant?: boolean;
  continuedToolActive?: boolean;
  runtime?: string | null;
  eventId?: string;
  revisionCount?: number;
}

function toolPayloadOf(block: ParsedA2uiBlock): ToolCallPayload | null {
  if (block.type === 'tool_call') {
    return (block.payload ?? {}) as ToolCallPayload;
  }
  if (block.type === 'card') {
    const payload = block.payload as ToolCallPayload | undefined;
    if (payload && (payload.type === 'tool_call' || typeof payload.tool_name === 'string')) {
      return payload;
    }
  }
  return null;
}

/**
 * Thinking and tool calls belong in the disclosure alongside any narration
 * that has moved into the turn history.
 */
export function isProcessBlock(block: ParsedA2uiBlock): boolean {
  return block.type === 'thinking' || block.type === 'tool_call' || toolPayloadOf(block) !== null;
}

function isBlockRunning(block: ParsedA2uiBlock, messageStreaming: boolean): boolean {
  if (block.type === 'thinking') return (block.isStreaming ?? messageStreaming) === true;
  const payload = toolPayloadOf(block);
  if (!payload) return false;
  // Keyword-heuristic cards always claim `running`; that is a guess, not a
  // live signal, so it must not keep the finished fold open.
  if (payload.confidence === 'low') return false;
  const status = typeof payload.status === 'string' ? payload.status : '';
  if (isSuccessfulToolStatus(status) || isBlockFailed(block)) return false;
  if (block.isStreaming === true || payload.isStreaming === true) return true;
  if (status === 'running' || status === 'in_progress') return true;
  // Some parsers emit tool steps without status; while the message is still
  // streaming they count as in-flight unless a result already landed.
  return !status && messageStreaming && payload.result === undefined;
}

function isBlockFailed(block: ParsedA2uiBlock): boolean {
  const payload = toolPayloadOf(block);
  const status = typeof payload?.status === 'string' ? payload.status : '';
  return status === 'error' || status === 'failed' || (payload !== null && taskToolFailed(payload));
}

function stepElapsedMilliseconds(tool: ToolCallPayload | null, running: boolean, now: number): number | null {
  const start = tool?.started_at;
  if (typeof start !== 'number' || !Number.isFinite(start)) return null;
  const end = tool?.finished_at ?? (running ? now : undefined);
  if (typeof end !== 'number' || !Number.isFinite(end) || end <= start) return null;
  return end - start;
}

function formatStepElapsed(elapsed: number): string {
  if (elapsed < 1) return '<1ms';
  if (elapsed < 100) return `${Math.floor(elapsed)}ms`;
  if (elapsed >= 60_000) return formatElapsedDuration(elapsed);
  return `${Math.round(elapsed / 100) / 10}s`;
}

function thoughtInterval(blocks: ParsedA2uiBlock[], index: number): number | null {
  const time = blocks[index].processTimestamp;
  if (!index || !time || !Number.isFinite(time)) return null;
  const previous = toolPayloadOf(blocks[index - 1]);
  const start = previous?.started_at;
  const end = previous?.finished_at;
  if (typeof start !== 'number' || typeof end !== 'number' || !(start > 0 && end > start && time > end)) return null;
  for (let i = 0; i < index - 1; i++) {
    const other = toolPayloadOf(blocks[i]);
    if (other && (isBlockRunning(blocks[i], false) || (typeof other.finished_at === 'number' && other.finished_at > start))) return null;
  }
  return time - end;
}

function groupSteps(blocks: ParsedA2uiBlock[], inlineSummary: boolean) {
  const steps: { block: ParsedA2uiBlock; index: number; key: string; reasoning?: string }[] = [];
  const occurrences = new Map<string, number>();
  blocks.forEach((block, index) => {
    let reasoning: string | undefined;
    if (!inlineSummary && toolPayloadOf(block)) {
      let first = steps.length;
      while (first > 0 && steps[first - 1].block.type === 'thinking' && !steps[first - 1].block.processTimestamp) first--;
      if (first < steps.length) {
        reasoning = steps.splice(first).map(({ block }) => block.content?.trim()).filter(Boolean).join('\n\n');
      }
    }
    // Page prepends shift array offsets. Keep an opened detail on its own
    // tool call, including when the call is updated with its final result.
    const tool = toolPayloadOf(block);
    const identity = JSON.stringify([block.type, tool?.tool_call_id ?? block.processTimestamp ?? tool?.started_at ?? index]);
    const occurrence = occurrences.get(identity) ?? 0;
    occurrences.set(identity, occurrence + 1);
    steps.push({ block, index, reasoning, key: identity + ':' + occurrence });
  });
  return steps;
}

export function ProcessingLabel() {
  return (
    <>
      <Loader2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 motion-safe:animate-spin [animation-duration:1.5s]" aria-hidden="true" />
      <span className="font-medium text-foreground/80">处理中</span>
    </>
  );
}

export function RunProcessDisclosure({
  blocks,
  isStreaming,
  active,
  completed,
  directAssistant,
  continuedToolActive,
  runtime,
  eventId,
  revisionCount,
}: RunProcessDisclosureProps) {
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const [now, setNow] = useState(Date.now);
  const [showJump, setShowJump] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLOListElement>(null);
  const followLatest = useRef(true);
  const panelId = useId();

  const steps = useMemo(() => groupSteps(blocks, directAssistant || runtime === 'codex'), [blocks, runtime, directAssistant]);
  const rows = useMemo(() => subagentRows(steps.map(step => toolPayloadOf(step.block))), [steps]);
  const toolCount = blocks.filter(block => {
    const tool = toolPayloadOf(block);
    return tool && tool.tool_name !== 'context_compaction';
  }).length;
  const failedCount = blocks.filter(isBlockFailed).length;
  const running = blocks.some((block) => isBlockRunning(block, isStreaming === true));
  // A finalized turn is authoritative even when a historical tool step still
  // carries `running`. Only untouched previews follow phase changes.
  const live = !completed && (active ?? (running || isStreaming === true));
  const open = userOpen ?? live;
  const trackElapsed = open && (live || continuedToolActive) && blocks.some((block) => {
    const tool = toolPayloadOf(block);
    return typeof tool?.started_at === 'number' && tool.finished_at === undefined && isBlockRunning(block, isStreaming === true);
  });

  useEffect(() => {
    if (!trackElapsed) return;
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 1_000);
    return () => window.clearInterval(timer);
  }, [trackElapsed]);

  useLayoutEffect(() => {
    if (!open) return;
    const follow = () => {
      const preview = previewRef.current;
      if (preview && followLatest.current) preview.scrollTop = preview.scrollHeight;
    };
    follow();
    if (!live || !contentRef.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(follow);
    observer.observe(contentRef.current);
    return () => observer.disconnect();
  }, [blocks, live, open]);

  const parts = [`${steps.length} 步`];
  if (toolCount > 0) parts.push(`${toolCount} 次工具`);
  const children = rows.filter(row => row.name);
  const working = live ? children.filter(row => row.status === '工作中' || row.status === '创建中').length : 0;
  if (working) parts.push(`${working} 个子智能体工作中`);
  else if (children.length) parts.push(`${children.length} 个子智能体`);
  if (open && failedCount > 0) parts.push(`${failedCount} 次失败`);
  const detail = parts.join(' · ');

  return (
    <section
      className="relative mt-1 w-full min-w-0 max-w-2xl rounded-xl border border-border/60 bg-muted/20"
      data-testid="run-process"
      data-state={open ? 'open' : 'closed'}
      data-steps={steps.length}
    >
      <button
        type="button"
        className={`flex items-center gap-2 rounded-md bg-muted/55 px-3 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-muted ${open && showJump ? 'w-[calc(100%-2rem)]' : 'w-full'}`}
        aria-label={live ? directAssistant ? "处理中" : undefined : `执行过程，${detail}`}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => {
          followLatest.current = true;
          setShowJump(false);
          setUserOpen(!open);
        }}
      >
        {live ? (
          <>
            {directAssistant && open && running ? <span>处理中</span> : <ProcessingLabel />}
            <span className="min-w-0 truncate">{detail}</span>
          </>
        ) : (
          <>
            {completed && !failedCount
              ? <><CircleCheck className="size-[15px] shrink-0 text-[#29ca65]" aria-label="执行已完成" />
                {directAssistant && <span className="shrink-0 font-medium text-foreground">已完成</span>}</>
              : <ListTree className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            <span className="min-w-0 truncate">{detail}</span>
            {open ? <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
              : <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />}
            {open && failedCount > 0 && (
              <TriangleAlert className="h-3 w-3 shrink-0 text-red-500" aria-hidden="true" />
            )}
          </>
        )}
      </button>

      {open && (
        <div
          id={panelId}
          ref={previewRef}
          data-testid="run-process-preview"
          onClickCapture={(event) => {
            if ((event.target as Element).closest('summary, button[aria-expanded]')) setUserOpen(true);
          }}
          className="custom-scrollbar my-1 max-h-[calc(var(--step)*var(--preview-steps,5))] sm:max-h-[calc(var(--step)*var(--preview-steps,6))] overflow-y-auto overscroll-contain px-2 [overflow-anchor:none] [--step:27px] sm:[--step:25px]"
          onScroll={(event) => {
            const panel = event.currentTarget;
            followLatest.current = panel.scrollHeight - panel.scrollTop - panel.clientHeight < 4;
            setShowJump(!followLatest.current);
          }}
        >
          <ol ref={contentRef} aria-label="执行步骤" className="relative before:absolute before:inset-y-4 before:left-[7px] before:w-px before:bg-[#b6e9cc] dark:before:bg-emerald-900">
          {rows.map(row => {
            if (row.name) return (
              <li key={row.key} className="relative min-w-0">
                <details className="group/child">
                  <summary className="flex min-h-[var(--step)] cursor-pointer list-none items-center gap-2 rounded-md pr-1 text-xs hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
                    <Image src={avatarAssetUrl('childbot-' + row.avatar)} width={20} height={20} alt="" unoptimized className="shrink-0" />
                    <span title={row.name} className="max-w-[35%] shrink-0 truncate font-medium">{row.name}</span>
                    <span title={row.task} className="min-w-0 flex-1 truncate text-muted-foreground">{row.task}</span>
                    <span className={`shrink-0 ${row.status === '失败' ? 'text-destructive' : row.status === '已完成' ? 'text-emerald-600' : 'text-muted-foreground'}`}>{row.status}</span>
                    <ChevronRight className="size-3.5 shrink-0 group-open/child:rotate-90" aria-hidden="true" />
                  </summary>
                  <div className="ml-4 border-l pl-2">
                    {row.indices.map(i => {
                      const step = steps[i];
                      return <ToolCallView key={step.key} payload={toolPayloadOf(step.block)!} embedded reasoning={step.reasoning}
                        runtime={step.block.runtimeHint ?? runtime} eventId={eventId} revisionCount={revisionCount} />;
                    })}
                  </div>
                </details>
              </li>
            );
            const idx = row.indices[0];
            const { block, index, reasoning } = steps[idx];
            const tool = toolPayloadOf(block);
            const currentStep = live && idx === steps.length - 1;
            const animateStep = currentStep && !isStreaming && !block.isStreaming;
            const stepRunning = tool ? (live || continuedToolActive === true) && isBlockRunning(block, isStreaming === true)
              : currentStep && block.type === 'thinking' && block.isStreaming !== false;
            const state = isBlockFailed(block) ? 'failed' : stepRunning ? 'running'
              : tool && !isSuccessfulToolStatus(tool.status) ? 'unknown' : 'completed';
            const stateLabel = { failed: '失败', running: '进行中', unknown: '结果未确认', completed: '已完成' }[state];
            const StatusIcon = { failed: CircleAlert, running: Loader2, unknown: Circle, completed: CircleCheck }[state];
            const statusColor = { failed: 'text-destructive', running: 'text-emerald-600 motion-safe:animate-spin [animation-duration:1.5s]', unknown: 'text-muted-foreground', completed: 'text-[#29ca65]' }[state];
            const interval = block.type === 'thinking' ? thoughtInterval(blocks, index) : null;
            const elapsed = interval ?? stepElapsedMilliseconds(tool, stepRunning, now);
            const finished = tool?.finished_at !== undefined;
            const timeTitle = interval !== null ? `距上一步结束 ${interval} ms` : elapsed !== null
              ? `${finished ? '工具耗时' : '工具已运行'} ${elapsed}ms${tool?.timing_estimated ? '（按开始和结束事件估算）' : ''}`
              : undefined;
            const payload = active === false && tool
              ? {
                  ...tool,
                  isStreaming: false,
                  status: !tool.status || ['pending', 'running', 'in_progress', 'queued'].includes(tool.status)
                    ? '结果未确认'
                    : tool.status,
                }
              : block.payload;
            let body = null;
            if (block.type === 'thinking') {
              const smoothSummary = runtime === 'codex' && stepRunning && Boolean(isStreaming);
              body = block.activityOnly
                ? <details className="group min-w-0 text-xs text-muted-foreground">
                    <summary className="flex h-[var(--step)] cursor-pointer list-none items-center gap-2 px-1">
                      <Lightbulb className="size-4 shrink-0" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate">{block.content}</span>
                      <ChevronRight className="ml-[var(--timing)] size-4 shrink-0 group-open:rotate-90" aria-hidden="true" />
                    </summary>
                    <div className="whitespace-pre-wrap break-words pl-7">{block.content}</div>
                  </details>
                : (
                <ThinkingCard
                  content={block.content || ''}
                  isStreaming={stepRunning}
                  animate={animateStep || smoothSummary}
                  live={smoothSummary}
                  runtime={block.runtimeHint ?? runtime}
                  eventId={eventId}
                  revisionCount={revisionCount}
                  embedded
                />
              );
            } else if (tool?.tool_name === 'context_compaction') {
              const label = { running: '正在优化上下文…', failed: '上下文优化失败', completed: '上下文已优化', unknown: '上下文优化结果未确认' };
              body = <span className="flex h-[var(--step)] items-center gap-2 pl-1 pr-6 text-xs"><ContextWand />{label[state]}</span>;
            } else if (tool) {
              body = (
                <ToolCallView
                  payload={(payload ?? {}) as ToolCallPayload}
                  runtime={block.runtimeHint ?? runtime}
                  eventId={eventId}
                  revisionCount={revisionCount}
                  reasoning={reasoning}
                  embedded
                />
              );
            } else if (block.type === 'text' && block.text) {
              body = (
                <details className="group min-w-0">
                  <summary className="flex min-h-[var(--step)] cursor-pointer list-none items-center justify-between gap-2 rounded px-1 text-left text-xs text-muted-foreground hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
                    <MessageSquareText className="size-4 shrink-0" aria-hidden="true" />
                    <span className="w-[var(--operation)] shrink-0 font-semibold">说明</span>
                    <span className="min-w-0 flex-1 truncate">{block.text.trim().split(/\r?\n/, 1)[0]}</span>
                    <ChevronRight className="ml-[var(--timing)] size-4 shrink-0 group-open:rotate-90" aria-hidden="true" />
                  </summary>
                  <div data-chat-bubble className="min-w-0 break-words px-1 pb-1">
                    <MarkdownMessage content={block.text} />
                  </div>
                </details>
              );
            }
            if (!body) return null;
            return (
              <li key={steps[idx].key} data-step-state={state} className="relative grid min-h-[var(--step)] min-w-0 grid-cols-[15px_minmax(0,1fr)] [--timing:2.75rem] [--operation:4.75rem] items-start gap-x-1">
                <span className="flex h-[var(--step)] items-center" role="img" aria-label={stateLabel}>
                  <StatusIcon className={`size-[15px] rounded-full bg-background ${statusColor}`} aria-hidden="true" />
                </span>
                <span className="absolute right-6 top-0 z-[1] flex h-[var(--step)] w-[var(--timing)] items-center justify-end text-right text-xs text-muted-foreground tabular-nums">
                  <span className="truncate" title={timeTitle}>{elapsed === null ? null : formatStepElapsed(elapsed)}</span>
                </span>
                <div className="min-w-0">{body}</div>
              </li>
            );
          })}
          </ol>
        </div>
      )}
      {open && showJump && (
        <button
          type="button"
          aria-label="跳到最新步骤"
          title="跳到最新步骤"
          className="absolute top-0 right-0 inline-flex size-7 items-center justify-center rounded-md bg-muted/55 text-muted-foreground hover:bg-muted"
          onClick={() => {
            const panel = previewRef.current;
            if (!panel) return;
            followLatest.current = true;
            panel.scrollTop = panel.scrollHeight;
            setShowJump(false);
          }}
        >
          <ChevronsDown className="size-4" aria-hidden="true" />
        </button>
      )}
    </section>
  );
}
