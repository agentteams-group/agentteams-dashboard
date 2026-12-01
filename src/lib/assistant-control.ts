type AssistEvent = { type?: string; event_id?: string; room_id?: string; sender?: string; content?: Record<string, unknown> };

/** Background Teams wakeups are control traffic, not user-facing reminders. */
export function isAssistantControlEvent(event: AssistEvent): boolean {
  if (event.type !== 'm.room.message' || event.content?.msgtype !== 'm.notice') return false;
  const control = event.content['org.agentteams.coordination'] as {
    channel_meta?: { sender_id?: string; agent_matrix_user_id?: string;
      teamharness_coordination?: { kind?: string } };
  } | undefined;
  const meta = control?.channel_meta;
  return meta?.teamharness_coordination?.kind === 'assistant_digest'
    && typeof event.sender === 'string'
    && meta.sender_id === event.sender && meta.agent_matrix_user_id === event.sender;
}


// Previous Codex builds published a terminal progress notice using the
// originating Matrix event id. Match only when its authenticated wake is present.
export function assistantControlRunIds(events: AssistEvent[], roomId?: string): Map<string, string> {
  const runs = new Map<string, string>();
  for (const event of events) {
    if (!isAssistantControlEvent(event) || !event.event_id || !event.sender) continue;
    const control = event.content?.['org.agentteams.coordination'] as { channel_meta?: { room_id?: string } } | undefined;
    const room = event.room_id || roomId || control?.channel_meta?.room_id;
    if (room) runs.set(`codex:message:${room}:${event.event_id}`, event.sender);
  }
  return runs;
}

export function isAssistantProgressEvent(event: AssistEvent, runs: ReadonlyMap<string, string>): boolean {
  if (!event.sender || event.content?.['org.agentteams.progress_only'] !== true || event.content['org.agentteams.assistant_reminder']) return false;
  const run = event.content['org.agentteams.run'] as { run_id?: string } | undefined;
  return typeof run?.run_id === 'string' && runs.get(run.run_id) === event.sender;
}
