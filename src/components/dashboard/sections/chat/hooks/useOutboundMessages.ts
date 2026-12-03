'use client';

import { useCallback, useRef, useState } from 'react';
import {
  useMatrixSendMessage,
  type DisplayMessage,
} from '@/hooks/use-matrix';
import { MatrixRequestError, getRateLimitRetryDelay } from '@/lib/matrix-api';
import { FILE_REFS_CONTENT_KEY, type FileRef } from '@/lib/file-refs';
import { buildAnswerContent, type ConfirmationAnswerField } from '../confirmation-reply';
import { type LocalOutboundMessage, type ChatSystemNotice } from '../structures/MessageList';
import type { MentionEntry } from '../chat-composer';
import { CONTROL_KEY } from '@/lib/direct-execution';
import { GROUP_CONTROL_EVENT, type ChatExecutionControl } from '@/lib/group-execution';
import type { QueuedMessageRequest } from '@/lib/chat-message-queue';
import { escapeHtml } from '@/lib/utils';
import { getReplyRecipient } from '../room-replies';
import { $t } from '@/lib/i18n';

export interface OutboundMessageParams {
  control?: ChatExecutionControl;
  content: string;
  options?: { html?: boolean };
  mentions?: MentionEntry[];
  replyTo?: DisplayMessage | null;
  clientId?: string;
  msgtype?: string;
  fileRefs?: FileRef[];
  referenceEventId?: string;
  answer?: ConfirmationAnswerField;
}

interface UseOutboundMessagesParams {
  roomId: string;
  isLoggedIn: boolean;
  userId: string | null;
  sendMutation: ReturnType<typeof useMatrixSendMessage>;
  markAllRead: (_targetOverride?: string) => void;
}

export function useOutboundMessages({
  roomId,
  isLoggedIn,
  userId,
  sendMutation,
  markAllRead,
}: UseOutboundMessagesParams) {
  const [localMessages, setLocalMessages] = useState<LocalOutboundMessage[]>([]);
  const [systemNotices, setSystemNotices] = useState<ChatSystemNotice[]>([]);
  const noticeCounterRef = useRef(0);
  const localCounterRef = useRef(0);

  const removeLocal = useCallback((clientId: string) => {
    setLocalMessages(prev => prev.filter(m => m.clientId !== clientId));
  }, []);

  const pushLocal = useCallback((message: LocalOutboundMessage) => {
    setLocalMessages(prev => [...prev, message]);
  }, []);

  const patchLocal = useCallback((clientId: string, patch: Partial<LocalOutboundMessage>) => {
    setLocalMessages(prev => prev.map(m => m.clientId === clientId ? { ...m, ...patch } : m));
  }, []);

  const pushSystemNotice = useCallback((notice: ChatSystemNotice) => {
    setSystemNotices(prev => {
      // De-duplicate on identical messages: refresh the countdown instead of
      // stacking an endless pile of banners on repeated throttling.
      const existing = prev.find(n => n.kind === notice.kind && n.message === notice.message);
      if (existing) {
        return prev.map(n =>
          n.id === existing.id
            ? { ...n, createdAt: Date.now(), retryAfterMs: notice.retryAfterMs, autoRetry: notice.autoRetry }
            : n
        );
      }
      return [...prev, notice];
    });
  }, []);

  const sendOutbound = useCallback((params: OutboundMessageParams): Promise<boolean> => {
    // Return value = "did this message actually get into the room". The intervention card relies on it to decide whether to flip to answered,
    // so not logged in / no room must also be an explicit false, not undefined.
    if (!roomId || !isLoggedIn || !userId) return Promise.resolve(false);
    const {
      content, options, mentions, replyTo, clientId, fileRefs, referenceEventId, answer, control,
    } = params;

    const request = buildOutboundRequest(roomId, params);
    const formattedBody = request.formattedBody;
    const cid = clientId ?? `local-${Date.now()}-${++localCounterRef.current}`;

    // First attempt renders an optimistic "sending" bubble; a retry keeps the
    // existing entry and flips it back to sending.
    if (!clientId) {
      setLocalMessages(prev => [...prev, {
        clientId: cid,
        sender: userId,
        senderShort: userId.startsWith('@') ? userId.split(':')[0].slice(1) : userId,
        content,
        formattedContent: formattedBody ?? (options?.html ? content : undefined),
        mentions,
        replyTo,
        fileRefs,
        control,
        answer,
        referenceEventId,
        timestamp: Date.now(),
        status: 'sending' as const,
      }]);
    }

    return new Promise<boolean>((resolve) => {
    sendMutation.mutate(
      request,
      {
        onSuccess: (data) => {
          removeLocal(cid);
          // Sending a message advances the read position to the sent event.
          markAllRead(data?.event_id);
          resolve(true);
        },
        onError: (err) => {
          patchLocal(cid, { status: 'error', error: err.message });
          pushSystemNotice(buildSystemNoticeFromError(err, { content, mentions, replyTo, referenceEventId, answer, control }, ++noticeCounterRef.current));
          // Do not reject on failure: all callers are fire-and-forget and a rejection would become an unhandled
          // Promise rejection; false lets the intervention card show "not written to room" and allow retry.
          resolve(false);
        },
      }
    );
    });
  }, [roomId, isLoggedIn, userId, sendMutation, removeLocal, patchLocal, pushSystemNotice, markAllRead]);

  const removeSystemNotice = useCallback((notice: ChatSystemNotice) => {
    setSystemNotices(prev => prev.filter(n => n.id !== notice.id));
  }, []);

  const handleRetryNotice = useCallback((notice: ChatSystemNotice) => {
    const payload = notice.retryPayload;
    setSystemNotices(prev => prev.filter(n => n.id !== notice.id));
    if (payload && roomId && isLoggedIn && userId) {
      sendOutbound({ content: payload.content, mentions: payload.mentions, replyTo: payload.replyTo, referenceEventId: payload.referenceEventId, answer: payload.answer, control: payload.control });
    }
  }, [sendOutbound, roomId, isLoggedIn, userId]);

  return {
    localMessages,
    systemNotices,
    pushLocal,
    patchLocal,
    removeLocal,
    pushSystemNotice,
    removeSystemNotice,
    sendOutbound,
    handleRetryNotice,
    buildSystemNotice: buildSystemNoticeFromError,
  };
}

