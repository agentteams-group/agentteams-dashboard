'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale } from '@/lib/dashboard-locale';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, TriangleAlert, Circle, CircleAlert, CircleCheck, ListTree } from 'lucide-react';
import type { AttachmentPayload, ParsedA2uiBlock } from '@/lib/a2ui/parser';
import { formatElapsedDuration } from '@/lib/assistant-task-notes';
import { AttachmentCard } from '../attachment-card';
import { ThinkingCard } from '../thinking-card';
import { StreamingCard } from '../streaming-card';
import { ProgressiveMarkdownMessage } from '../progressive-markdown-message';
import { ToolCallView, type ToolCallPayload } from './toolcalls';
import { isSuccessfulToolStatus } from './toolcalls/tool-call-card';
import { taskToolFailed } from './toolcalls/task-tool';

interface RunProcessDisclosureProps {
  /** Contiguous thinking / tool-call blocks of one run segment. */
  blocks: ParsedA2uiBlock[];
  /** Message-level streaming flag, used when a block carries no own flag. */
  isStreaming?: boolean;
  /** Turn is still open (pending/running): keep progress visible. */
  active?: boolean;
  startedAt?: number;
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
 * Process blocks are folded behind one disclosure per run segment. Interactive
 * output (confirmation cards, A2UI surfaces, final text) stays outside so a
 * collapsed process never hides something the human must act on.
 */
export function isProcessBlock(block: ParsedA2uiBlock): boolean {
  // Narrated steps (ChatIR marks qwenpaw thread text / earlier answer steps as
  // inProcess) belong inside the fold. Attachments stay outside so a
  // step-scoped file card remains visible next to its fold, unless the step
  // itself is a long-message narration (the attachment *is* its content).
  if (block.type === 'text') return block.inProcess === true;
  if (block.type === 'attachment') return block.inProcess === true;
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

function stepElapsedLabel(tool: ToolCallPayload | null, running: boolean, now: number): string | null {
  const start = tool?.started_at;
  if (typeof start !== 'number' || !Number.isFinite(start)) return null;
  const end = tool?.finished_at ?? (running ? now : undefined);
  if (typeof end !== 'number' || !Number.isFinite(end) || end < start) return null;
  const elapsed = end - start;
  const label = elapsed < 1_000 ? tr('{1} 毫秒', { 1: Math.round(elapsed) }) : formatElapsedDuration(elapsed);
  return `${tool?.finished_at === undefined ? tr('已用时') : tr('耗时')} ${label}`;
}

function groupSteps(blocks: ParsedA2uiBlock[]) {
  const steps: { block: ParsedA2uiBlock; index: number; reasoning?: string }[] = [];
  blocks.forEach((block, index) => {
    let reasoning: string | undefined;
    if (toolPayloadOf(block)) {
      let first = steps.length;
      while (first > 0 && steps[first - 1].block.type === 'thinking') first--;
      if (first < steps.length) {
        reasoning = steps.splice(first).map(({ block }) => block.content?.trim()).filter(Boolean).join('\n\n');
      }
    }
    steps.push({ block, index, reasoning });
  });
  return steps;
}

export function RunProcessDisclosure({
  blocks,
  isStreaming,
  active,
  startedAt,
  runtime,
  eventId,
  revisionCount,
}: RunProcessDisclosureProps) {
  const { t: translate } = useDashboardLocale();
  const [userOpen, setUserOpen] = useState<{ live: boolean; open: boolean } | null>(null);
  const [now, setNow] = useState(Date.now);
  const previewRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLOListElement>(null);
  const followLatest = useRef(true);
  const panelId = useId();

  const steps = useMemo(() => groupSteps(blocks), [blocks]);
  const toolCount = blocks.filter((block) => toolPayloadOf(block) !== null).length;
  const failedCount = blocks.filter(isBlockFailed).length;
  const running = blocks.some((block) => isBlockRunning(block, isStreaming === true));
  // A live run that has only produced narration so far (qwenpaw answers by
  // editing its root placeholder at the very end) has no running block and no
  // answer. Without this it renders as a closed "过程" row and looks silent.
  // A finalized turn is authoritative even when a historical tool step still
  // carries `running`. Manual expansion belongs only to its current phase.
  const live = active ?? (running || isStreaming === true);
  const open = userOpen?.live === live ? userOpen.open : live;
  const trackElapsed = open && live && blocks.some((block) => {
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

  useEffect(() => {
    if (!open || !live) return;
    const follow = () => {
      const preview = previewRef.current;
      if (preview && followLatest.current) preview.scrollTop = preview.scrollHeight;
    };
    follow();
    if (!contentRef.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(follow);
    observer.observe(contentRef.current);
    return () => observer.disconnect();
  }, [blocks, live, open]);

  const parts = [translate('{1} 步', { 1: steps.length })];
  if (toolCount > 0) parts.push(translate('{1} 次工具调用', { 1: toolCount }));
  if (failedCount > 0) parts.push(translate('{1} 次失败', { 1: failedCount }));
  const detail = live ? translate('正在处理') : parts.join(' · ');

  return (
    <section
      className="my-1.5 w-full min-w-0"
      data-testid="run-process"
      data-state={open ? 'open' : 'closed'}
      data-steps={steps.length}
    >
      <button
        type="button"
        className="flex w-full items-center gap-2 rounded-md bg-muted/55 px-3 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-muted"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => {
          followLatest.current = true;
          setUserOpen({ live, open: !open });
        }}
      >
        {live ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 motion-safe:animate-spin" aria-hidden="true" />
        ) : (
          <ListTree className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        )}
        <span className="shrink-0 font-medium text-foreground/80">{translate('执行过程')}</span>
        <span className="min-w-0 truncate">{detail}</span>
        {open ? <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
          : <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />}
        {failedCount > 0 && (
          <TriangleAlert className="h-3 w-3 shrink-0 text-red-500" aria-hidden="true" />
        )}
      </button>

      {open && (
        <div
          id={panelId}
          ref={previewRef}
          data-testid="run-process-preview"
          className="custom-scrollbar max-h-60 overflow-y-auto overscroll-contain px-2 py-2"
          onScroll={(event) => {
            const panel = event.currentTarget;
            followLatest.current = panel.scrollHeight - panel.scrollTop - panel.clientHeight < 32;
          }}
        >
          <ol ref={contentRef} aria-label={translate('执行步骤')} className="relative space-y-1.5 before:absolute before:inset-y-3 before:left-[7px] before:w-px before:bg-border">
          {steps.map(({ block, index, reasoning }, idx) => {
            const tool = toolPayloadOf(block);
            const currentStep = live && idx === steps.length - 1;
            const animateStep = currentStep && !isStreaming && !block.isStreaming;
            const stepRunning = live && (tool ? isBlockRunning(block, isStreaming === true)
              : currentStep && (block.type === 'thinking' || block.type === 'text') && block.isStreaming !== false);
            const state = isBlockFailed(block) ? 'failed' : stepRunning ? 'running'
              : tool && !isSuccessfulToolStatus(tool.status) ? 'unknown' : 'completed';
            const stateLabel = { failed: translate('失败'), running: translate('进行中'), unknown: translate('结果未确认'), completed: translate('已完成') }[state];
            const StatusIcon = { failed: CircleAlert, running: Loader2, unknown: Circle, completed: CircleCheck }[state];
            const statusColor = { failed: 'text-destructive', running: 'text-emerald-600 motion-safe:animate-spin', unknown: 'text-muted-foreground', completed: 'text-emerald-600 dark:text-emerald-400' }[state];
            const elapsed = stepElapsedLabel(tool, stepRunning, now);
            const offset = startedAt !== undefined && block.processTimestamp !== undefined
              ? block.processTimestamp - startedAt : null;
            const eventTime = offset !== null && Number.isFinite(offset) && offset >= 0
              ? `+${formatElapsedDuration(offset)}` : null;
            const payload = active === false && tool
              ? {
                  ...tool,
                  isStreaming: false,
                  status: !tool.status || ['pending', 'running', 'in_progress', 'queued'].includes(tool.status)
                    ? tr('结果未确认')
                    : tool.status,
                }
              : block.payload;
            let body = null;
            if (block.type === 'thinking') {
              body = (
                <ThinkingCard
                  content={block.content || ''}
                  isStreaming={stepRunning}
                  animate={animateStep}
                  runtime={block.runtimeHint ?? runtime}
                  eventId={eventId}
                  revisionCount={revisionCount}
                  embedded
                />
              );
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
            } else if (block.type === 'card') {
              body = (
                <div className="w-full [&>div]:my-0">
                  <StreamingCard payload={payload as Record<string, unknown>} />
                </div>
              );
            } else if (block.type === 'text') {
              body = (
                <div className="w-full px-1 py-0.5 text-xs leading-5">
                  <ProgressiveMarkdownMessage content={block.text ?? ''} isStreaming={stepRunning} animate={animateStep} />
                </div>
              );
            } else if (block.type === 'attachment' && block.payload) {
              body = (
                <div className="w-full">
                  <AttachmentCard payload={block.payload as unknown as AttachmentPayload} compact />
                </div>
              );
            }
            if (!body) return null;
            return (
              <li key={`${block.type}-${index}`} data-step-state={state} className="relative flex min-w-0 items-start gap-2 rounded-sm py-0.5">
                <span className="mt-1 inline-flex shrink-0 rounded-full bg-background" role="img" aria-label={stateLabel}>
                  <StatusIcon className={`size-[15px] ${statusColor}`} aria-hidden="true" />
                </span>
                {(elapsed || eventTime) && (
                  <span className="mt-1 shrink-0 whitespace-nowrap text-xs text-muted-foreground tabular-nums" title={elapsed ? undefined : translate('事件发生时间（相对本轮开始）')}>
                    {elapsed ?? eventTime}
                  </span>
                )}
                <div className="min-w-0 flex-1">{body}</div>
              </li>
            );
          })}
          </ol>
        </div>
      )}
    </section>
  );
}
