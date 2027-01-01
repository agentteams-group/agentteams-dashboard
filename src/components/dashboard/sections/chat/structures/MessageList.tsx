'use client';

import type { MatrixImage } from '@/lib/matrix-api';

import { useCallback, useEffect, useMemo, useRef, useState, forwardRef, useImperativeHandle, type ReactNode } from 'react';
import { TimelinePanel, buildTimelineItems } from './TimelinePanel';
import type { ScrollPanelHandle } from './ScrollPanel';
import { buildGroupedMessages, historicalMessages, type GroupedMessage } from '../grouper/MainGrouper';
import { LatestRevision } from '../collapsible-text';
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
  retryPayload?: { content: string; mentions?: MentionEntry[]; replyTo?: DisplayMessage | null; implicitRecipientId?: string; referenceEventId?: string; answer?: ConfirmationAnswerField; control?: ChatExecutionControl; image?: MatrixImage; fileRefs?: FileRef[] };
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

  // f4-2: notice 对象来自 useState 数组（useOutboundMessages），身份稳定；
  // onRetry 却随父级每次重渲染经 useMutation 对象链换新引用。倒计时 effect 若
  // 把 onRetry 放进 deps，活动房间（流式输出 / typing 持续重渲染）里 start 会
  // 被反复重置、倒计时永远走不完——用 ref 固定最新回调，deps 收敛到 [notice, canRetry]。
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
          title="重新发送"
        >
          <RotateCcw className="w-3 h-3" />
          重试
        </button>
        <button
          onClick={() => onDismiss(notice)}
          className="shrink-0 rounded p-0.5 hover:bg-foreground/10 transition-colors"
          title="关闭"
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
  image?: MatrixImage;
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
  implicitRecipientId?: string;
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
    type: local.image ? local.image.msgtype ?? 'm.image' : 'm.text',
    mediaUrl: local.image?.url,
    mediaInfo: local.image?.info,
    isMe: true,
    status: local.status,
    fileRefs: local.fileRefs,
    rawContent: { ...buildAnswerContent(local.answer), ...(local.image ? { filename: local.image.filename } : {}) },
  };
}

interface MessageListProps {
  roomId?: string;
  onRevealReply?: (_eventId: string) => boolean;
  focusedMentionId?: string | null;
  messages: DisplayMessage[];
  groupChat?: boolean;
  /** Locally tracked outbound messages (sending/failed) shown above the composer. */
  localMessages?: LocalOutboundMessage[];
  pendingReply?: ReactNode;
  /** Id of the last read message; a read marker line is rendered after it. */
  readEventId?: string | null;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError?: boolean;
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
  /** Opens the named Agent's basic information from its avatar. */
  onOpenAgentInfo?: (_workerName: string, _sender: string) => void;
}

/**
 * Imperative handle exposed to ChatRoom. Everything from ScrollPanelHandle is
 * forwarded verbatim; scrollToEvent adds a jump in the TIMELINE index space
 * (the same items the panel renders, including the unread-divider splice), so
 * reply / search定位 land on the target message instead of one row off (f5-1).
 */
export interface MessageListHandle extends ScrollPanelHandle {
  /** Jump to the first timeline item matching id/eventId/sourceEventIds. Returns false when not found. */
  scrollToEvent: (_eventId: string, _options?: { smooth?: boolean }) => boolean;
}

export const MessageList = forwardRef<MessageListHandle, MessageListProps>(function MessageList(
  {
    messages,
    groupChat = false,
    focusedMentionId,
    roomId,
    onRevealReply,
    localMessages = [],
    pendingReply,
    readEventId,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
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
    onOpenAgentInfo,
  },
  ref
) {
  // Workers stream one turn as many Matrix events (placeholder, per-step
  // notices, tool calls, final answer). Coalesce them first so the timeline
  // shows one avatar + one process disclosure per turn instead of a strip of
  // disconnected bubbles.
  const displayMessages = useMemo(() => coalesceWorkerTurns(messages), [messages]);
  const grouped = useMemo(() => buildGroupedMessages(displayMessages), [displayMessages]);
  const historical = useMemo(() => historicalMessages(displayMessages, groupChat), [displayMessages, groupChat]);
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

  // Keep the history boundary inside the first measured row so it scrolls away.
  const atHistoryStart = !hasNextPage && !isFetchingNextPage && !isFetchNextPageError;
  const itemContent = useCallback((index: number, gm: GroupedMessage) => {
    if (!gm) return null;
    const replyToId = gm.replyQuoteId;
    const replyTarget = replyToId ? messagesByEventId.get(replyToId) : undefined;
    const awaitingOutput = gm.message.id === gm.message.executionStartId;
    const focused = Boolean(focusedMentionId && (gm.message.id === focusedMentionId || gm.message.eventId === focusedMentionId || gm.message.sourceEventIds?.includes(focusedMentionId)));
    return (
      <div key={gm.renderKey ?? gm.message.executionStartId ?? gm.message.id} data-mention-target={focused ? focusedMentionId : undefined}>
        {index === 0 && atHistoryStart && (
          <div className="pb-2 text-center text-xs text-muted-foreground/60">已经到最早的消息了</div>
        )}
        <LatestRevision.Provider value={gm.message.id === displayMessages.at(-1)?.id ? gm.message.timestamp : null}>
        <EventTile
        _message={gm.message}
        groupChat={groupChat}
        historicalAnswer={historical.has(gm.message.id)}
        showSender={gm.showSender}
        isContinuation={gm.isContinuation}
        replyQuote={replyToId && <ReplyQuote roomId={roomId} eventId={replyToId} target={replyTarget} memberMap={memberMap} replyingUserId={gm.message.sender}
          onJump={replyTarget && onRevealReply ? () => onRevealReply(replyTarget.eventId || replyTarget.id) : undefined} />}
        onReply={awaitingOutput ? undefined : onReply}
        onStopExecution={stopAction?.(gm.message)}
        onCopy={awaitingOutput ? undefined : onCopy}
        onOpenThread={awaitingOutput ? undefined : onOpenThread}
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
        onOpenAgentInfo={onOpenAgentInfo}
        />
        </LatestRevision.Provider>
      </div>
    );
  }, [displayMessages, atHistoryStart, onReply, stopAction, onCopy, onOpenThread, onEdit, onDelete, onResend, onCancel, onSendConfirmation, onOpenRoomFiles, onOpenAgentInfo, memberMap, readReceipts, currentUserId, senderStatusMap, focusedMentionId, historical, groupChat, messagesByEventId, onRevealReply, roomId]);

  // Loading and retry hints sit above the timeline without moving its viewport.
  const header = useMemo(() => {
    if (isFetchingNextPage || isFetchNextPageError) {
      return (
        <div role="status" className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center py-2">
          <span className="rounded bg-background px-2 py-0.5 text-xs text-muted-foreground">
            {isFetchingNextPage ? '正在加载更早的消息…' : '历史消息加载失败，向上滚动重试'}
          </span>
        </div>
      );
    }
    return null;
  }, [isFetchingNextPage, isFetchNextPageError]);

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
    <div className={`relative flex flex-col h-full ${className}`}>
      {header}
      <TimelinePanel
        ref={timelineRef}
        items={grouped}
        readEventId={readEventId}
        pendingReply={pendingReply}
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
            <p className="text-sm">还没有消息</p>
            <p className="text-xs">发送第一条消息开始对话</p>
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