function mentionLink(userId: string, displayName: string) {
  return `<a href="https://matrix.to/#/${encodeURIComponent(userId)}">${escapeHtml(displayName)}</a>`;
}

/** Capture the same body, references and reply target for immediate and queued sends. */
export function buildOutboundRequest(roomId: string, params: OutboundMessageParams): QueuedMessageRequest {
  const { content, options, mentions, replyTo, msgtype, fileRefs, referenceEventId, answer, control } = params;
  const activeMentions = (mentions ?? []).filter(mention => content.includes(mention.placeholder));
  const userIds = new Set(activeMentions.map(mention => mention.userId));
  const recipient = getReplyRecipient(replyTo);
  let body = content;
  let formattedBody = options?.html ? content : undefined;
  if (activeMentions.length) {
    formattedBody ??= content;
    for (const mention of activeMentions) {
      formattedBody = formattedBody.replaceAll(mention.placeholder, () => mentionLink(mention.userId, mention.displayName));
    }
  }
  if (recipient && !userIds.has(recipient.userId)) {
    userIds.add(recipient.userId);
    body = `@${recipient.displayName} ${content}`;
    formattedBody = `${mentionLink(recipient.userId, recipient.displayName)} ${formattedBody ?? escapeHtml(content).replace(/\n/g, '<br />')}`;
  }
  return {
    roomId, body, formattedBody,
    extra: {
      ...(userIds.size ? { 'm.mentions': { user_ids: [...userIds] } } : {}),
      ...(msgtype ? { msgtype } : {}),
      ...(fileRefs?.length ? { [FILE_REFS_CONTENT_KEY]: { refs: fileRefs } } : {}),
      ...buildAnswerContent(answer),
      ...(control ? ('targets' in control ? { [GROUP_CONTROL_EVENT]: control } : { [CONTROL_KEY]: control }) : {}),
    },
    relatesTo: replyTo ? { 'm.in_reply_to': { event_id: replyTo.eventId || replyTo.id } }
      : referenceEventId ? { rel_type: 'm.reference', event_id: referenceEventId } : undefined,
  };
}

function buildSystemNoticeFromError(
  err: unknown,
  payload: { content: string; mentions?: MentionEntry[]; replyTo?: DisplayMessage | null; referenceEventId?: string; answer?: ConfirmationAnswerField; control?: ChatExecutionControl },
  id: number
): ChatSystemNotice {
  const retryAfterMs = getRateLimitRetryDelay(err);
  const isRateLimited = err instanceof MatrixRequestError && err.isRateLimited;
  if (isRateLimited) {
    return {
      id,
      kind: 'rate-limited',
      message: $t('components.dashboard.sections.chat.hooks.useOutboundMessages.buildSystemNoticeFromError.1', Math.ceil(retryAfterMs / 1000)),
      createdAt: Date.now(),
      retryAfterMs,
      autoRetry: true,
      retryPayload: payload,
    };
  }
  return {
    id,
    kind: 'error',
    message: $t('components.dashboard.sections.chat.hooks.useOutboundMessages.buildSystemNoticeFromError.3', err instanceof Error ? err.message : $t('components.dashboard.sections.chat.hooks.useOutboundMessages.buildSystemNoticeFromError.2')),
    createdAt: Date.now(),
    autoRetry: false,
    retryPayload: payload,
  };
}
