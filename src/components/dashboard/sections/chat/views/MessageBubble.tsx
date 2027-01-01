'use client';

import { attachmentSuffix, roomAttachment } from '@/lib/room-file';
import { RoomFileDownload } from './room-file-download';
import { ReviewLinks } from '../../workbench/shared/review-context';
import { CollapsibleText } from '../collapsible-text';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { SecureInputCard, SecureInputSender, secureInputMessage } from '../secure-input-card';
import { useImeGuard } from '../use-ime-guard';
import { AccountAvatar } from '@/components/dashboard/account-avatar';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { Button } from '@/components/ui/button';
import type { DisplayMessage } from '@/hooks/use-matrix';
import { isMessageReadByOthers, type ReadReceiptEntry } from '@/hooks/use-matrix';
import { MarkdownMessage } from '../markdown-message';
import { ProgressiveMarkdownMessage } from '../progressive-markdown-message';
import { ConfirmationCard, toConfirmationCardPayload } from '../confirmation-card';
import { InterventionCard } from '../intervention-card';
import { ReviewReportCard } from '../review-report-card';
import { isInterventionConfirmation, type RuntimeConfirmationBlock } from '@/lib/a2ui/protocol';
import {
  isManagerSender,
  parseWorkerLifecycleNotice,
  type WorkerLifecycleNotice,
} from '@/lib/chat-lifecycle-notice';
import { StreamingCard } from '../streaming-card';
import { ThinkingCard } from '../thinking-card';
import { ThinkingStatus } from '../typing-indicator';
import { A2uiMessage } from '../a2ui-message';
import { RunEndingNote, type RunEndingPayload } from '../run-ending-note';
import { WorkflowCard } from './workflow-card';
import { ToolCallView, type ToolCallPayload } from './toolcalls';
import { ProcessingLabel, RunProcessDisclosure, isProcessBlock } from './run-process-disclosure';
import { normalizeToBlocks } from '@/lib/a2ui/normalize';
import {
  heuristicToInterventionPayload,
  parseInterventionHeuristic,
} from '@/lib/a2ui/intervention-heuristic';
import type { ParsedA2uiBlock, AttachmentPayload } from '@/lib/a2ui/parser';
import { AttachmentCard } from '../attachment-card';
import { FileRefChips, Gallery, matrixAlbum } from './file-ref-chips';
import { fileReferenceDisplayBody, parseFileRefs, FILE_REFS_CONTENT_KEY } from '@/lib/file-refs';
import { recordToolCalls } from '@/lib/tool-call-counter';
import { Check, CircleSlash, Copy, Link2, Loader2, PauseCircle, PlayCircle, ListChecks, Paperclip, AlertTriangle, CircleStop } from 'lucide-react';
import type { WorkerSessionState } from '@/lib/worker-session-state';
import type { AnswerSendResult, ConfirmationAnswerField } from '../confirmation-reply';
import { GroupReadReceiptsContext, MessageReadStatus } from '../message-read-status';
import { READ_AUDIENCE_KEY, supplementReceiptLabel } from '@/lib/message-read-status';
import { interactionActivity } from '../confirmation-reply';
import { WorkerSessionCornerDot } from '@/components/worker-session-dot';
import { AgentPresenceCard } from '../agent-presence-card';
import { parseWorkflowNotice, type WorkflowNotice } from '@/lib/chat-workflow-notice';
import { AssistantReminderCard, reminderFor } from './AssistantReminderCard';
import { formatMessageTime } from '../format';
import { formatElapsedDuration } from '@/lib/assistant-task-notes';
import { TaskAssignmentCard } from '../task-assignment-card';
import { useHumanNames, useRuntimeMap } from '../runtime-map-context';

interface MessageBubbleProps {
  historicalAnswer?: boolean;
  groupChat?: boolean;
  message: DisplayMessage;
  showSender: boolean;
  isContinuation: boolean;
  replyQuote?: React.ReactNode;
  onReply?: (_message: DisplayMessage) => void;
  onStopExecution?: () => void;
  onCopy?: (_message: DisplayMessage) => boolean | void | Promise<boolean | void>;
  onOpenThread?: (_message: DisplayMessage) => void;
  onEdit?: (_message: DisplayMessage, _newContent: string) => Promise<void> | void;
  onDelete?: (_message: DisplayMessage) => void;
  onResend?: (_message: DisplayMessage) => void;
  onCancel?: (_message: DisplayMessage) => void;
  onSendConfirmation?: (_content: string, _sender?: string, _eventId?: string, _answer?: ConfirmationAnswerField) => AnswerSendResult;
  /** Opens the task or team file panel from an assignment card. */
  onOpenRoomFiles?: () => void;
  /**
   * Opens the owning worker's read-only QwenPaw sessions (C / #1295).
   * Only worker senders get a clickable avatar; humans do not.
   */
  onOpenAgentInfo?: (_workerName: string, _sender: string) => void;
  senderShort?: string;
  memberMap?: Record<string, string>;
  /** Latest m.read receipts of every user in the room (for ✓✓ read indicator). */
  readReceipts?: Record<string, ReadReceiptEntry>;
  currentUserId?: string | null;
  /**
   * Live session state of the sender, when the sender is a worker (A17
   * status dot on the avatar). Undefined for humans / unknown senders.
   */
  senderStatus?: WorkerSessionState | null;
}

/**
 * ChatIR turn states that need a visible explanation: a detached thread, a
 * run that never produced an answer, and a run that just opened.
 */
function TurnStateNote({
  state,
  hasBlocks,
}: {
  state: DisplayMessage['turnState'];
  hasBlocks: boolean;
}) {
  if (state === 'stopped') {
    return (
      <p className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground" data-turn-state="stopped">
        <CircleSlash className="h-3 w-3 shrink-0" aria-hidden="true" />
        已停止
      </p>
    );
  }
  if (state === 'detached') {
    return (
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground/70" data-turn-state="detached">
        <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
        原消息不在当前加载范围，以下为该话题中的回复
      </p>
    );
  }
  if (state === 'interrupted') {
    return (
      <p className="flex items-center gap-1.5 whitespace-nowrap text-xs text-status-waiting" data-turn-state="interrupted">
        <CircleSlash className="h-3 w-3 shrink-0" aria-hidden="true" />
        本轮未生成最终答复
      </p>
    );
  }
  if (state === 'pending' && !hasBlocks) {
    return (
      <p className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground" data-turn-state="pending">
        <Loader2 className="h-3 w-3 shrink-0 animate-spin" aria-hidden="true" />
        等待回复…
      </p>
    );
  }
  return null;
}

