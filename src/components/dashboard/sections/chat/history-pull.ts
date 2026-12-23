import type { DisplayMessage } from '@/hooks/use-matrix';
import { coalesceWorkerTurns } from './grouper/AgentTurnGrouper';

function readable(message: DisplayMessage) {
  if (message.mediaUrl || message.fileRefs?.length || message.rawContent?.['org.agentteams.approval']) return true;
  const blocks = message.precomputedBlocks ?? message.agentBlocks;
  if (blocks?.length) return blocks.some(block => {
    if (block.isIntermediate || block.activityOnly) return false;
    if (block.type === 'text') return Boolean(block.text?.trim());
    if (block.type === 'card' && (block.payload?.tool_name || block.payload?.type === 'tool_call')) return false;
    return ['attachment', 'file_refs', 'confirmation', 'review.report', 'card', 'workflow', 'a2ui'].includes(block.type);
  });
  return !message.rawContent?.['org.agentteams.progress_only'] && Boolean(message.content.trim());
}

// Keep the original boundary even when a tool event becomes a turn's new root.
export function historyPull(messages: DisplayMessage[]) {
  const known = new Set(messages.flatMap(m => [m.id, ...(m.sourceEventIds ?? [])]));
  const requested = new Set<string>();
  return (next: DisplayMessage[], cursor?: string) => {
    if (!cursor || requested.has(cursor)) return false;
    requested.add(cursor);
    let count = 0;
    for (const row of coalesceWorkerTurns(next)) {
      if (known.has(row.id) || row.sourceEventIds?.some(id => known.has(id))) break;
      if (readable(row) && ++count >= 5) return false;
    }
    return true;
  };
}
