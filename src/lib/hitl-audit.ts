import { apiUrl } from '@/lib/api-base';
/**
 * HITL audit reporting (PRD F2.4): intervention lifecycle events (request/answer/expire)
 * written to server-side audit JSONL via the BFF. fire-and-forget: failures are silent (missing audit doesn't block
 * interaction; the server BFF attributes using the session identity).
 */

export interface HitlAuditInput {
  action: 'request' | 'answer' | 'expire';
  confirmationId: string;
  roomId?: string;
  toolName?: string;
  question?: string;
  /** Selected answer (hitl.answer). */
  answer?: string;
  /** Milliseconds elapsed from request to answer/timeout. */
  elapsedMs?: number;
  /** Fallback when session identity is unavailable (Matrix MXID). */
  actor?: string;
}

export function recordHitlAudit(input: HitlAuditInput): void {
  void fetch(apiUrl('/api/agentteams/hitl/audit'), {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: input.action,
      confirmation_id: input.confirmationId,
      ...(input.roomId ? { room_id: input.roomId } : {}),
      ...(input.toolName ? { tool_name: input.toolName } : {}),
      ...(input.question ? { question: input.question } : {}),
      ...(input.answer ? { answer: input.answer } : {}),
      ...(typeof input.elapsedMs === 'number' ? { elapsed_ms: input.elapsedMs } : {}),
      ...(input.actor ? { actor: input.actor } : {}),
    }),
  }).catch(() => undefined);
}
