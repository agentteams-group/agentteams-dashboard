import { CONTROL_KEY, EXECUTION_KEY, type DirectControl } from './direct-execution';
import type { MatrixEvent } from './matrix-api';
import type { DisplayMessage } from '@/hooks/use-matrix';
import { GROUP_CONTROL_ACK } from './message-read-status';

export const GROUP_CONTROL_EVENT = 'com.agentteams.group_control';

export interface GroupTarget {
  agent_id: string;
  run_id: string;
}

export interface GroupControl {
  version: 1;
  action: 'steer' | 'stop';
  targets: GroupTarget[];
  transaction_id: string;
}

export type ChatExecutionControl = DirectControl | GroupControl;

interface GroupExecution extends GroupTarget {
  messageRunId: string;
  steer: boolean;
  stop: boolean;
  ts: number;
}

export function getGroupExecutions(events: MatrixEvent[], user: string, agents: string[]) {
  const active = new Map<string, GroupExecution>();
  const ended = new Map<string, Set<string>>();
  for (const event of events) {
    if (event.type !== 'm.room.message' || !agents.includes(event.sender)) continue;
    const raw = event.content[EXECUTION_KEY] as Record<string, unknown> | undefined;
    if (!raw || typeof raw.run_id !== 'string' || typeof raw.message_run_id !== 'string'
      || !Array.isArray(raw.capabilities) || !Array.isArray(raw.controllers) || !raw.controllers.includes(user)) continue;
    const steer = raw.capabilities.includes('group_steer'), stop = raw.capabilities.includes('group_stop');
    if (!steer && !stop) continue;
    if (['stopping', 'stopped', 'completed', 'failed', 'unavailable'].includes(String(raw.status))) {
      const runs = ended.get(event.sender) ?? new Set<string>();
      runs.add(raw.run_id);
      ended.set(event.sender, runs);
      continue;
    }
    if (raw.status === 'running' && (active.get(event.sender)?.ts ?? -1) <= event.origin_server_ts) {
      active.set(event.sender, { agent_id: event.sender, run_id: raw.run_id,
        messageRunId: raw.message_run_id, steer, stop, ts: event.origin_server_ts });
    }
  }
  for (const [agent, turn] of active) {
    if (ended.get(agent)?.has(turn.run_id)) active.delete(agent);
  }
  return active;
}

export function groupSteerTargets(active: Map<string, GroupExecution>, mentions: string[]): GroupTarget[] | undefined {
  const targets: GroupTarget[] = [];
  for (const agent of new Set(mentions)) {
    const run = active.get(agent);
    if (!run?.steer) return undefined;
    targets.push({ agent_id: agent, run_id: run.run_id });
  }
  return targets.length ? targets : undefined;
}

export function groupMessageTarget(active: Map<string, GroupExecution>, message: DisplayMessage, action: GroupControl['action']): GroupTarget | undefined {
  const run = active.get(message.sender);
  if (!run?.[action] || ![message.id, message.runId, message.eventId, message.turnId, ...(message.sourceEventIds ?? [])].includes(run.messageRunId)) {
    return undefined;
  }
  return { agent_id: run.agent_id, run_id: run.run_id };
}

export function groupControl(action: GroupControl['action'], targets: GroupTarget[]): GroupControl {
  const transaction_id = Array.from(crypto.getRandomValues(new Uint32Array(4)), part => part.toString(16).padStart(8, '0')).join('');
  return { version: 1, action, targets, transaction_id };
}

export function isGroupSteerEvent(event: MatrixEvent) {
  return event.type === GROUP_CONTROL_EVENT && event.content?.version === 1 && event.content?.action === 'steer';
}

export function endedGroupSupplements(events: MatrixEvent[]) {
  const requests = new Map<string, GroupTarget[]>();
  const rejected = new Map<string, Set<string>>();
  for (const event of events) {
    if (event.unsigned?.redacted_because) continue;
    const direct = event.content[CONTROL_KEY] as DirectControl | undefined;
    if (isGroupSteerEvent(event) && Array.isArray(event.content.targets)) {
      requests.set(event.event_id, event.content.targets as GroupTarget[]);
    } else if (event.type === 'm.room.message' && direct?.action === 'steer') {
      requests.set(event.event_id, [direct]);
    }
  }
  for (const event of events) {
    if (event.type !== GROUP_CONTROL_ACK || event.unsigned?.redacted_because) continue;
    const { version, status, reason, request_event_id: source, run_id: run } = event.content;
    if (version !== 1 || status !== 'rejected' || (reason !== 'run_ended' && reason !== 'run_ending')
      || typeof source !== 'string' || typeof run !== 'string') continue;
    if (!requests.get(source)?.some(target => target?.agent_id === event.sender && target?.run_id === run)) continue;
    const agents = rejected.get(source) ?? new Set<string>();
    agents.add(event.sender);
    rejected.set(source, agents);
  }
  return new Map(Array.from(rejected, ([source, agents]): [string, 'all' | 'some'] => [
    source, requests.get(source)!.every(target => agents.has(target?.agent_id)) ? 'all' : 'some',
  ]));
}

export function isGroupControl(value: unknown): value is GroupControl {
  if (typeof value !== 'object' || value === null) return false;
  const request = value as Partial<GroupControl>;
  if (request.version !== 1 || (request.action !== 'steer' && request.action !== 'stop')
    || typeof request.transaction_id !== 'string' || !/^[\da-f]{32}$/.test(request.transaction_id)
    || !Array.isArray(request.targets) || !request.targets.length
    || (request.action === 'stop' && request.targets.length !== 1)) return false;
  const ids = new Set<string>();
  for (const target of request.targets) {
    if (!target || typeof target.agent_id !== 'string' || !/^@[^:\s]+:\S+$/.test(target.agent_id)
      || typeof target.run_id !== 'string' || !target.run_id.trim() || ids.has(target.agent_id)) return false;
    ids.add(target.agent_id);
  }
  return true;
}