function MessageTime({ timestamp }: { timestamp: number }) {
  return (
    <span className="whitespace-nowrap text-xs text-muted-foreground/60 select-none">
      {formatMessageTime(timestamp)}
    </span>
  );
}

function TurnElapsed({ startedAt, endedAt }: NonNullable<DisplayMessage['turnTiming']>) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (endedAt !== undefined) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [endedAt, startedAt]);

  const elapsed = formatElapsedDuration(Math.max(0, (endedAt ?? now) - startedAt));
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground tabular-nums" data-chat-turn-elapsed>
      <span aria-hidden="true">·</span> {endedAt === undefined ? '已用时' : '耗时'} {elapsed}
    </span>
  );
}

function WorkflowNoticeRow({ notice, sender, timestamp }: { notice: WorkflowNotice; sender: string; timestamp: number }) {
  const Icon = notice.attention ? AlertTriangle : notice.kind === 'artifact' ? Paperclip : notice.kind === 'submitted' ? Check : ListChecks;
  return <div role="note" aria-label={notice.title} data-workflow-notice={notice.kind} className="mx-9 my-2 max-w-xl rounded-lg border border-border/50 bg-muted/20 px-3 py-2.5">
    <div className="flex items-start gap-2">
      <Icon aria-hidden="true" className={notice.attention ? 'mt-0.5 size-3.5 shrink-0 text-status-waiting' : 'mt-0.5 size-3.5 shrink-0 text-muted-foreground'} />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-xs font-medium text-foreground">{notice.title}</p>
        {notice.subject && <p className="text-sm leading-5 text-foreground/85">{notice.subject}</p>}
        {notice.description && <p className="text-xs leading-5 text-muted-foreground">{notice.description}</p>}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground/70">
          <span>{sender}</span><MessageTime timestamp={timestamp} />
          <details className="w-full">
            <summary className="w-fit cursor-pointer text-xs text-muted-foreground/70 hover:text-foreground">原始通知</summary>
            <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-words border-t border-border/40 pt-2 font-mono text-xs leading-5">{notice.body}</pre>
          </details>
        </div>
      </div>
    </div>
  </div>;
}

/**
 * Controller lifecycle announcements (worker container paused / resumed) are
 * status, not conversation: show a compact centered notice instead of a
 * sender bubble, while keeping the original text in the hover title.
 */
function LifecycleNoticeRow({
  notice,
  timestamp,
}: {
  notice: WorkerLifecycleNotice;
  timestamp: number;
}) {
  const Icon = notice.kind === 'paused' ? PauseCircle : PlayCircle;
  const label =
    notice.kind === 'paused'
      ? '已自动暂停，指派任务后将自动恢复'
      : '已自动恢复';
  return (
    <div className="flex justify-center py-1" data-lifecycle-notice={notice.kind}>
      <div
        role="status"
        title={notice.body}
        className="flex max-w-[92%] items-start gap-1.5 rounded-md border border-border/40 bg-muted/30 px-2.5 py-1 text-xs leading-relaxed text-muted-foreground"
      >
        <Icon className="mt-[1px] h-3 w-3 shrink-0" aria-hidden="true" />
        <span className="min-w-0 break-words">
          <span className="font-medium text-foreground/80">Worker {notice.worker}</span>{' '}
          {label}
        </span>
        <MessageTime timestamp={timestamp} />
      </div>
    </div>
  );
}

