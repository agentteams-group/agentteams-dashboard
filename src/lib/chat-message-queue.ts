'use client';

import { create } from 'zustand';
import { v4 as uuidv4 } from 'uuid';
import type { useMatrixSendMessage } from '@/hooks/use-matrix';
import type { DirectExecution } from './direct-execution';

export type QueuedMessageRequest = Parameters<ReturnType<typeof useMatrixSendMessage>['mutateAsync']>[0];
export interface ChatQueueScope {
  homeserver: string;
  userId: string;
  roomId: string;
  agentId: string;
}
export interface QueuedChatMessage {
  id: string;
  request: QueuedMessageRequest;
  attachments?: QueuedMessageRequest[];
  error?: string;
  manualOnly?: boolean;
}
export interface ChatMessageQueue extends ChatQueueScope {
  messages: QueuedChatMessage[];
  sendingId?: string;
  lastReleasedRunId?: string;
}

export function chatQueueKey(scope: Pick<ChatQueueScope, 'homeserver' | 'userId' | 'roomId'>): string {
  return JSON.stringify([scope.homeserver, scope.userId, scope.roomId]);
}

interface QueueStore {
  queues: Record<string, ChatMessageQueue>;
  enqueue: (_scope: ChatQueueScope, _request: QueuedMessageRequest, _attachments?: QueuedMessageRequest[]) => string;
  remove: (_key: string, _id: string) => void;
}

// Keep queues through room/section switches, scoped to this browser tab's
// account and homeserver. No credentials or unsent input is stored on disk.
export const useChatMessageQueue = create<QueueStore>((set) => ({
  queues: {},
  enqueue: (scope, request, attachments) => {
    const id = uuidv4();
    const key = chatQueueKey(scope);
    set(({ queues }) => ({ queues: { ...queues, [key]: {
      ...(queues[key] ?? { ...scope, messages: [] }),
      messages: [...(queues[key]?.messages ?? []), { id, request, ...(attachments?.length ? { attachments } : {}) }],
    } } }));
    return id;
  },
  remove: (key, id) => set(({ queues }) => {
    const queue = queues[key];
    if (!queue || queue.sendingId === id) return {};
    const messages = queue.messages.filter(message => message.id !== id);
    const next = { ...queues };
    if (messages.length) next[key] = { ...queue, messages };
    else delete next[key];
    return { queues: next };
  }),
}));

export async function sendQueuedMessage(
  key: string,
  id: string,
  execution: DirectExecution,
  send: (_request: QueuedMessageRequest) => Promise<{ event_id: string }>,
  automatic = false,
): Promise<boolean> {
  const queue = useChatMessageQueue.getState().queues[key];
  const message = queue?.messages.find(item => item.id === id);
  if (!queue || !message || queue.agentId !== execution.agentId) return false;
  // A later, unrelated completion must not release input left by an interrupted run.
  if (automatic && ['stopped', 'failed', 'unavailable'].includes(execution.status)) {
    if (queue.messages.some(item => !item.manualOnly)) {
      useChatMessageQueue.setState(({ queues }) => ({ queues: { ...queues, [key]: {
        ...queue, messages: queue.messages.map(item => ({ ...item, manualOnly: true })),
      } } }));
    }
    return false;
  }
  if (queue.sendingId) return false;
  if (automatic && (execution.status !== 'completed' || queue.lastReleasedRunId === execution.runId
    || queue.messages[0].id !== id || message.error || message.manualOnly)) return false;

  // Consume the completion before awaiting delivery. Its old receipt must not
  // release another entry while the next Agent run is still starting.
  useChatMessageQueue.setState(({ queues }) => ({ queues: { ...queues, [key]: {
    ...queue, sendingId: id,
    lastReleasedRunId: execution.status === 'completed' ? execution.runId : queue.lastReleasedRunId,
  } } }));
  try {
    const attachments = message.attachments?.slice() ?? [];
    while (attachments.length) {
      await send(attachments[0]);
      attachments.shift();
      useChatMessageQueue.setState(({ queues }) => {
        const current = queues[key];
        if (!current) return {};
        return { queues: { ...queues, [key]: { ...current, messages: current.messages.map(item =>
          item.id === id ? { ...item, attachments: attachments.slice() } : item) } } };
      });
    }
    await send(message.request);
    useChatMessageQueue.setState(({ queues }) => {
      const current = queues[key];
      if (!current) return {};
      const messages = current.messages.filter(item => item.id !== id);
      const next = { ...queues };
      if (messages.length) next[key] = { ...current, messages, sendingId: undefined };
      else delete next[key];
      return { queues: next };
    });
    return true;
  } catch (error) {
    useChatMessageQueue.setState(({ queues }) => ({ queues: { ...queues, [key]: {
      ...queues[key], sendingId: undefined,
      messages: queues[key].messages.map(item => item.id === id
        ? { ...item, error: error instanceof Error ? error.message : '发送失败，请重试' } : item),
    } } }));
    return false;
  }
}
