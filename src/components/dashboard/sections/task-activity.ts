import type { MatrixEvent } from '@/lib/matrix-api';
import { normalizeToolCallPayload } from '@/lib/a2ui/protocol';
import { EXECUTION_KEY } from '@/lib/direct-execution';

export type TaskCall = {
  id: string;
  sender: string;
  run: string;
  tool: string;
  start: number;
  finish?: number;
  file?: { path: string; workspace?: string; branch?: string; base_branch?: string };
  submission?: { taskId: string; paths: string[] };
  additionalFiles?: NonNullable<TaskCall['file']>[];
  status: 'running' | 'succeeded' | 'failed';
};

function label(value: unknown) {
  return typeof value === 'string' && value.length <= 512 && value.trim() &&
    !/[\p{Cc}\p{Cf}]/u.test(value) ? value : undefined;
}

// Older adapters report native file tools without Git metadata. Never parse shell text.
function fileTarget(tool: string, args: Record<string, unknown>, info?: TaskCall['file']) {
  const native = /^(write_file|edit_file|file_write|write|edit|multiedit)$/i.test(tool);
  const raw = label(info?.path) ?? (native ? label(args.file_path ?? args.path ?? args.filePath) : undefined);
  if (!raw || raw.split(/[\\/]/).includes('..')) return;
  const path = /^(?:[a-z]:|[\\/~])/i.test(raw) ? raw.split(/[\\/]/).pop() : raw;
  if (path) return { path, workspace: label(info?.workspace), branch: label(info?.branch), base_branch: label(info?.base_branch) };
}

function runtimeContent(content: MatrixEvent['content']) {
  const relation = content['m.relates_to'] as { rel_type?: string } | undefined;
  const replacement = content['m.new_content'];
  if (relation?.rel_type === 'm.replace' && replacement && typeof replacement === 'object') {
    return { ...content, ...replacement };
  }
  return content;
}

// Keep optional write fragments separate from shared task activity and tool results.
export type WritePreview = { url?: string; text?: string; command?: boolean; widths?: number[]; count?: number };

