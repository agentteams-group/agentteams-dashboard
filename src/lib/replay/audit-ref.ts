export interface ParsedAuditRef {
  roomId?: string;
  eventId?: string;
  confirmationId?: string;
  taskId?: string;
  replayId?: string;
}

/**
 * Extract location info related to Matrix sessions / replay from audit events (D-2).
 *
 * Audit logs come from two kinds of source:
 * 1. governance and HITL audits (hitl.request, hitl.answer, hitl.expire etc.):
 *    entity_name is usually the confirmationId; the details JSON contains room_id, confirmation_id.
 * 2. status release audits (release.*):
 *    entity_name is roomId or project_id; the details JSON contains task_id, eventType, stateKey etc.
 */
export function parseAuditRef(event: {
  entity_name?: string;
  details?: string;
}): ParsedAuditRef {
  let detailsObj: Record<string, unknown> = {};
  if (event.details) {
    try {
      detailsObj = JSON.parse(event.details) as Record<string, unknown>;
    } catch {
      // Tolerate non-JSON plain-text details
    }
  }

  const roomId =
    (typeof detailsObj.room_id === 'string' && detailsObj.room_id) ||
    (typeof detailsObj.roomId === 'string' && detailsObj.roomId) ||
    (event.entity_name?.startsWith('!') ? event.entity_name : undefined);

  const eventId =
    (typeof detailsObj.event_id === 'string' && detailsObj.event_id) ||
    (typeof detailsObj.eventId === 'string' && detailsObj.eventId) ||
    undefined;

  const confirmationId =
    (typeof detailsObj.confirmation_id === 'string' && detailsObj.confirmation_id) ||
    (event.entity_name?.startsWith('conf-') ? event.entity_name : undefined);

  const taskId =
    (typeof detailsObj.task_id === 'string' && detailsObj.task_id) ||
    (typeof detailsObj.taskId === 'string' && detailsObj.taskId) ||
    undefined;

  const replayId =
    (typeof detailsObj.replay_id === 'string' && detailsObj.replay_id) ||
    (typeof detailsObj.replayId === 'string' && detailsObj.replayId) ||
    undefined;

  return { roomId, eventId, confirmationId, taskId, replayId };
}
