import type { DisplayMessage } from '@/hooks/use-matrix';
import { getReplyQuoteId } from '../room-replies';

/**
 * Group messages for display, determining continuation state.
 *
 * A continuation hides the sender avatar/name when the previous message was
 * sent by the same person within 5 minutes and on the same day.
 * Each assembled Agent turn starts its own group.
 */
export interface GroupedMessage {
  message: DisplayMessage;
  renderKey?: string;
  replyQuoteId?: string;
  showSender: boolean;
  isContinuation: boolean;
}

const CONTINUATION_MAX_INTERVAL_MS = 5 * 60 * 1000;

function isDifferentDay(ts1: number, ts2: number): boolean {
  const d1 = new Date(ts1);
  const d2 = new Date(ts2);
  return d1.toDateString() !== d2.toDateString();
}

export function buildGroupedMessages(messages: DisplayMessage[]): GroupedMessage[] {
  const result: GroupedMessage[] = [];
  const lanes = new Set<string>();

  messages.forEach((msg, i) => {
    const prev = i > 0 ? result[i - 1]?.message : null;

    let showSender = true;
    let isContinuation = false;

    if (prev) {
      const timeDiff = msg.timestamp - prev.timestamp;
      const sameSender = prev.sender === msg.sender;
      const withinInterval = timeDiff <= CONTINUATION_MAX_INTERVAL_MS;
      const sameDay = !isDifferentDay(prev.timestamp, msg.timestamp);
      const sameType = prev.type === msg.type;
      const sameTurn = prev.turnId === msg.turnId;

      if (sameSender && withinInterval && sameDay && sameType && sameTurn) {
        showSender = false;
        isContinuation = true;
      }
    }

    // Backfilling an earlier tool changes the canonical event of the turn.
    // Keep the first tile mounted, but never reuse its key for a supplement,
    // attachment or separate interactive segment of the same run.
    let renderKey: string | undefined;
    if (msg.runId && msg.turnId && !msg.isMe && !msg.detached && msg.type === 'm.text') {
      const lane = JSON.stringify([msg.sender, msg.threadId, msg.runId]);
      if (!lanes.has(lane)) renderKey = lane;
      lanes.add(lane);
    }
    result.push({ message: msg, renderKey, replyQuoteId: getReplyQuoteId(msg, prev), showSender, isContinuation });
  });

  return result;
}

export function getMessageDateKey(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

// A team assistant can deliver multiple reports without another user turn.
// Keep the newest answer open until a new prompt or completed reply arrives.
export function historicalMessages(messages: DisplayMessage[], groupChat: boolean) {
  const boundary = messages.findLastIndex(message => {
    if (message.status === 'error' || message.status === 'sending') return false;
    if (groupChat || message.isMe) return true;
    return message.type === 'm.text' && !!message.content.trim() && !message.isStreaming
      && (!message.turnState || message.turnState === 'finalized');
  });
  return new Set(messages.slice(0, Math.max(0, boundary)).map(message => message.id));
}
