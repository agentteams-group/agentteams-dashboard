import type { MatrixEvent } from '@/lib/matrix-api';
import { formatMatrixEvents, type DisplayMessage } from '@/hooks/use-matrix';
import { assembleChatTimeline } from '@/lib/chat-ir/assemble';
import {
  parseReplayJsonl,
  reconstructMatrixEvent,
  type ExportedJsonlRecord,
} from './parse-replay';

export { parseReplayJsonl, reconstructMatrixEvent, type ExportedJsonlRecord };

/**
 * Assemble the Replay timeline:
 * 1. call formatMatrixEvents for basic formatting and edit merging;
 * 2. call assembleChatTimeline to parse A2UI blocks, thinking/tool-call folding and relay cards;
 * 3. return DisplayMessage[] for read-only display.
 */
export function assembleReplayTimeline(events: MatrixEvent[]): DisplayMessage[] {
  if (events.length === 0) return [];

  // Sort by time ascending to guarantee correct assembly order
  const sorted = [...events].sort((a, b) => a.origin_server_ts - b.origin_server_ts);

  // Current user for the unified read-only replay perspective
  const currentUserId = '@replay-viewer:agentteams.local';

  // 1. Basic event conversion
  const rawMessages = formatMatrixEvents(sorted, currentUserId);

  // 2. Identify all worker senders and build runtimeMap so thinking/tool calls fold correctly
  //    (f3-4: consistent with online rendering: ChatSection.tsx builds the map for workers only; human
  //    senders are not in the map → stampOwners sets no workerName → turnBlocksOf's
  //    !message.workerName gate keeps them as separate bubbles, and chooseAnswer will not pick them
  //    as the turn answer).
  //    Limitation: the replay package has no worker registry, so only a substring heuristic is possible here (sender contains
  //    worker/agent/bot), which may misjudge (e.g. a person's name containing 'bot'); a root fix needs
  //    the worker list written into the replay package at export (a design change, not this round).
  const runtimeMap: Record<string, { runtime: string; workerName: string }> = {};
  for (const ev of sorted) {
    const isAgent =
      ev.sender.includes('worker') || ev.sender.includes('agent') || ev.sender.includes('bot');
    if (!isAgent) continue;
    if (!runtimeMap[ev.sender]) {
      runtimeMap[ev.sender] = {
        runtime: 'qwenpaw',
        workerName: ev.sender.split(':')[0]?.replace('@', '') ?? ev.sender,
      };
    }
  }

  // 3. Run ChatIR aggregation and folding assembly
  const { messages } = assembleChatTimeline(rawMessages, sorted, {
    currentUserId,
    runtimeMap,
    now: sorted[sorted.length - 1]?.origin_server_ts ?? Date.now(),
  });

  return messages;
}
