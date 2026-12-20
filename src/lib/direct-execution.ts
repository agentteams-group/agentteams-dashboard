import { isAssistantControlEvent } from './assistant-control';
import type { MatrixEvent } from './matrix-api';
import type { DisplayMessage } from '@/hooks/use-matrix';

export const EXECUTION_KEY = 'com.agentteams.execution';
export const CONTROL_KEY = 'com.agentteams.control';
export type ExecutionStatus = 'running' | 'stopping' | 'stopped' | 'completed' | 'failed' | 'unavailable';
export interface DirectExecution {
  runId: string;
  agentId: string;
  status: ExecutionStatus;
  steerMedia?: boolean;
}
export interface DirectControl {
  action: 'stop' | 'steer';
  run_id: string;
  agent_id: string;
}

const phases: Record<ExecutionStatus, number> = { running: 0, stopping: 1, stopped: 2, completed: 2, failed: 2, unavailable: 2 };

/** Only the known peer in a verified two-member room can advertise controls. */
export function getDirectExecution(
  events: MatrixEvent[], userId: string | null, memberIds: string[], agentIds: string[] = [],
): DirectExecution | null {
  const members = new Set(memberIds);
  if (!userId || members.size !== 2 || !members.has(userId)) return null;
  const agentId = agentIds.find(id => id !== userId && members.has(id));
  if (!agentId) return null;
  // Older Codex builds advertised background reminder IDs as steerable runs.
  const reminders = new Set(events.filter(event => event.sender === agentId && isAssistantControlEvent(event))
    .map(event => event.event_id));
  const updates = events.flatMap(event => {
    if (event.sender !== agentId || event.type !== 'm.room.message') return [];
    const value = event.content[EXECUTION_KEY];
    if (!value || typeof value !== 'object') return [];
    const data = value as Record<string, unknown>;
    if (typeof data.run_id !== 'string' || !data.run_id || reminders.has(data.run_id) || typeof data.status !== 'string'
      || !Object.hasOwn(phases, data.status) || !Array.isArray(data.capabilities)
      || !data.capabilities.includes('stop') || !data.capabilities.includes('steer')) return [];
    return [{ runId: data.run_id, status: data.status as ExecutionStatus, ts: event.origin_server_ts, steerMedia: data.capabilities.includes('steer_media') }];
  });
  // A late terminal event from an older run cannot replace the newer owner.
  const starts = updates.filter(update => update.status === 'running');
  const latest = (starts.length ? starts : updates).reduce<typeof updates[number] | null>(
    (current, update) => !current || update.ts > current.ts ? update : current, null,
  );
  if (!latest) return null;
  const state = updates.filter(update => update.runId === latest.runId).reduce(
    (current, update) => phases[update.status] > phases[current.status] ? update : current, latest,
  );
  return { runId: state.runId, status: state.status, agentId, ...(state.steerMedia && { steerMedia: true }) };
}

// History retains terminal executions for receipts and queue release. Voice
// commands can only target the current, controllable agent and run.
export function voiceExecutionKey(execution: DirectExecution | null): string | undefined {
  return execution?.status === 'running' ? JSON.stringify([execution.agentId, execution.runId]) : undefined;
}

export function executionControl(execution: DirectExecution, action: DirectControl['action']): DirectControl {
  return { action, run_id: execution.runId, agent_id: execution.agentId };
}

/** A Stop request is not an acknowledgement. Only the Agent's stopped event marks a message. */
export function markStoppedMessages(messages: DisplayMessage[], events: MatrixEvent[], agentIds: string[] = []): DisplayMessage[] {
  const result = [...messages];
  const acknowledged = new Map<string, number>();
  for (const event of events) {
    if (event.type !== 'm.room.message' || !agentIds.includes(event.sender)) continue;
    const data = event.content[EXECUTION_KEY] as Record<string, unknown> | undefined;
    if (!data || data.status !== 'stopped' || typeof data.run_id !== 'string') continue;
    const key = `${event.sender}:${data.run_id}`;
    if (acknowledged.has(key)) continue;
    const messageId = data.message_id ?? data.message_run_id;
    const index = typeof messageId === 'string' ? result.findIndex(message =>
      message.sender === event.sender && [message.id, message.eventId, message.turnId, message.runId,
        ...(message.sourceEventIds ?? [])].includes(messageId)) : -1;
    if (index >= 0) {
      result[index] = { ...result[index], turnState: 'stopped', isStreaming: false };
    } else {
      if (typeof data.message_run_id === 'string') continue;
      // Cancellation can precede the first response, or its root may be outside
      // the loaded page. Show an acknowledgement without marking another run.
      const acknowledgement: DisplayMessage = { id: event.event_id, eventId: event.event_id, sender: event.sender,
        senderShort: event.sender.split(':')[0].slice(1), content: '', type: 'm.text',
        timestamp: event.origin_server_ts, isMe: false, turnState: 'stopped',
        sourceEventIds: [event.event_id], runId: data.run_id };
      const next = result.findIndex(message => message.timestamp > event.origin_server_ts);
      result.splice(next < 0 ? result.length : next, 0, acknowledgement);
    }
    acknowledged.set(key, event.origin_server_ts);
  }
  // ChatIR already places each assembled turn at its original position.
  // Its final edit time must not move that process behind its own handoff.
  return result.filter(message => {
    const control = message.rawContent?.[CONTROL_KEY] as Partial<DirectControl> | undefined;
    if (control?.action !== 'stop') return true;
    const confirmedAt = acknowledged.get(`${control.agent_id}:${control.run_id}`);
    return confirmedAt === undefined || message.timestamp > confirmedAt;
  });
}
