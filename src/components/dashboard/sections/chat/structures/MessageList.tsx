'use client';

import { useCallback, useEffect, useMemo, useRef, useState, forwardRef, useImperativeHandle } from 'react';
import { TimelinePanel, buildTimelineItems } from './TimelinePanel';
import type { ScrollPanelHandle } from './ScrollPanel';
import { buildGroupedMessages, type GroupedMessage } from '../grouper/MainGrouper';
import { ReplyQuote } from '../views/ReplyQuote';
import { coalesceWorkerTurns } from '../grouper/AgentTurnGrouper';
import { EventTile } from '../views/EventTile';
import type { DisplayMessage } from '@/hooks/use-matrix';
import type { FileRef } from '@/lib/file-refs';
import { MessageSquare, AlertTriangle, RotateCcw, X } from 'lucide-react';
import type { MentionEntry } from '../chat-composer';
import type { AnswerSendResult, ConfirmationAnswerField } from '../confirmation-reply';
import type { ChatExecutionControl } from '@/lib/group-execution';
import { buildAnswerContent } from '../confirmation-reply';
import type { WorkerSessionState } from '@/lib/worker-session-state';
import { CHAT_COLUMN_CLASS } from '../layout';
import { $t } from '@/lib/i18n';

/**
 * System notice rendered inline in the message stream (rate-limit / send
 * failure). Carries an optional retry payload so the user can replay the
 * failed send, and an optional auto-retry countdown for rate limits.
 */
export interface ChatSystemNotice {
  id: number;
  kind: 'rate-limited' | 'error';
  message: string;
  createdAt: number;
  /** Rate limits: when an auto-retry is scheduled to fire. */
  retryAfterMs?: number;
  autoRetry: boolean;
  retryPayload?: { content: string; mentions?: MentionEntry[]; replyTo?: DisplayMessage | null; referenceEventId?: string; answer?: ConfirmationAnswerField; control?: ChatExecutionControl };
}

