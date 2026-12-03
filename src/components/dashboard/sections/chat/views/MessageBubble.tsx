'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useImeGuard } from '../use-ime-guard';
import { AccountAvatar } from '@/components/dashboard/account-avatar';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { Button } from '@/components/ui/button';
import type { DisplayMessage } from '@/hooks/use-matrix';
import { isMessageReadByOthers, type ReadReceiptEntry } from '@/hooks/use-matrix';
import { MarkdownMessage } from '../markdown-message';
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
import { A2uiMessage } from '../a2ui-message';
import { RunEndingNote, type RunEndingPayload } from '../run-ending-note';
import { WorkflowCard } from './workflow-card';
import { ToolCallView, type ToolCallPayload } from './toolcalls';
import { RunProcessDisclosure, isProcessBlock } from './run-process-disclosure';
import { normalizeToBlocks } from '@/lib/a2ui/normalize';
import {
  heuristicToInterventionPayload,
  parseInterventionHeuristic,
} from '@/lib/a2ui/intervention-heuristic';
import type { ParsedA2uiBlock, AttachmentPayload } from '@/lib/a2ui/parser';
import { AttachmentCard } from '../attachment-card';
import { FileRefChips } from './file-ref-chips';
import { recordToolCalls } from '@/lib/tool-call-counter';
import { Check, CircleSlash, Copy, Link2, Loader2, PauseCircle, PlayCircle, ListChecks, Paperclip, AlertTriangle, CircleStop } from 'lucide-react';
import type { WorkerSessionState } from '@/lib/worker-session-state';
import type { AnswerSendResult, ConfirmationAnswerField } from '../confirmation-reply';
import { MessageReadStatus } from '../message-read-status';
import { READ_AUDIENCE_KEY } from '@/lib/message-read-status';
import { interactionActivity } from '../confirmation-reply';
import { WorkerSessionCornerDot } from '@/components/worker-session-dot';
import { AgentPresenceCard } from '../agent-presence-card';
import { parseWorkflowNotice, type WorkflowNotice } from '@/lib/chat-workflow-notice';
import { formatMessageTime } from '../format';
import { TaskAssignmentCard } from '../task-assignment-card';
import { useHumanNames, useRuntimeMap } from '../runtime-map-context';
import { $t } from '@/lib/i18n';