// Stable per-sender palette so different workers in a team room are visually
// distinguishable at a glance (avatar + sender name share the same tone).
const SENDER_PALETTE = [
  { avatar: 'bg-sky-500/15 text-sky-700 dark:text-sky-300', name: 'text-sky-600 dark:text-sky-400' },
  { avatar: 'bg-violet-500/15 text-violet-700 dark:text-violet-300', name: 'text-violet-600 dark:text-violet-400' },
  { avatar: 'bg-amber-500/15 text-amber-700 dark:text-amber-300', name: 'text-amber-600 dark:text-amber-400' },
  { avatar: 'bg-rose-500/15 text-rose-700 dark:text-rose-300', name: 'text-rose-600 dark:text-rose-400' },
  { avatar: 'bg-teal-500/15 text-teal-700 dark:text-teal-300', name: 'text-teal-600 dark:text-teal-400' },
  { avatar: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300', name: 'text-indigo-600 dark:text-indigo-400' },
  { avatar: 'bg-orange-500/15 text-orange-700 dark:text-orange-300', name: 'text-orange-600 dark:text-orange-400' },
  { avatar: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300', name: 'text-cyan-600 dark:text-cyan-400' },
];

function senderPaletteIndex(sender: string): number {
  let hash = 0;
  for (let i = 0; i < sender.length; i++) {
    hash = (hash * 31 + sender.charCodeAt(i)) >>> 0;
  }
  return hash % SENDER_PALETTE.length;
}

function senderPalette(sender: string) {
  return SENDER_PALETTE[senderPaletteIndex(sender)];
}

// A17 task status dot (9/18 convention), now shared: the visual lives in
// `WorkerSessionCornerDot` so message avatars and the member list use the
// exact same dot (one source of truth — 9/19 member-list addition).

function ActionIcon({ path, size = 11, label }: { path: string; size?: number; label: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-label={label}>
      <path d={path} />
    </svg>
  );
}

  const ICON_PATHS = {
  reply: 'M9 10 4 15l5 5M4 15h11a5 5 0 0 0 0-10h-3',
  thread: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  edit: 'M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z',
  trash: 'M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14z',
  copy: 'M8 10a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2zM4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2',
  cancel: 'M6 6l12 12M18 6L6 18',
  resend: 'M1 4v6h6M3.51 15a9 9 0 1 0 2.13-9.36L1 10',
  folder: 'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z',
};

function ActionButton({
  title,
  icon,
  iconNode,
  tone,
  onClick,
}: {
  title: string;
  icon?: string;
  iconNode?: React.ReactNode;
  /** 追加到按钮上的色类（复制失败时标红），不传就走默认的 muted。 */
  tone?: string;
  onClick: (_e: React.MouseEvent) => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`group/action relative grid size-6 place-items-center text-muted-foreground hover:text-foreground transition-colors ${tone ?? ''}`}
      aria-label={title}
    >
      {iconNode ?? (icon ? <ActionIcon path={icon} label={title} /> : null)}
      <span aria-hidden="true" className="pointer-events-none invisible absolute bottom-full left-1/2 z-20 mb-1 -translate-x-1/2 whitespace-nowrap rounded-md bg-popover px-2 py-1 text-xs text-popover-foreground shadow-sm ring-1 ring-border group-hover/action:visible group-focus-visible/action:visible">
        {title}
      </span>
    </button>
  );
}

/**
 * 消息操作行上的复制按钮（方案 v3 B-4）。
 *
 * 复制这种操作「点了就该有回执」：原来只调一次 onCopy，不告诉用户成没成，
 * 而内网 http 部署下 navigator.clipboard 直接不存在，点了其实是没复制上的。
 * 这里等调用结果：成功 1.6 秒内把图标换成对勾，失败就明说失败（写入已经过了
 * `@/lib/use-copy-to-clipboard` 的 execCommand 兜底，两条路都不通才报失败），
 * 让用户改用手动选中复制。
 *
 * 不叫 CopyButton 是因为 `@/components/dashboard/copy-button.tsx` 已有一个通用
 * 复制按钮：那个是 Button 壳、只负责写一段文本；消息操作行要贴齐同排的
 * ActionButton 小图标样式，还要能报失败，所以只共用它底下的写入路径。
 */
function MessageCopyAction({
  message,
  onCopy,
}: {
  message: DisplayMessage;
  onCopy: NonNullable<MessageBubbleProps['onCopy']>;
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  const label =
    state === 'copied' ? '已复制到剪贴板' : state === 'failed' ? '复制失败，请手动选中文字复制' : '复制';

  return (
    <ActionButton
      title={label}
      tone={state === 'failed' ? 'text-status-failed' : undefined}
      iconNode={
        state === 'copied' ? (
          <Check className="size-[11px] text-status-done" aria-hidden="true" />
        ) : (
          <Copy className="size-[11px]" aria-hidden="true" />
        )
      }
      onClick={() => {
        void (async () => {
          const result = await onCopy(message);
          // 调用方没返回值（旧的 void 型调用点）时不猜失败，按已复制处理。
          setState(result === false ? 'failed' : 'copied');
          if (timerRef.current) clearTimeout(timerRef.current);
          timerRef.current = setTimeout(() => setState('idle'), 1600);
        })();
      }}
    />
  );
}

export const DirectAssistantContext = createContext<string | undefined>(undefined);
export const ImplicitRecipientContext = createContext<string | undefined>(undefined);

export function MessageBubble({
  historicalAnswer,
  groupChat = false,
  message,
  showSender,
  isContinuation,
  replyQuote,
  onReply,
  onStopExecution,
  onCopy,
  onOpenThread,
  onEdit,
  onDelete,
  onResend,
  onCancel,
  onSendConfirmation,
  onOpenRoomFiles,
  onOpenAgentInfo,
  senderShort,
  memberMap,
  readReceipts,
  currentUserId,
  senderStatus,
}: MessageBubbleProps) {
  const [isHovered, setIsHovered] = useState(false);
  const ime = useImeGuard();
  const [showActions, setShowActions] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [observedLiveTurn, setObservedLiveTurn] = useState<{ id: string; nativeStreaming: boolean }>();
  const rowId = message.executionStartId ?? message.id;
  const liveTurn = !message.isMe && (message.turnState === 'pending' || message.turnState === 'running' || message.isStreaming);
  if (liveTurn && (observedLiveTurn?.id !== rowId || (message.isStreaming && !observedLiveTurn.nativeStreaming))) {
    setObservedLiveTurn({ id: rowId, nativeStreaming: Boolean(message.isStreaming) });
  }
  const animateAnswer = message.turnState === 'finalized' && observedLiveTurn?.id === rowId && !observedLiveTurn.nativeStreaming;
  const smoothAnswer = (message.hasAnswerPreview || (message.runId && message.turnId && message.isStreaming)) && observedLiveTurn?.id === rowId;
  const awaitingOutput = message.id === message.executionStartId;

  const directAssistantId = useContext(DirectAssistantContext);
  const secureSender = useContext(SecureInputSender);
  const supplementReceipts = useContext(GroupReadReceiptsContext);
  const answerContent = message.answerRawContent ?? message.rawContent;
  const isDirectAssistant = !message.isMe && message.sender === directAssistantId;
  const showAvatar = (!isContinuation && showSender) || (message.isMe && !!message.mediaUrl);

  // Sender identity, resolved with priority: owning worker name → room member
  // display name → MXID localpart. In team rooms several workers talk in the
  // same conversation, so surfacing the worker identity (name + runtime badge
  // + stable color) is what makes messages distinguishable.
  const senderOwner = useRuntimeMap()[message.sender];
  const senderLabel = senderOwner?.displayName
    || message.workerName
    || memberMap?.[message.sender]
    || senderShort
    || message.senderShort;
  const senderColor = senderPalette(message.sender).name;
  const humanName = useHumanNames()[message.sender];
  const ownAccount = useAgentTeamsStore(state => message.isMe ? state.sessionUser : null);
  const avatarWorker = message.workerName ?? senderOwner?.workerName;
  const isAgentMessage = !message.isMe && Boolean(senderOwner || message.workerName || message.runtime || message.agentStatus || message.isStreaming);
  const workflowNotice = !message.isMe && !message.isStreaming && !message.mediaUrl
    && (message.workerName || message.runtime || isManagerSender(message.sender, senderLabel))
    ? parseWorkflowNotice(message.content, message.runtime, message.rawContent) : null;

  // The manager bot's container lifecycle lines are rendered as a status
  // notice rather than a conversation bubble.
  const lifecycleNotice = useMemo(() => {
    if (message.isMe || message.isStreaming) return null;
    const label = message.workerName || memberMap?.[message.sender] || senderLabel;
    return senderOwner?.displayName || isManagerSender(message.sender, label)
      ? parseWorkerLifecycleNotice(message.content)
      : null;
  }, [message.isMe, message.isStreaming, message.workerName, message.sender, message.content, memberMap, senderLabel, senderOwner?.displayName]);

  const mediaFilename = ['m.image', 'm.video', 'm.file'].includes(message.type ?? '') && typeof message.rawContent?.filename === 'string'
    ? message.rawContent.filename : undefined;
  const roomFile = roomAttachment(message.rawContent);
  const parsedBlocks = useMemo<ParsedA2uiBlock[]>(() => {
    const attachment = roomAttachment(message.rawContent);
    if (attachment && message.content?.endsWith(attachmentSuffix(attachment))) {
      const text = message.content.slice(0, -attachmentSuffix(attachment).length);
      const refs = message.fileRefs ?? parseFileRefs(message.rawContent?.[FILE_REFS_CONTENT_KEY]);
      return [...(text && text !== attachment.name ? [{ type: 'text' as const, text: fileReferenceDisplayBody(text, refs) }] : []),
        ...(refs.length ? [{ type: 'file_refs' as const, refs }] : [])];
    }
    if (mediaFilename && message.mediaUrl) {
      const refs = message.fileRefs ?? parseFileRefs(message.rawContent?.[FILE_REFS_CONTENT_KEY]);
      const text = fileReferenceDisplayBody(message.content, refs) || mediaFilename;
      return [{ type: 'text', text }, ...(refs.length ? [{ type: 'file_refs', refs } as const] : [])];
    }
    // Turn-coalesced messages carry blocks already normalized from their
    // constituent Matrix events (placeholder + process notices + answer).
    if (message.precomputedBlocks) return message.precomputedBlocks;
    // Same guard as hitl-inbox: relation-only / structured-run events may
    // arrive without a string body (#1436).
    return normalizeToBlocks({
      body: typeof message.content === 'string' ? message.content : '',
      formattedBody: typeof message.formattedContent === 'string' ? message.formattedContent : undefined,
      content: { ...message.rawContent, ...(message.fileRefs?.length ? { 'com.agentteams.file_refs': { refs: message.fileRefs } } : {}) },
      isStreaming: !!message.isStreaming,
      isMine: message.isMe,
      runtime: message.runtime ?? null,
    });
  }, [mediaFilename, message.mediaUrl, message.precomputedBlocks, message.content, message.formattedContent, message.rawContent, message.fileRefs, message.isStreaming, message.isMe, message.runtime]);
  // A turn may contain several independent text blocks. Only the projected
  // answer owns the reveal animation, even when a tool is still streaming.
  const assembled = Boolean(message.precomputedBlocks && message.turnId);
  const answerIndex = assembled || message.hasAnswerPreview
    ? parsedBlocks.findLastIndex(block => block.type === 'text' && !block.isIntermediate && !!block.text && block.text === message.content)
    : parsedBlocks.findIndex(block => block.type === 'text' && block.text && !block.isIntermediate);
  const implicitRecipientId = useContext(ImplicitRecipientContext);
  const mentionedUserIds = (message.rawContent?.['m.mentions'] as { user_ids?: string[] } | undefined)?.user_ids;
  const completedWithAnswer = message.turnState === 'finalized' && !message.isStreaming
    && typeof message.content === 'string' && !!message.content.trim();

  const canFoldReply = !liveTurn && !message.isStreaming && message.status !== 'sending'
    && message.status !== 'error' && (!message.turnState || completedWithAnswer)
    && (groupChat || (historicalAnswer && isDirectAssistant));
  const foldOwnText = message.isMe && !!directAssistantId;

  // One stable process disclosure per message, even when text or a delivery
  // separates two tool calls. Preserve the order of visible content below it.
  const { processBlocks, folded } = useMemo(() => {
    const processBlocks: ParsedA2uiBlock[] = [];
    const folded = new Set<number>();
    if (message.isMe) return { processBlocks, folded };
    let historyEnd = completedWithAnswer ? parsedBlocks.length : 0;
    if (liveTurn) {
      parsedBlocks.forEach((block, index) => {
        if (block.type === 'text' && block.text?.trim() && parsedBlocks[index - 1]?.type !== 'text') {
          historyEnd = index;
        }
      });
    }
    parsedBlocks.forEach((block, index) => {
      if (isProcessBlock(block) || (index < historyEnd && block.isIntermediate && block.type === 'text')) {
        folded.add(index);
        processBlocks.push(block);
      }
    });
    return { processBlocks, folded };
  }, [parsedBlocks, completedWithAnswer, liveTurn, message.isMe]);
  const livePreview = !message.isMe && !awaitingOutput && message.hasAnswerPreview && message.turnState === 'running';
  const singleThought = message.turnState === 'finalized' && !message.isStreaming
    && processBlocks.length === 1 && processBlocks[0].type === 'thinking' ? processBlocks[0] : undefined;
  const thoughtIcon = singleThought && (
    <ThinkingCard content={singleThought.content ?? ''} title={message.runtime === 'codex' ? '推理摘要' : undefined} compact />
  );

  // Feed the Worker card vitals strip: count this message's tool_call blocks
  // once it is final (delta-guarded per event id, so revisions don't double
  // count). Best-effort — never blocks rendering.
  const toolCallBlockCount = useMemo(
    () => parsedBlocks.filter((block) => block.type === 'tool_call').length,
    [parsedBlocks],
  );
  useEffect(() => {
    if (message.workerName && message.eventId && toolCallBlockCount > 0 && !message.isStreaming) {
      recordToolCalls(message.workerName, message.eventId, toolCallBlockCount);
    }
  }, [message.workerName, message.eventId, toolCallBlockCount, message.isStreaming]);

  // 干预卡答复：额外把结构化回写字段（confirmation_id / answer / actor）递上去，
  // 并把「是否真的写进了房间」回传给卡片（方案 v3 C-3）。
  const handleConfirmationApprove = useCallback((reply: string, answer?: ConfirmationAnswerField): AnswerSendResult => {
    if (!onSendConfirmation) return false;
    return onSendConfirmation(reply, message.sender, message.eventId, answer);
  }, [onSendConfirmation, message.sender, message.eventId]);

  const handleConfirmationReject = useCallback((reply: string, answer?: ConfirmationAnswerField): AnswerSendResult => {
    if (!onSendConfirmation) return false;
    return onSendConfirmation(reply, message.sender, message.eventId, answer);
  }, [onSendConfirmation, message.sender, message.eventId]);
  const actionsVisible = isHovered || showActions;

  // element-web style delivery state for my own messages:
  // sending → spinner, sent → gray ✓, read by another member → green ✓.
  const isReadByOthers =
    !message.rawContent?.[READ_AUDIENCE_KEY] && message.isMe && !message.status && !!readReceipts
      ? isMessageReadByOthers(message, currentUserId, readReceipts)
      : false;

  const startEdit = useCallback(() => {
    setEditValue(message.content);
    setEditError(null);
    setIsEditing(true);
    setShowActions(false);
  }, [message.content]);

  const cancelEdit = useCallback(() => {
    setIsEditing(false);
    setEditError(null);
  }, []);

  const submitEdit = useCallback(async () => {
    const trimmed = editValue.trim();
    if (!trimmed || !onEdit) return;
    try {
      await onEdit(message, trimmed);
      setIsEditing(false);
      setEditError(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : '编辑失败');
    }
  }, [editValue, message, onEdit]);

  const isTextBubble = message.type === 'm.text' && !message.mediaUrl;
  const bubbleClasses = [
    'break-words text-sm leading-relaxed text-foreground',
    isTextBubble ? 'w-fit max-w-full' : 'w-full',
    message.isMe && message.mediaUrl ? '[&_.matrix-message-content]:flex [&_.matrix-message-content]:flex-col [&_.matrix-message-content]:items-end' : '',
    message.status === 'sending' ? 'opacity-70' : '',
  ].join(' ');

  if (lifecycleNotice) {
    return <LifecycleNoticeRow notice={lifecycleNotice} timestamp={message.timestamp} />;
  }
  if (workflowNotice?.kind === 'model-health') {
    return (
      <div role="note" aria-label={workflowNotice.title} title={workflowNotice.body}
        className="flex items-center gap-2 py-1 text-xs text-muted-foreground">
        <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0 text-status-waiting" />
        <span>{senderLabel} · {workflowNotice.title}</span>
        <MessageTime timestamp={message.timestamp} />
      </div>
    );
  }
  if (workflowNotice && parsedBlocks.every(block => block.type === 'text')) {
    if (workflowNotice.kind === 'assigned') return <TaskAssignmentCard notice={workflowNotice} sender={senderLabel} timestamp={message.timestamp} onOpenFiles={onOpenRoomFiles} />;
    return <WorkflowNoticeRow notice={workflowNotice} sender={senderLabel} timestamp={message.timestamp} />;
  }

  const activity = interactionActivity(message.content, message.rawContent, message.isMe);
  const visibleTurnTiming = !message.isMe && message.turnTiming
    && (message.turnTiming.endedAt !== undefined || message.turnState === 'pending' || message.turnState === 'running')
    ? message.turnTiming : undefined;
  const statusBadges = (
    <>
      {message.isEdited && !isAgentMessage && (
        <span
          className="shrink-0 text-xs text-muted-foreground italic"
          title={
            message.revisionCount
              ? `已编辑 ${message.revisionCount} 次`
              : '已编辑（服务端未回报编辑次数）'
          }
        >
          已编辑
        </span>
      )}
      {message.status === 'sending' && (
        <span className="shrink-0 text-xs text-muted-foreground italic">发送中...</span>
      )}
      {message.status === 'error' && (
        <span className="shrink-0 text-xs text-status-failed italic">发送失败</span>
      )}
    </>
  );
  const supplementStatus = message.isMe && message.status !== 'sending' && message.status !== 'error'
    ? supplementReceiptLabel(message, supplementReceipts.get(message.eventId ?? '') ?? []) : null;
  const reminder = !message.isMe && !message.isStreaming && !message.mediaUrl && parsedBlocks.length === 1 &&
    parsedBlocks[0]?.type === 'text' && !parseInterventionHeuristic(message.content)
    ? reminderFor(answerContent?.['org.agentteams.assistant_reminder'], currentUserId) : null;
  const showMessageMeta = !message.isMe && !isDirectAssistant && (showAvatar || visibleTurnTiming);
  if (activity) {
    return <div role="status" className="flex items-center gap-2 py-2 pl-11 text-xs text-muted-foreground"><Check className="size-3.5 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{message.isMe ? '你' : senderLabel} · {activity}</span><MessageTime timestamp={message.timestamp} />{message.status === 'sending' && <span>发送中…</span>}{message.status === 'error' && <Button size="sm" variant="ghost" className="h-6 text-xs text-destructive" onClick={() => onResend?.(message)}>发送失败，重试</Button>}</div>;
  }

  return (
    <div
      data-chat-message={message.isMe ? 'user' : 'agent'}
      data-group-sender={groupChat ? message.isMe ? 'self' : isAgentMessage || isManagerSender(message.sender, senderLabel) ? 'agent' : 'human' : undefined}
      data-assistant-reply={isDirectAssistant ? message.mediaUrl ? 'media' : isContinuation ? 'continuation' : 'turn' : undefined}
      className={`group/message relative flex gap-3 py-0.5 ${!isContinuation ? 'mt-1.5' : ''} ${message.isMe ? 'flex-row-reverse' : ''}`}
      onClick={() => {
        // Mobile: tap the message to toggle the action bar (desktop uses hover).
        if (window.matchMedia?.('(hover: none)').matches) setShowActions(v => !v);
      }}
    >
      {/* Avatar column: mirrors the bubble side (own messages on the right).
          Agent avatars open the basic information dialog.
          AgentPresenceCard adds a separate control for Worker status. */}
      {!isDirectAssistant && (
        <div data-chat-avatar className="w-[30px] shrink-0">
          {showAvatar && (
            <AgentPresenceCard
              sender={message.sender}
              workerName={message.workerName}
              senderLabel={senderLabel}
              senderStatus={senderStatus}
            >
              <button
                type="button"
                disabled={!avatarWorker || !onOpenAgentInfo}
                onClick={(e) => {
                  e.stopPropagation();
                  if (avatarWorker && onOpenAgentInfo) onOpenAgentInfo(avatarWorker, message.sender);
                }}
                title={avatarWorker && onOpenAgentInfo ? `查看 ${senderLabel} 的基本信息` : undefined}
                aria-label={avatarWorker && onOpenAgentInfo ? `查看 ${senderLabel} 的基本信息` : undefined}
                className={
                  avatarWorker && onOpenAgentInfo
                    ? 'relative h-[30px] w-[30px] cursor-pointer rounded-[9px] transition-opacity hover:opacity-80 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50'
                    : 'relative h-[30px] w-[30px]'
                }
              >
                <AccountAvatar kind={avatarWorker ? 'agent' : 'human'} name={avatarWorker || ownAccount || humanName || message.senderShort}
                  label={senderLabel} className="size-[30px] rounded-[9px]"
                  fallbackClassName={`rounded-[9px] text-xs font-semibold ${message.isMe ? 'bg-primary/15 text-primary' : senderPalette(message.sender).avatar}`} />
                {senderStatus && !message.isMe && <WorkerSessionCornerDot state={senderStatus} />}
              </button>
            </AgentPresenceCard>
          )}
        </div>
      )}

      <div className={`flex min-w-0 flex-1 flex-col ${message.isMe ? 'items-end' : 'items-start'}`} onMouseLeave={() => setIsHovered(false)}>
        {showMessageMeta && (
          <div data-chat-message-meta className="mb-0.5 flex w-full min-w-0 items-baseline gap-2">
            <span className={`min-w-0 truncate text-sm font-semibold ${senderColor}`} title={senderLabel}>
              {senderLabel}
            </span>
            {statusBadges}
            <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap">
              <MessageTime timestamp={message.timestamp} />
              {visibleTurnTiming && <TurnElapsed {...visibleTurnTiming} />}
            </span>
            {!replyQuote && thoughtIcon}
          </div>
        )}

        <div data-chat-message-body onMouseEnter={() => setIsHovered(true)} className={`flex w-full items-start gap-2 ${message.isMe ? 'flex-row-reverse' : ''}`}>
          {isEditing ? (
            <div className={`w-full ${message.isMe ? 'items-end' : 'items-start'} flex flex-col gap-1.5`}>
              <textarea
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                onKeyDown={(e) => {
                  if (ime.isImeKey(e)) return;
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    submitEdit();
                  }
                  if (e.key === 'Escape') cancelEdit();
                }}
                autoFocus
                onCompositionStart={ime.onCompositionStart}
                onCompositionEnd={ime.onCompositionEnd}
                rows={2}
                className="w-full min-w-[280px] resize-none rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              />
              {editError && (
                <span className="text-xs text-red-500">{editError}</span>
              )}
              <div className="flex items-center gap-1.5">
                <Button size="sm" className="h-6 px-2 text-xs" onClick={submitEdit}>
                  保存
                </Button>
                <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={cancelEdit}>
                  取消
                </Button>
              </div>
            </div>
          ) : (
            <div data-message-body className={`flex w-full min-w-0 flex-col gap-1 ${message.isMe ? 'items-end' : 'items-start'}`}>
              {replyQuote && thoughtIcon ? <div className="flex max-w-full min-w-0 items-center gap-1">{replyQuote}{thoughtIcon}</div> : replyQuote}
              {awaitingOutput && !processBlocks.length && <div data-chat-thinking role="status"><ThinkingStatus /></div>}
              {processBlocks.length > 0 && !singleThought && (
                <div key={rowId} data-process-group className="w-full">
                  <RunProcessDisclosure
                    blocks={processBlocks}
                    directAssistant={isDirectAssistant}
                    completed={message.runCompleted}
                    continuedToolActive={message.continuedToolActive}
                    isStreaming={!!message.isStreaming}
                    active={message.turnState ? message.turnState === 'pending' || message.turnState === 'running' : undefined}
                    runtime={message.runtime ?? null}
                    eventId={message.eventId}
                    revisionCount={message.revisionCount}
                  />
                </div>
              )}
              {livePreview && !processBlocks.length && (
                <div role="status" className="mt-1 flex w-full max-w-2xl items-center gap-2 rounded-md bg-muted/55 px-3 py-1.5 text-xs">
                  <ProcessingLabel />
                </div>
              )}
              {roomFile && <RoomFileDownload item={roomFile} />}
              {parsedBlocks.map((block, idx) => {
                if (block.type === 'text' && secureSender && message.sender === secureSender &&
                    !message.isMe && !liveTurn && !block.isStreaming && !block.isIntermediate && onSendConfirmation &&
                    message.turnState !== 'stopped' && !message.mediaUrl && message.type === 'm.text' &&
                    !answerContent?.['org.agentteams.answer_preview'] && !answerContent?.['org.agentteams.progress_only'] &&
                    !answerContent?.['org.agentteams.approval'] && !message.formattedContent?.trimStart().startsWith('<mx-reply>') &&
                    !message.isThreadReply && (answerContent?.['m.relates_to'] as { rel_type?: string } | undefined)?.rel_type !== 'm.thread') {
                  const card = secureInputMessage(block.text ?? '');
                  if (card) return <div key={card.id} className="max-w-full space-y-2">
                    {card.before && <MarkdownMessage content={card.before} memberMap={memberMap} />}
                    <SecureInputCard id={card.id} onReply={handleConfirmationApprove} />
                    {card.after && <MarkdownMessage content={card.after} memberMap={memberMap} />}
                  </div>;
                }
                if (folded.has(idx)) return null;
                if (block.type === 'confirmation' && onSendConfirmation) {
                  // F2.1 分流：v2 结构化提问（question/options/questions）走
                  // 选项式干预卡；v1 二态工具确认保持原卡（向后兼容）。
                  if (isInterventionConfirmation(block)) {
                    return (
                      <div key={idx} className="w-full">
                        <InterventionCard
                          payload={(block as RuntimeConfirmationBlock).payload}
                          onAnswer={handleConfirmationApprove}
                        />
                      </div>
                    );
                  }
                  const confirmation = toConfirmationCardPayload(block.payload ?? {});
                  const sourceEventId = message.eventId ?? message.id;
                  return (
                    <div key={idx} className="w-full">
                      <ConfirmationCard
                        receipt={confirmation.runtimeApproval ? message.approvalReceipt : undefined}
                        payload={{ ...confirmation, sourceEventId,
                          ...(confirmation.runtimeApproval || !confirmation.requestId ? { resolutionKey: sourceEventId } : {}),
                        }}
                        onApprove={handleConfirmationApprove}
                        onReject={handleConfirmationReject}
                        onCancel={handleConfirmationReject}
                      />
                    </div>
                  );
                }
                if (block.type === 'review.report') {
                  // F3.1 结构化审查报告卡；无结构时本分支不触发，
                  // 消息照常走 Markdown 渲染（降级不丢内容）。
                  return (
                    <div key={idx} className="w-full">
                      <ReviewReportCard
                        body={message.content}
                        payload={block.payload as unknown as import('@/lib/a2ui/protocol').RuntimeReviewReportBlock['payload']}
                        eventId={message.eventId}
                        onSend={
                          onSendConfirmation
                            ? (content) => onSendConfirmation(content, message.sender, message.eventId)
                            : undefined
                        }
                      />
                    </div>
                  );
                }
                if (block.type === 'tool_call') {
                  return (
                    <div key={idx} className="w-full">
                      <ToolCallView
                        payload={block.payload as ToolCallPayload}
                        runtime={block.runtimeHint}
                        eventId={message.eventId}
                        revisionCount={message.revisionCount}
                      />
                    </div>
                  );
                }
                if (block.type === 'workflow') {
                  return <WorkflowCard key={idx} payload={block.payload as import('@/lib/a2ui/workflow').WorkflowPayload} />;
                }
                if (block.type === 'thinking') {
                  return (
                    <div key={idx} className="w-full">
                      <ThinkingCard
                        content={block.content || ''}
                        isStreaming={block.isStreaming ?? message.isStreaming}
                        runtime={block.runtimeHint}
                        eventId={message.eventId}
                        revisionCount={message.revisionCount}
                      />
                    </div>
                  );
                }
                if ((block.type === 'end' || block.type === 'error') && block.payload) {
                  if (block.type === 'end' && (block.payload.kind === 'completed' || block.payload.kind === 'quiet')) return null;
                  return (
                    <div key={idx} className="w-full">
                      <RunEndingNote payload={block.payload as unknown as RunEndingPayload} />
                    </div>
                  );
                }
                if (block.type === 'card') {
                  return <div key={idx} className="w-full"><StreamingCard payload={block.payload as Record<string, unknown>} /></div>;
                }
                if (block.type === 'a2ui' && block.isStreaming) {
                  return (
                    <div key={idx} className="w-full rounded-xl border border-border/60 bg-card/70 px-3 py-1 shadow-sm">
                      <div className="flex items-center gap-2 py-1 text-xs text-muted-foreground">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>正在生成交互内容...</span>
                      </div>
                    </div>
                  );
                }
                if (block.type === 'a2ui' && block.messages) {
                  return <div key={idx} className="w-full rounded-xl border border-border/60 bg-card/70 px-3 py-1 shadow-sm"><A2uiMessage messages={block.messages} /></div>;
                }
                if (block.type === 'attachment' && block.payload) {
                  const attachment = block.payload as unknown as AttachmentPayload;
                  if (!attachment.taskFile && /^(image|video)\//.test(attachment.mimetype)) {
                    return (
                      <div key={idx} className="w-full">
                        <MarkdownMessage
                          content={attachment.filename}
                          msgType={attachment.mimetype.startsWith('image/') ? 'm.image' : 'm.video'}
                          mediaFilename={attachment.filename}
                          mediaUrl={attachment.url}
                          mediaInfo={{ mimetype: attachment.mimetype, size: attachment.size }}
                        />
                      </div>
                    );
                  }
                  return (
                    <div key={idx} className="w-full">
                      <AttachmentCard chat={isDirectAssistant || message.isMe} outgoing={message.isMe} payload={attachment} />
                    </div>
                  );
                }
                if (block.type === 'file_refs' && block.refs && block.refs.length > 0) {
                  return (
                    <div key={idx} className="w-full">
                      <FileRefChips refs={block.refs} className={message.isMe ? 'items-end' : 'items-start'} />
                    </div>
                  );
                }
                if (block.type === 'text' && block.text) {
                  const foldable = !block.isIntermediate && !block.text.includes('![') && (foldOwnText || canFoldReply);
                  const album = mediaFilename && message.mediaUrl && message.type === 'm.image' && matrixAlbum(message.rawContent);
                  if (album) {
                    const caption = block.text.trim() !== mediaFilename && <MarkdownMessage content={block.text} memberMap={memberMap} />;
                    return <div key={idx} className="min-w-0 space-y-2">
                      {caption && <div data-chat-text>{foldable ? <CollapsibleText answer={groupChat || !message.isMe}>{caption}</CollapsibleText> : caption}</div>}
                      <Gallery images={album} />
                    </div>;
                  }
                  const deployment = message.isMe && secureSender && parsedBlocks.length === 1 &&
                    /^请部署小队 ([a-z][a-z0-9-]{0,9})，持久记录请求 [0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}。按官网清单 https:\/\/agentteams\.cloud\/skills\/[a-z0-9-]+\/manifest\.json 版本 1\.\d+\.\d+ 的以下快照执行。\s*(?:\n|$)/.exec(message.content.trimStart());
                  if (deployment) {
                    return (
                      <details key={idx} data-chat-bubble className={bubbleClasses}>
                        <summary className="cursor-pointer">部署小队 · {deployment[1]}</summary>
                        <div className="mt-2 whitespace-pre-wrap break-words">{message.content.replace(/^ +/gm, '')}</div>
                      </details>
                    );
                  }
                  // F2.1 降级完整形态：上游未发 v2 块时，Agent 文本回复中的
                  // 「问句 + 编号选项」升格为选项式干预卡（提交转自然语言
                  // 消息回房间）。发卡片能力在 Dashboard 侧，不依赖上游。
                  // 按 text block 逐个判定：多块消息里每块各自渲染，避免
                  // 整条消息判定后同一张卡在多个块上重复出现。block.text
                  // 可能是 formatted_body 的 HTML 片段，解析器内部会先剥标签。
                  const heuristic =
                    !mediaFilename && !message.isMe && !message.isStreaming && !block.isIntermediate
                      ? parseInterventionHeuristic(block.text)
                      : null;
                  if (heuristic && onSendConfirmation) {
                    const lead = heuristic.before && (
                      <div data-chat-bubble className={bubbleClasses}>
                        <MarkdownMessage content={heuristic.before} msgType={message.type}
                          mediaUrl={message.mediaUrl} mediaInfo={message.mediaInfo} memberMap={memberMap} />
                      </div>
                    );
                    const choices = (
                      <>
                        <InterventionCard
                          payload={heuristicToInterventionPayload(
                            heuristic,
                            `heuristic:${message.eventId ?? message.id}:${idx}`
                          )}
                          onAnswer={handleConfirmationApprove}
                        />
                        {/* 同一条消息里的其它问题（选项块之后）原样保留 */}
                        {heuristic.after && (
                          <div data-chat-bubble className={bubbleClasses}>
                            <MarkdownMessage
                              content={heuristic.after}
                              msgType={message.type}
                              mediaUrl={message.mediaUrl}
                              mediaInfo={message.mediaInfo}
                              memberMap={memberMap}
                            />
                          </div>
                        )}
                      </>
                    );
                    // Measure only the report. A short reminder with a tall choice list stays actionable.
                    return (
                      <div key={idx} className="w-full space-y-1.5">
                        {lead && canFoldReply && historicalAnswer
                          ? <CollapsibleText answer trailing={choices}>{lead}</CollapsibleText>
                          : <>{lead}{choices}</>}
                      </div>
                    );
                  }
                  if (reminder) return <AssistantReminderCard key={message.eventId ?? idx} card={reminder}
                    body={message.content} timestamp={message.timestamp}>
                    <MarkdownMessage content={message.content} memberMap={memberMap} />
                  </AssistantReminderCard>;
                  const answerText = isTextBubble && !block.isIntermediate
                    && idx === answerIndex && !block.text.includes('![');
                  const assistantAnswer = (isDirectAssistant || (groupChat && !message.isMe)) && answerText;
                  const body = (
                    <ProgressiveMarkdownMessage
                        content={idx === answerIndex && block.text === message.content ? message.stageMarkdown ?? block.text : block.text}
                        animate={Boolean((animateAnswer || smoothAnswer) && idx === answerIndex)}
                        live={Boolean(smoothAnswer)}
                        streamKey={idx === answerIndex && message.runId
                          ? JSON.stringify([message.sender, message.threadId, message.runId, message.detached ? message.turnId : undefined])
                          : undefined}
                        mentionedUserIds={idx === answerIndex
                          ? message.isMe && implicitRecipientId ? mentionedUserIds?.filter(id => id !== implicitRecipientId) : mentionedUserIds
                          : undefined}
                        formattedContent={mediaFilename ? message.formattedContent : message.formattedContent ? block.text : undefined}
                        msgType={message.type}
                        mediaUrl={message.mediaUrl}
                        mediaFilename={mediaFilename}
                        collapseCaption={foldable}
                        outgoingImage={message.isMe && message.type === 'm.image'}
                        outgoingFile={message.isMe}
                        saveImage={!message.status}
                        mediaInfo={message.mediaInfo}
                        memberMap={memberMap}
                        isStreaming={!message.hasAnswerPreview && message.isStreaming && (block.isStreaming ?? !assembled)}
                      />
                  );
                  return (
                    <div key={idx === answerIndex ? 'answer' : idx} data-chat-bubble data-chat-text={isTextBubble || undefined}
                      data-assistant-answer={assistantAnswer || undefined} className={bubbleClasses}>
                      {foldable && isTextBubble && (foldOwnText || idx === answerIndex)
                        ? <CollapsibleText answer={groupChat || !message.isMe}>{body}</CollapsibleText> : body}
                    </div>
                  );
                }
                return null;
              })}
              <ReviewLinks text={message.content} />
              {(!awaitingOutput || message.turnState === 'stopped') && <TurnStateNote state={message.turnState} hasBlocks={parsedBlocks.length > 0} />}
            </div>
          )}
        </div>

        <div data-chat-message-footer={!showMessageMeta || undefined} className="mt-1 flex max-w-full flex-wrap items-center gap-2 empty:hidden">
          {!reminder && !showMessageMeta && (
            <div className="flex items-center gap-1 text-xs">
              {statusBadges}
              <MessageTime timestamp={message.timestamp} />
              {visibleTurnTiming && <TurnElapsed {...visibleTurnTiming} />}
              {!replyQuote && thoughtIcon}
              {/* element-web style delivery ticks for my own messages */}
              {message.isMe && message.status === 'sending' && (
                <Loader2 className="w-3 h-3 animate-spin text-muted-foreground" aria-label="发送中" />
              )}
              {message.isMe && message.status === 'error' && (
                <span className="text-red-500 font-medium" title="发送失败">!</span>
              )}
              {message.isMe && !message.status && (
                isReadByOthers ? (
                  <Check className="w-3.5 h-3.5 text-emerald-500" aria-label="已读" />
                ) : (
                  <Check className="w-3.5 h-3.5 text-muted-foreground" aria-label="已发送" />
                )
              )}
            </div>
          )}
          {(message.replyCount ?? 0) > 0 && onOpenThread && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenThread(message);
              }}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-border/60 bg-card px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:text-primary"
              aria-label={`${message.replyCount} 条回复`}
              title={`查看 ${message.replyCount} 条回复`}
            >
              <span aria-hidden="true">↩</span>
              <span>{message.replyCount}</span>
            </button>
          )}
          {supplementStatus && <span className="text-xs text-muted-foreground">{supplementStatus}</span>}
          {message.isMe && !!message.rawContent?.[READ_AUDIENCE_KEY] && !message.status && <MessageReadStatus message={message} />}
        </div>

          <div
            role="group"
            aria-label="消息操作"
            className={`flex items-center text-muted-foreground empty:hidden ${actionsVisible ? '' : 'pointer-events-none opacity-0 focus-within:pointer-events-auto focus-within:opacity-100'} ${message.isMe ? 'self-end' : 'self-start'}`}
            onMouseEnter={() => setIsHovered(true)}
            onClick={(e) => e.stopPropagation()}
          >
            {onStopExecution && (
              <button type="button" aria-label="终止本轮执行" onClick={onStopExecution}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-accent hover:text-foreground">
                <CircleStop className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            {message.status === 'sending' && onCancel && (
              <ActionButton title="取消发送" icon={ICON_PATHS.cancel} onClick={() => onCancel(message)} />
            )}
            {message.status === 'error' && onResend && (
              <ActionButton title="重新发送" icon={ICON_PATHS.resend} onClick={() => onResend(message)} />
            )}
            {message.status === 'error' && onDelete && (
              <ActionButton title="移除" icon={ICON_PATHS.trash} onClick={() => onDelete(message)} />
            )}
            {message.isMe && !message.status && onEdit && (
              <ActionButton title="编辑" icon={ICON_PATHS.edit} onClick={startEdit} />
            )}
            {message.isMe && !message.status && onDelete && (
              <ActionButton title="删除" icon={ICON_PATHS.trash} onClick={() => onDelete(message)} />
            )}
            {onReply && !message.status && (
              <ActionButton title="回复" icon={ICON_PATHS.reply} onClick={() => onReply(message)} />
            )}
            {onOpenThread && (
              <ActionButton title="查看话题" icon={ICON_PATHS.thread} onClick={() => onOpenThread(message)} />
            )}
            {onCopy && <MessageCopyAction message={message} onCopy={onCopy} />}
          </div>
      </div>
    </div>
  );
}