function SystemNoticeItem({
  notice,
  canRetry,
  onRetry,
  onDismiss,
}: {
  notice: ChatSystemNotice;
  canRetry: boolean;
  onRetry: (_notice: ChatSystemNotice) => void;
  onDismiss: (_notice: ChatSystemNotice) => void;
}) {
  const [leftMs, setLeftMs] = useState(() =>
    notice.autoRetry && notice.retryAfterMs ? notice.retryAfterMs : 0
  );

  // f4-2: the notice object comes from a useState array (useOutboundMessages) and has stable identity;
  // onRetry, however, gets a new reference through the useMutation object chain on every parent re-render. If the countdown effect
  // put onRetry in deps, start would be reset repeatedly in an active room (continuous re-renders from streaming output / typing)
  // and the countdown would never finish: pin the latest callback with a ref and narrow deps to [notice, canRetry].
  const onRetryRef = useRef(onRetry);
  useEffect(() => {
    onRetryRef.current = onRetry;
  });

  useEffect(() => {
    if (!canRetry || !notice.autoRetry || !notice.retryAfterMs) return;
    const start = Date.now();
    const timer = setInterval(() => {
      const remaining = notice.retryAfterMs! - (Date.now() - start);
      if (remaining <= 0) {
        clearInterval(timer);
        onRetryRef.current(notice);
        return;
      }
      setLeftMs(remaining);
    }, 250);
    return () => clearInterval(timer);
  }, [notice, canRetry]);

  const seconds = Math.max(1, Math.ceil(leftMs / 1000));

  return (
    <div className="flex items-center justify-center px-4 py-1.5">
      <div
        className={`flex items-center gap-2 max-w-[92%] rounded-lg border px-3 py-1.5 text-xs ${
          notice.kind === 'rate-limited'
            ? 'border-amber-500/40 bg-amber-500/10 text-amber-700'
            : 'border-red-500/40 bg-red-500/10 text-red-600'
        }`}
      >
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">{notice.message}</span>
        {canRetry && notice.kind === 'rate-limited' && notice.autoRetry && (
          <span className="shrink-0 font-mono opacity-80">{seconds}s</span>
        )}
        <button
          disabled={!canRetry}
          onClick={() => onRetry(notice)}
          className="shrink-0 inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-foreground/10 transition-colors"
          title={$t('components.dashboard.sections.chat.structures.MessageList.SystemNoticeItem.1')}
        >
          <RotateCcw className="w-3 h-3" />
          {$t('components.dashboard.sections.chat.structures.MessageList.SystemNoticeItem.2')}
        </button>
        <button
          onClick={() => onDismiss(notice)}
          className="shrink-0 rounded p-0.5 hover:bg-foreground/10 transition-colors"
          title={$t('components.dashboard.sections.chat.structures.MessageList.SystemNoticeItem.3')}
        >
          <X className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
}

/**
 * Locally tracked outbound message while it is still in flight or failed.
 * Rendered below the virtual timeline without disturbing read markers or
 * grouping of the server-backed messages.
 */
export interface LocalOutboundMessage {
  control?: ChatExecutionControl;
  answer?: ConfirmationAnswerField;
  referenceEventId?: string;
  clientId: string;
  sender: string;
  senderShort: string;
  content: string;
  formattedContent?: string;
  timestamp: number;
  status: 'sending' | 'error';
  error?: string;
  /** Retained so a failed send can be replayed with its original mentions. */
  mentions?: import('../chat-composer').MentionEntry[];
  /** Retained so a failed reply can be replayed with its m.in_reply_to target. */
  replyTo?: DisplayMessage | null;
  /** Workspace file references attached to this message (#87). */
  fileRefs?: FileRef[];
}

export function toLocalDisplayMessage(local: LocalOutboundMessage): DisplayMessage {
  return {
    id: local.clientId,
    sender: local.sender,
    senderShort: local.senderShort,
    content: local.content,
    formattedContent: local.formattedContent,
    timestamp: local.timestamp,
    type: 'm.text',
    isMe: true,
    status: local.status,
    fileRefs: local.fileRefs,
    rawContent: buildAnswerContent(local.answer),
  };
}

interface MessageListProps {
  roomId?: string;
  onRevealReply?: (_eventId: string) => boolean;
  focusedMentionId?: string | null;
  messages: DisplayMessage[];
  /** Locally tracked outbound messages (sending/failed) shown above the composer. */
  localMessages?: LocalOutboundMessage[];
  /** Id of the last read message; a read marker line is rendered after it. */
  readEventId?: string | null;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  onLoadMore: () => void;
  loading: boolean;
  className?: string;
  _canSend: boolean;
  _onSend: (_content: string, _options?: { html?: boolean }, _mentions?: import('../chat-composer').MentionEntry[]) => void;
  onReply?: (_message: DisplayMessage) => void;
  stopAction?: (_message: DisplayMessage) => (() => void) | undefined;
  onCopy?: (_message: DisplayMessage) => boolean | void | Promise<boolean | void>;
  onOpenThread?: (_message: DisplayMessage) => void;
  onEdit?: (_message: DisplayMessage, _newContent: string) => Promise<void> | void;
  onDelete?: (_message: DisplayMessage) => void;
  onResend?: (_message: DisplayMessage) => void;
  onCancel?: (_message: DisplayMessage) => void;
  onSendConfirmation?: (_content: string, _sender?: string, _eventId?: string, _answer?: ConfirmationAnswerField) => AnswerSendResult;
  /** Opens the worker files panel for the message's owning worker. */
  onOpenRoomFiles?: () => void;
  memberMap?: Record<string, string>;
  /** Called whenever the scroller enters or leaves the bottom position. */
  onAtBottomChange?: (_atBottom: boolean) => void;
  /** System notices (rate-limit / send failures) rendered in the stream. */
  notices?: ChatSystemNotice[];
  onRetryNotice?: (_notice: ChatSystemNotice) => void;
  onDismissNotice?: (_notice: ChatSystemNotice) => void;
  /** Latest m.read receipts of every user in the room (for ✓✓ read indicator). */
  readReceipts?: Record<string, import('@/hooks/use-matrix').ReadReceiptEntry>;
  currentUserId?: string | null;
  /**
   * matrixUserID → live worker session state (A17 avatar dot). Only workers
   * have entries; humans / unknown senders render no dot.
   */
  senderStatusMap?: Record<string, WorkerSessionState>;
  /** Opens a worker's read-only QwenPaw sessions (worker avatar click, C). */
  onOpenWorkerChats?: (_workerName: string) => void;
}

/**
 * Imperative handle exposed to ChatRoom. Everything from ScrollPanelHandle is
 * forwarded verbatim; scrollToEvent adds a jump in the TIMELINE index space
 * (the same items the panel renders, including the unread-divider splice), so
 * reply / search-locate land on the target message instead of one row off (f5-1).
 */
export interface MessageListHandle extends ScrollPanelHandle {
  /** Jump to the first timeline item matching id/eventId/sourceEventIds. Returns false when not found. */
  scrollToEvent: (_eventId: string, _options?: { smooth?: boolean }) => boolean;
}

export const MessageList = forwardRef<MessageListHandle, MessageListProps>(function MessageList(
  {
    messages,
    focusedMentionId,
    roomId,
    onRevealReply,
    localMessages = [],
    readEventId,
    hasNextPage,
    isFetchingNextPage,
    onLoadMore,
    loading,
    className,
    onReply,
    stopAction,
    onCopy,
    onOpenThread,
    onEdit,
    onDelete,
    onResend,
    onCancel,
    onSendConfirmation,
    onOpenRoomFiles,
    memberMap,
    onAtBottomChange,
    notices = [],
    _canSend,
    onRetryNotice,
    onDismissNotice,
    readReceipts,
    currentUserId,
    senderStatusMap,
    onOpenWorkerChats,
  },
  ref
) {
  // Workers stream one turn as many Matrix events (placeholder, per-step
  // notices, tool calls, final answer). Coalesce them first so the timeline
  // shows one avatar + one process disclosure per turn instead of a strip of
  // disconnected bubbles.
  const displayMessages = useMemo(() => coalesceWorkerTurns(messages), [messages]);
  const grouped = useMemo(() => buildGroupedMessages(displayMessages), [displayMessages]);
  const messagesByEventId = useMemo(() => {
    const index = new Map<string, DisplayMessage>();
    for (const message of displayMessages) {
      for (const id of [message.id, message.eventId, ...(message.sourceEventIds ?? [])]) {
        if (id) index.set(id, message);
      }
    }
    return index;
  }, [displayMessages]);

  // f5-1: timeline index space used by scrollToEvent. Same pure function and
  // same inputs as TimelinePanel's internal computation (fold on chatIr.messages
  // is identity; the read-marker splice is the only offset), so indexes here
  // match what the panel actually renders.
  const timelineItems = useMemo(() => buildTimelineItems(grouped, readEventId), [grouped, readEventId]);

  const itemContent = useCallback((_index: number, gm: GroupedMessage) => {
    if (!gm) return null;
    const replyToId = gm.message.replyToEventId;
    const replyTarget = replyToId ? messagesByEventId.get(replyToId) : undefined;
    const focused = Boolean(focusedMentionId && (gm.message.id === focusedMentionId || gm.message.eventId === focusedMentionId || gm.message.sourceEventIds?.includes(focusedMentionId)));
    return (
      <div key={gm.message.id} className={focused ? 'rounded-lg border border-blue-500/30 bg-blue-500/5 px-2' : undefined}>
        <EventTile
        _message={gm.message}
        showSender={gm.showSender}
        isContinuation={gm.isContinuation}
        replyQuote={replyToId && <ReplyQuote roomId={roomId} eventId={replyToId} target={replyTarget} memberMap={memberMap}
          onJump={replyTarget && onRevealReply ? () => onRevealReply(replyTarget.eventId || replyTarget.id) : undefined} />}
        onReply={onReply}
        onStopExecution={stopAction?.(gm.message)}
        onCopy={onCopy}
        onOpenThread={onOpenThread}
        onEdit={onEdit}
        onDelete={onDelete}
        onResend={onResend}
        onCancel={onCancel}
        onSendConfirmation={onSendConfirmation}
        onOpenRoomFiles={onOpenRoomFiles}
        memberMap={memberMap}
        readReceipts={readReceipts}
        currentUserId={currentUserId}
        senderStatus={senderStatusMap?.[gm.message.sender] ?? null}
        onOpenWorkerChats={onOpenWorkerChats}
        />
      </div>
    );
  }, [onReply, stopAction, onCopy, onOpenThread, onEdit, onDelete, onResend, onCancel, onSendConfirmation, onOpenRoomFiles, onOpenWorkerChats, memberMap, readReceipts, currentUserId, senderStatusMap, focusedMentionId, messagesByEventId, onRevealReply, roomId]);

  // Top-edge pagination status: older messages are prepended at the top, so
  // the spinner/button lives at the top instead of the footer (where it would
  // fight with the latest messages at the bottom).
  const header = useMemo(() => {
    if (isFetchingNextPage) {
      return (
        <div className={`mx-auto flex w-full ${CHAT_COLUMN_CLASS} justify-center px-4 py-2`}>
          <span className="text-xs text-muted-foreground animate-pulse">{$t('components.dashboard.sections.chat.structures.MessageList.MessageList.1')}</span>
        </div>
      );
    }
    if (hasNextPage) {
      return (
        <div className={`mx-auto flex w-full ${CHAT_COLUMN_CLASS} justify-center px-4 py-2`}>
          <button
            onClick={onLoadMore}
            className="text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            {$t('components.dashboard.sections.chat.structures.MessageList.MessageList.2')}
          </button>
        </div>
      );
    }
    if (grouped.length > 0) {
      return (
        <div className={`mx-auto flex w-full ${CHAT_COLUMN_CLASS} justify-center px-4 py-2`}>
          <span className="text-xs text-muted-foreground/60">{$t('components.dashboard.sections.chat.structures.MessageList.MessageList.3')}</span>
        </div>
      );
    }
    return <div />;
  }, [isFetchingNextPage, hasNextPage, grouped.length, onLoadMore]);

  // f5-1: self-held inner ref + useImperativeHandle — forwards every
  // ScrollPanelHandle method and adds scrollToEvent over the timeline items.
  const timelineRef = useRef<ScrollPanelHandle>(null);
  useImperativeHandle(
    ref,
    () => ({
      scrollToBottom: (options?: { smooth?: boolean }) => timelineRef.current?.scrollToBottom(options),
      scrollToIndex: (index: number, options?: { smooth?: boolean }) => timelineRef.current?.scrollToIndex(index, options),
      scrollToItem: (key: string) => timelineRef.current?.scrollToItem(key),
      scrollToEvent: (eventId: string, options?: { smooth?: boolean }): boolean => {
        const index = timelineItems.findIndex(
          (item) =>
            item.kind === 'message' &&
            (item.gm.message.id === eventId ||
              item.gm.message.eventId === eventId ||
              (item.gm.message.sourceEventIds?.includes(eventId) ?? false)),
        );
        if (index < 0) return false;
        timelineRef.current?.scrollToIndex(index, options);
        return true;
      },
    }),
    [timelineItems]
  );

  return (
    <div className={`flex flex-col h-full ${className}`}>
      {header}
      <TimelinePanel
        ref={timelineRef}
        items={grouped}
        readEventId={readEventId}
        itemContent={itemContent}
        hasNextPage={hasNextPage}
        isFetchingNextPage={isFetchingNextPage}
        onLoadMore={onLoadMore}
        loading={loading}
        onAtBottomChange={onAtBottomChange}
        emptyContent={
          <div className="flex flex-col items-center justify-center h-full gap-3 text-muted-foreground">
            <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center">
              <MessageSquare className="w-6 h-6 text-muted-foreground/60" />
            </div>
            <p className="text-sm">{$t('components.dashboard.sections.chat.structures.MessageList.MessageList.4')}</p>
            <p className="text-xs">{$t('components.dashboard.sections.chat.structures.MessageList.MessageList.5')}</p>
          </div>
        }
      />
      {/* System notices (rate-limit / send failures) sit at the end of the
          message stream, above the composer, so they read as conversation
          entries while keeping the virtual list untouched. */}
      {notices.length > 0 && (
        <div className="shrink-0">
          {notices.map((notice) => (
            <SystemNoticeItem
              key={notice.id}
              notice={notice}
              canRetry={_canSend}
              onRetry={onRetryNotice ?? (() => {})}
              onDismiss={onDismissNotice ?? (() => {})}
            />
          ))}
        </div>
      )}
      {/* Locally tracked outbound messages (sending / failed) sit above the
          composer, outside the virtual list so they never fight with read
          markers or pagination. */}
      {localMessages.length > 0 && (
        <div className="shrink-0 border-t border-border/40 bg-background/40">
          {localMessages.map((local) => (
            <div key={local.clientId} className={`mx-auto w-full ${CHAT_COLUMN_CLASS} px-4`}>
              <EventTile
                _message={toLocalDisplayMessage(local)}
                showSender
                isContinuation={false}
                replyQuote={local.replyTo && <ReplyQuote eventId={local.replyTo.eventId || local.replyTo.id} target={local.replyTo} memberMap={memberMap} />}
                onDelete={onDelete}
                onResend={onResend}
                onCancel={onCancel}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
});