interface MessageBubbleProps {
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
  onOpenWorkerChats?: (_workerName: string) => void;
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
        {$t('components.dashboard.sections.chat.views.MessageBubble.TurnStateNote.1')}
      </p>
    );
  }
  if (state === 'detached') {
    return (
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground/70" data-turn-state="detached">
        <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
        {$t('components.dashboard.sections.chat.views.MessageBubble.TurnStateNote.2')}
      </p>
    );
  }
  if (state === 'interrupted') {
    return (
      <p className="flex items-center gap-1.5 text-xs text-status-waiting" data-turn-state="interrupted">
        <CircleSlash className="h-3 w-3 shrink-0" aria-hidden="true" />
        {$t('components.dashboard.sections.chat.views.MessageBubble.TurnStateNote.3')}
      </p>
    );
  }
  if (state === 'pending' && !hasBlocks) {
    return (
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground" data-turn-state="pending">
        <Loader2 className="h-3 w-3 shrink-0 animate-spin" aria-hidden="true" />
        {$t('components.dashboard.sections.chat.views.MessageBubble.TurnStateNote.4')}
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
            <summary className="w-fit cursor-pointer text-xs text-muted-foreground/70 hover:text-foreground">{$t('components.dashboard.sections.chat.views.MessageBubble.WorkflowNoticeRow.1')}</summary>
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
      ? $t('components.dashboard.sections.chat.views.MessageBubble.LifecycleNoticeRow.1')
      : $t('components.dashboard.sections.chat.views.MessageBubble.LifecycleNoticeRow.2');
  return (
    <div className="flex justify-center py-1" data-lifecycle-notice={notice.kind}>
      <div
        role="status"
        title={notice.body}
        className="flex max-w-[92%] items-start gap-1.5 rounded-md border border-border/40 bg-muted/30 px-2.5 py-1 text-xs leading-relaxed text-muted-foreground"
      >
        <Icon className="mt-[1px] h-3 w-3 shrink-0" aria-hidden="true" />
        <span className="min-w-0 break-words">
          <span className="font-medium text-foreground/80">{$t('components.dashboard.sections.chat.views.MessageBubble.LifecycleNoticeRow.3')} {notice.worker}</span>{' '}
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

function ActionIcon({ path, size = 12, label }: { path: string; size?: number; label: string }) {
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
  /** Color classes appended to the button (red when copy fails); omitted = default muted. */
  tone?: string;
  onClick: (_e: React.MouseEvent) => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`group/action relative p-1 text-muted-foreground hover:text-foreground transition-colors ${tone ?? ''}`}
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
 * Copy button on the message action row (proposal v3 B-4).
 *
 * Copying is an action that "should give a receipt on click": previously onCopy was just called without telling the user whether it worked,
 * and on intranet http deployments navigator.clipboard simply does not exist, so a click did not actually copy.
 * Here we await the call result: on success the icon becomes a check mark for 1.6 seconds; on failure say so plainly (the write has already gone through
 * the execCommand fallback of `@/lib/use-copy-to-clipboard`, and failure is reported only when both paths fail)
 * so the user can select and copy manually instead.
 *
 * Not called CopyButton because `@/components/dashboard/copy-button.tsx` already has a generic
 * copy button: that one is a Button shell that only writes a piece of text; the message action row must match the neighboring
 * ActionButton small-icon style and be able to report failure, so only the underlying write path is shared.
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
    state === 'copied' ? $t('components.dashboard.sections.chat.views.MessageBubble.MessageCopyAction.1') : state === 'failed' ? $t('components.dashboard.sections.chat.views.MessageBubble.MessageCopyAction.2') : $t('components.dashboard.sections.chat.views.MessageBubble.MessageCopyAction.3');

  return (
    <ActionButton
      title={label}
      tone={state === 'failed' ? 'text-status-failed' : undefined}
      iconNode={
        state === 'copied' ? (
          <Check className="w-3 h-3 text-status-done" aria-hidden="true" />
        ) : (
          <Copy className="w-3 h-3" aria-hidden="true" />
        )
      }
      onClick={() => {
        void (async () => {
          const result = await onCopy(message);
          // When the caller returns no value (old void call sites), do not guess failure; treat as copied.
          setState(result === false ? 'failed' : 'copied');
          if (timerRef.current) clearTimeout(timerRef.current);
          timerRef.current = setTimeout(() => setState('idle'), 1600);
        })();
      }}
    />
  );
}

export function MessageBubble({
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
  onOpenWorkerChats,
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

  const showAvatar = !isContinuation && showSender;

  // Sender identity, resolved with priority: owning worker name → room member
  // display name → MXID localpart. In team rooms several workers talk in the
  // same conversation, so surfacing the worker identity (name + runtime badge
  // + stable color) is what makes messages distinguishable.
  const senderLabel = message.workerName
    || memberMap?.[message.sender]
    || senderShort
    || message.senderShort;
  const senderColor = senderPalette(message.sender).name;
  const senderOwner = useRuntimeMap()[message.sender];
  const humanName = useHumanNames()[message.sender];
  const ownAccount = useAgentTeamsStore(state => message.isMe ? state.sessionUser : null);
  const avatarWorker = message.workerName ?? senderOwner?.workerName;
  const isAgentMessage = !message.isMe && Boolean(senderOwner || message.workerName || message.runtime || message.agentStatus || message.isStreaming);
  const workflowNotice = !message.isMe && !message.isStreaming && !message.mediaUrl
    && (message.workerName || message.runtime || isManagerSender(message.sender, senderLabel))
    ? parseWorkflowNotice(message.content, message.runtime) : null;

  // The manager bot's container lifecycle lines are rendered as a status
  // notice rather than a conversation bubble.
  const lifecycleNotice = useMemo(() => {
    if (message.isMe || message.isStreaming) return null;
    const label = message.workerName || memberMap?.[message.sender] || senderLabel;
    return isManagerSender(message.sender, label)
      ? parseWorkerLifecycleNotice(message.content)
      : null;
  }, [message.isMe, message.isStreaming, message.workerName, message.sender, message.content, memberMap, senderLabel]);

  const parsedBlocks = useMemo<ParsedA2uiBlock[]>(() => {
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
  }, [message.precomputedBlocks, message.content, message.formattedContent, message.rawContent, message.fileRefs, message.isStreaming, message.isMe, message.runtime]);
  const firstTextIndex = parsedBlocks.findIndex(block => block.type === 'text' && block.text && !isProcessBlock(block));
  const mentionedUserIds = (message.rawContent?.['m.mentions'] as { user_ids?: string[] } | undefined)?.user_ids;

  // Keep one process disclosure per turn, including steps separated by file cards.
  // Business conclusions and attachments remain visible outside the disclosure.
  const processSegments = useMemo(() => {
    const runs = new Map<number, ParsedA2uiBlock[]>();
    const folded = new Set<number>();
    if (message.isMe) return { runs, folded };
    const process: ParsedA2uiBlock[] = [];
    parsedBlocks.forEach((block, index) => {
      if (isProcessBlock(block)) {
        folded.add(index);
        process.push(block);
      }
    });
    const first = folded.values().next().value;
    if (first !== undefined) runs.set(first, process);
    return { runs, folded };
  }, [parsedBlocks, message.isMe]);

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

  // Intervention card reply: additionally pass the structured write-back fields (confirmation_id / answer / actor),
  // and return "whether it actually got into the room" to the card (proposal v3 C-3).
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
      setEditError(err instanceof Error ? err.message : $t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.1'));
    }
  }, [editValue, message, onEdit]);

  // Text keeps a content-fitting reading width, with no background, border or shadow.
  const isTextBubble = message.type === 'm.text' && !message.mediaUrl;
  const bubbleClasses = [
    'break-words text-sm leading-relaxed text-foreground',
    isTextBubble ? 'w-fit max-w-full' : 'w-full',
    message.status === 'sending' ? 'opacity-70' : '',
  ].join(' ');

  if (lifecycleNotice) {
    return <LifecycleNoticeRow notice={lifecycleNotice} timestamp={message.timestamp} />;
  }
  if (workflowNotice && parsedBlocks.every(block => block.type === 'text')) {
    if (workflowNotice.kind === 'assigned') return <TaskAssignmentCard notice={workflowNotice} sender={senderLabel} timestamp={message.timestamp} onOpenFiles={onOpenRoomFiles} />;
    return <WorkflowNoticeRow notice={workflowNotice} sender={senderLabel} timestamp={message.timestamp} />;
  }

  const activity = interactionActivity(message.content, message.rawContent, message.isMe);
  if (activity) {
    return <div role="status" className="flex items-center gap-2 py-2 pl-11 text-xs text-muted-foreground"><Check className="size-3.5 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{message.isMe ? $t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.2') : senderLabel} · {activity}</span><MessageTime timestamp={message.timestamp} />{message.status === 'sending' && <span>{$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.3')}</span>}{message.status === 'error' && <Button size="sm" variant="ghost" className="h-6 text-xs text-destructive" onClick={() => onResend?.(message)}>{$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.4')}</Button>}</div>;
  }

  return (
    <div
      data-chat-message={message.isMe ? 'user' : 'agent'}
      className={`group/message relative flex gap-3 py-0.5 ${!isContinuation ? 'mt-3' : ''} ${message.isMe ? 'flex-row-reverse' : ''}`}
      onClick={() => {
        // Mobile: tap the message to toggle the action bar (desktop uses hover).
        if (window.matchMedia?.('(hover: none)').matches) setShowActions(v => !v);
      }}
    >
      {/* Avatar column: mirrors the bubble side (own messages on the right).
          C (#1295): worker senders' avatars are clickable → read-only
          QwenPaw sessions of that worker ("补头" = filling in the head: the headless worker's
          sessions, viewable from the room).
          C-5: AgentPresenceCard wraps a hover/focus card only here. It wraps the
          outside of the button (rather than acting as the button's trigger), so the "clickable" and disabled
          rules above are unchanged; human senders without workerName get children passed through by the card itself. */}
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
              disabled={!message.workerName || !onOpenWorkerChats}
              onClick={(e) => {
                e.stopPropagation();
                if (message.workerName && onOpenWorkerChats) onOpenWorkerChats(message.workerName);
              }}
              title={message.workerName && onOpenWorkerChats ? $t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.5', senderLabel) : undefined}
              aria-label={message.workerName && onOpenWorkerChats ? $t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.6', senderLabel) : undefined}
              className={
                message.workerName && onOpenWorkerChats
                  ? 'relative h-[30px] w-[30px] cursor-pointer rounded-[9px] transition-opacity hover:opacity-80 focus:outline-none focus:ring-2 focus:ring-primary/50'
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

      <div className={`flex min-w-0 flex-1 flex-col ${message.isMe ? 'items-end' : 'items-start'}`} onMouseLeave={() => setIsHovered(false)}>
        {showAvatar && (
          <div data-chat-message-meta className={`mb-1 flex w-full min-w-0 items-baseline gap-2 ${message.isMe ? 'justify-end' : ''}`}>
            <span className={`min-w-0 truncate text-sm font-semibold ${message.isMe ? 'text-primary' : senderColor}`} title={senderLabel}>
              {senderLabel}
            </span>
            {message.isEdited && !isAgentMessage && (
              <span
                className="shrink-0 text-xs text-muted-foreground italic"
                title={
                  message.revisionCount
                    ? $t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.7', message.revisionCount)
                    : $t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.8')
                }
              >
                {$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.9')}
              </span>
            )}
            {message.status === 'sending' && (
              <span className="shrink-0 text-xs text-muted-foreground italic">{$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.10')}</span>
            )}
            {message.status === 'error' && (
              <span className="shrink-0 text-xs text-status-failed italic">{$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.11')}</span>
            )}
            {/* Keep the timestamp and receipt next to the sender on either side. */}
            <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap">
              <MessageTime timestamp={message.timestamp} />
              {message.isMe && message.status === 'sending' && (
                <Loader2 className="w-3 h-3 animate-spin text-muted-foreground" aria-label={$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.12')} />
              )}
              {message.isMe && message.status === 'error' && (
                <span className="text-red-500 font-medium" title={$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.13')}>!</span>
              )}
              {message.isMe && !message.status && (
                isReadByOthers ? (
                  <Check className="w-3.5 h-3.5 text-emerald-500" aria-label={$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.14')} />
                ) : (
                  <Check className="w-3.5 h-3.5 text-muted-foreground" aria-label={$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.15')} />
                )
              )}
            </span>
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
                className="w-full min-w-[280px] resize-none rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
              />
              {editError && (
                <span className="text-xs text-red-500">{editError}</span>
              )}
              <div className="flex items-center gap-1.5">
                <Button size="sm" className="h-6 px-2 text-xs" onClick={submitEdit}>
                  {$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.16')}
                </Button>
                <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={cancelEdit}>
                  {$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.17')}
                </Button>
              </div>
            </div>
          ) : (
            <div className={`flex w-full min-w-0 flex-col gap-1.5 ${message.isMe ? 'items-end' : 'items-start'}`}>
              {replyQuote}
              {parsedBlocks.map((block, idx) => {
                const processRun = processSegments.runs.get(idx);
                if (processRun) {
                  return (
                    <div key={idx} className="w-full">
                      <RunProcessDisclosure
                        blocks={processRun}
                        isStreaming={!!message.isStreaming}
                        active={message.turnState ? message.turnState === 'pending' || message.turnState === 'running' : undefined}
                        runtime={message.runtime ?? null}
                        eventId={message.eventId}
                        revisionCount={message.revisionCount}
                      />
                    </div>
                  );
                }
                if (processSegments.folded.has(idx)) return null;
                if (block.type === 'confirmation' && onSendConfirmation) {
                  // F2.1 routing: v2 structured questions (question/options/questions) go to the
                  // option-style intervention card; v1 binary tool confirmation keeps the original card (backward compatible).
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
                  // F3.1 structured review report card; without structure this branch does not trigger,
                  // and the message renders as Markdown as usual (degradation loses no content).
                  return (
                    <div key={idx} className="w-full">
                      <ReviewReportCard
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
                if (block.type === 'error' && block.payload) {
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
                        <span>{$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.18')}</span>
                      </div>
                    </div>
                  );
                }
                if (block.type === 'a2ui' && block.messages) {
                  return <div key={idx} className="w-full rounded-xl border border-border/60 bg-card/70 px-3 py-1 shadow-sm"><A2uiMessage messages={block.messages} /></div>;
                }
                if (block.type === 'attachment' && block.payload) {
                  return (
                    <div key={idx} className="w-full">
                      <AttachmentCard payload={block.payload as unknown as AttachmentPayload} />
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
                  // Full degraded form of F2.1: when upstream sends no v2 block, a "question + numbered options" in the Agent's text
                  // reply is promoted to an option-style intervention card (submission becomes a natural-language
                  // message back to the room). The card capability lives on the Dashboard side, independent of upstream.
                  // Judged per text block: in multi-block messages each block renders separately, avoiding
                  // the same card appearing on several blocks after a whole-message judgement. block.text
                  // may be a formatted_body HTML fragment; the parser strips tags first internally.
                  const heuristic =
                    !message.isMe && !message.isStreaming
                      ? parseInterventionHeuristic(block.text)
                      : null;
                  if (heuristic && onSendConfirmation) {
                    return (
                      <div key={idx} className="w-full space-y-1.5">
                        {/* Lead-in (before the options block) kept as-is */}
                        {heuristic.before && (
                          <div data-chat-bubble className={bubbleClasses}>
                            <MarkdownMessage
                              content={heuristic.before}
                              msgType={message.type}
                              mediaUrl={message.mediaUrl}
                              mediaInfo={message.mediaInfo}
                              memberMap={memberMap}
                            />
                          </div>
                        )}
                        <InterventionCard
                          payload={heuristicToInterventionPayload(
                            heuristic,
                            `heuristic:${message.eventId ?? message.id}:${idx}`
                          )}
                          onAnswer={handleConfirmationApprove}
                        />
                        {/* Other questions in the same message (after the options block) kept as-is */}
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
                      </div>
                    );
                  }
                  return (
                    <div key={idx} data-chat-bubble className={bubbleClasses}>
                      <MarkdownMessage
                        content={block.text}
                        mentionedUserIds={idx === firstTextIndex ? mentionedUserIds : undefined}
                        formattedContent={message.formattedContent ? block.text : undefined}
                        msgType={message.type}
                        mediaUrl={message.mediaUrl}
                        mediaInfo={message.mediaInfo}
                        memberMap={memberMap}
                        isStreaming={message.isStreaming}
                      />
                    </div>
                  );
                }
                return null;
              })}
              {message.turnState === 'stopped' && <TurnStateNote state="stopped" hasBlocks={parsedBlocks.length > 0} />}
            </div>
          )}

          {message.turnState !== 'stopped' && <TurnStateNote state={message.turnState} hasBlocks={parsedBlocks.length > 0} />}
        </div>

        {/* Continuations keep metadata below the content, including on touch screens. */}
        {!showAvatar && (
          <div data-chat-message-footer className="mt-1 flex items-center gap-1 text-xs">
            <MessageTime timestamp={message.timestamp} />
            {/* element-web style delivery ticks for my own messages */}
            {message.isMe && message.status === 'sending' && (
              <Loader2 className="w-3 h-3 animate-spin text-muted-foreground" aria-label={$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.19')} />
            )}
            {message.isMe && message.status === 'error' && (
              <span className="text-red-500 font-medium" title={$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.20')}>!</span>
            )}
            {message.isMe && !message.status && (
              isReadByOthers ? (
                <Check className="w-3.5 h-3.5 text-emerald-500" aria-label={$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.21')} />
              ) : (
                <Check className="w-3.5 h-3.5 text-muted-foreground" aria-label={$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.22')} />
              )
            )}
          </div>
        )}

        {message.isMe && !!message.rawContent?.[READ_AUDIENCE_KEY] && !message.status && <MessageReadStatus message={message} />}

        {message.replyCount && message.replyCount > 0 && onOpenThread && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onOpenThread(message);
            }}
            className="mt-1 inline-flex items-center gap-1 rounded-full border border-border/60 bg-card px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:text-primary"
            title={$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.23')}
          >
            <span>↩</span>
            {$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.24', message.replyCount)}
          </button>
        )}

          <div
            role="group"
            aria-label={$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.25')}
            className={`mt-1 flex min-h-7 items-center gap-1 text-muted-foreground ${actionsVisible ? '' : 'pointer-events-none opacity-0 focus-within:pointer-events-auto focus-within:opacity-100'} ${message.isMe ? 'self-end' : 'self-start'}`}
            onMouseEnter={() => setIsHovered(true)}
            onClick={(e) => e.stopPropagation()}
          >
            {onStopExecution && (
              <button type="button" aria-label={$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.26')} onClick={onStopExecution}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-accent hover:text-foreground">
                <CircleStop className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            {message.status === 'sending' && onCancel && (
              <ActionButton title={$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.27')} icon={ICON_PATHS.cancel} onClick={() => onCancel(message)} />
            )}
            {message.status === 'error' && onResend && (
              <ActionButton title={$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.28')} icon={ICON_PATHS.resend} onClick={() => onResend(message)} />
            )}
            {message.status === 'error' && onDelete && (
              <ActionButton title={$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.29')} icon={ICON_PATHS.trash} onClick={() => onDelete(message)} />
            )}
            {message.isMe && !message.status && onEdit && (
              <ActionButton title={$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.30')} icon={ICON_PATHS.edit} onClick={startEdit} />
            )}
            {message.isMe && !message.status && onDelete && (
              <ActionButton title={$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.31')} icon={ICON_PATHS.trash} onClick={() => onDelete(message)} />
            )}
            {onReply && !message.status && (
              <ActionButton title={$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.32')} icon={ICON_PATHS.reply} onClick={() => onReply(message)} />
            )}
            {onOpenThread && (
              <ActionButton title={$t('components.dashboard.sections.chat.views.MessageBubble.MessageBubble.33')} icon={ICON_PATHS.thread} onClick={() => onOpenThread(message)} />
            )}
            {onCopy && <MessageCopyAction message={message} onCopy={onCopy} />}
          </div>
      </div>
    </div>
  );
}