export function taskCalls(events: MatrixEvent[], workers: string[], previews?: Map<string, WritePreview>) {
  const calls = new Map<string, TaskCall>();
  const checkouts = new Map<string, NonNullable<TaskCall['file']>>();
  const ended = new Set<string>();
  for (const event of events) {
    const { sender } = event;
    if (event.type !== 'm.room.message' || !workers.includes(sender)) continue;
    const content = runtimeContent(event.content);
    const execution = content[EXECUTION_KEY] as Record<string, unknown> | undefined;
    if (execution?.message_run_id && ['completed', 'failed', 'stopped', 'stopping', 'unavailable'].includes(String(execution.status))) {
      ended.add(JSON.stringify([sender, execution.message_run_id]));
    }
    const run = content['org.agentteams.run'] as Record<string, unknown> | undefined;
    if (run?.version !== '1' || typeof run.run_id !== 'string' || !run.run_id || !Array.isArray(run.blocks)) continue;
    const key = JSON.stringify([sender, run.run_id]);
    for (const block of run.blocks) {
      if (block?.type === 'end') ended.add(key);
      if (block?.type !== 'tool_call' || !['running', 'failed', 'succeeded'].includes(block.status)) continue;
      const call = normalizeToolCallPayload(block)?.payload;
      if (!call?.tool_call_id || call.timing_estimated || !call.started_at || !Number.isSafeInteger(call.started_at)) continue;
      const id = JSON.stringify([sender, run.run_id, call.tool_call_id]);
      if (call.status === 'pending') continue;
      // Pagination can deliver a terminal edit before its original checkout metadata.
      const checkout = call.file_activity && fileTarget(call.tool_name, {}, call.file_activity);
      const previous = calls.get(id);
      if (checkout && (call.status !== 'running' || !checkouts.has(id))) checkouts.set(id, checkout);
      const file = checkouts.get(id) ?? previous?.file ?? fileTarget(call.tool_name, call.arguments);
      const additionalFiles = call.additional_files?.flatMap(info => fileTarget(call.tool_name, {}, info) ?? [])
        ?? previous?.additionalFiles;
      // Only the open workspace requests a fragment already visible in the room.
      if (file && previews && !previews.has(id)) {
        const args = call.arguments;
        const patch = Array.isArray(args.changes) && args.changes.find(change =>
          typeof change?.path === 'string' && (change.path === file.path || change.path.endsWith('/' + file.path)));
        const text = args.content ?? args.new_text ?? args.new_string ?? args.new_str ?? args.newString ?? args.text ?? (patch && patch.kind?.type !== 'delete' ? patch.diff : undefined);
        if (typeof text === 'string' && text && !args.truncated && !text.includes('\0')) {
          previews.set(id, { text: text.length > 2400 ? text.slice(0, 2400) + '…' : text });
        } else if (call.file_activity?.line_widths) {
          previews.set(id, { widths: call.file_activity.line_widths, count: call.file_activity.line_count });
        } else if (call.file_activity && call.status === 'succeeded' && !args.truncated &&
          typeof args.command === 'string' && args.command && !args.command.includes('\0')) {
          // Show only an already public command, never stdout or a guessed file body.
          const preview = { command: true, text: args.command.slice(0, 4096) };
          previews.set(id, preview);
          additionalFiles?.forEach((_, i) => previews.set(id + '/' + i, preview));
        }
      }
      if (call.status === 'running' && previous) {
        previous.file = file;
        if (additionalFiles) previous.additionalFiles = additionalFiles;
        continue;
      }
      if (call.status !== 'running' && (!Number.isSafeInteger(call.finished_at) || call.finished_at! < call.started_at)) {
        ended.add(id);
        continue;
      }
      // A submit receipt identifies an output, never the time it was written.
      const args = call.arguments;
      const submission = call.status === 'succeeded' && args.action === 'submit' &&
        typeof args.taskId === 'string' && Array.isArray(args.files)
        ? { taskId: args.taskId, paths: args.files.filter((path): path is string => !!label(path)).slice(0, 32) }
        : undefined;
      calls.set(id, { id, sender, run: key, tool: call.tool_name, status: call.status,
        ...(submission && { submission }),
        file, ...(additionalFiles ? { additionalFiles } : {}),
        start: call.started_at, finish: call.finished_at });
    }
  }
  return [...calls.values()].filter(call => call.status !== 'running' ||
    (!call.finish && !ended.has(call.run) && !ended.has(call.id)))
    .sort((a, b) => (a.finish ?? a.start) - (b.finish ?? b.start));
}

// Viewing progress in a joined room is independent of permission to steer a run.
export function activeWorkers(events: MatrixEvent[], workers: string[], now: number) {
  const active = new Map<string, { agent_id: string; messageRunId: string; ts: number }>();
  const ended = new Set<string>();
  const updates = new Map<string, number>();
  for (const { sender, type, content: raw, origin_server_ts: ts } of events) {
    if (type !== 'm.room.message' || !workers.includes(sender)) continue;
    const content = runtimeContent(raw);
    const run = content['org.agentteams.run'] as Record<string, unknown> | undefined;
    if (typeof run?.run_id === 'string' && Array.isArray(run.blocks)) {
      const key = JSON.stringify([sender, run.run_id]);
      if (run.blocks.some(block => block?.type === 'end')) ended.add(key);
      updates.set(key, Math.max(updates.get(key) ?? 0, ts));
    }
    const execution = content[EXECUTION_KEY] as Record<string, unknown> | undefined;
    if (typeof execution?.message_run_id !== 'string' || !execution.message_run_id) continue;
    const messageRunId = execution.message_run_id;
    const key = JSON.stringify([sender, messageRunId]);
    if (execution.status !== 'running') ended.add(key);
    else if ((active.get(sender)?.ts ?? 0) < ts) active.set(sender, { agent_id: sender, messageRunId, ts });
  }
  return [...active.values()].filter(({ agent_id, messageRunId, ts }) => {
    const key = JSON.stringify([agent_id, messageRunId]);
    const age = now - Math.max(ts, updates.get(key) ?? 0);
    return !ended.has(key) && age >= -15000 && age <= 120000;
  });
}
