// POST /api/matrix/rooms/[roomId]/state-event - Write a namespaced room state event.
//
// Write channel for custom state events (PRD F3.3/F3.4 / §8.3 storage choice): collaboration assets such as release records
// (com.agentteams.release) and space config (com.agentteams.space)
// are carried as Matrix room state events — Stateless compatible (zero server-side storage domain).
// Only event types with the `com.agentteams.` prefix are allowed (prevents abuse and spoofing of core event types),
// and write actions are audited by event domain (release.* / space.* / loop.*).
import { NextRequest, NextResponse } from 'next/server';
import { HomeserverValidationError } from '@/lib/homeserver-allowlist';
import { appendAuditEvent } from '@/lib/audit-log';
import { getSessionFromRequest } from '@/lib/dashboard-session';
import {
  getMatrixHomeserver,
  getAccessToken,
  proxyToMatrix,
} from '../../../proxy-helper';
import { $t } from '@/lib/i18n';

const ALLOWED_EVENT_PREFIX = 'com.agentteams.';

function isRoomId(value: string): boolean {
  return (
    /^![A-Za-z0-9._=\/+-]+:[A-Za-z0-9.-]+(?::\d+)?$/.test(value) ||
    /^#[A-Za-z0-9._-]+:[A-Za-z0-9.-]+$/.test(value)
  );
}

/**
 * Audit action for a namespaced state write.
 *
 * Audit attribution must follow the event domain: a space-config or loop
 * publish is not a release action. Release records keep their `action`
 * (`release` / `revoke`).
 */
export function auditActionFor(
  eventType: string,
  content: Record<string, unknown>
): string {
  if (eventType === 'com.agentteams.release') {
    const action = typeof content.action === 'string' ? content.action : 'update';
    return `release.${action}`;
  }
  if (eventType === 'com.agentteams.space') return 'space.update';
  if (eventType === 'com.agentteams.loop.definition') return 'loop.update';
  return 'state.update';
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ roomId: string }> }
) {
  let homeserver: string;
  let accessToken: string;
  let roomId: string;
  try {
    roomId = (await params).roomId;
    if (!isRoomId(roomId)) {
      return NextResponse.json({ errcode: 'M_INVALID_ROOM_ID', error: $t('app.api.matrix.rooms.roomId.state-event.handlers.POST.1') }, { status: 400 });
    }
    homeserver = getMatrixHomeserver(request);
    accessToken = getAccessToken(request);
  } catch (err) {
    if (err instanceof HomeserverValidationError) {
      return NextResponse.json({ errcode: 'M_FORBIDDEN', error: err.reason }, { status: 403 });
    }
    const message = err instanceof Error ? err.message : $t('app.api.matrix.rooms.roomId.state-event.handlers.POST.2');
    return NextResponse.json({ error: message }, { status: 400 });
  }

  let eventType: string;
  let stateKey: string;
  let content: Record<string, unknown>;
  try {
    const body = await request.json();
    eventType = typeof body.eventType === 'string' ? body.eventType : '';
    stateKey = typeof body.stateKey === 'string' && body.stateKey.length > 0 ? body.stateKey : '';
    content = body.content && typeof body.content === 'object' && !Array.isArray(body.content)
      ? body.content
      : null!;
    if (!eventType || !content) {
      return NextResponse.json({ error: $t('app.api.matrix.rooms.roomId.state-event.handlers.POST.3') }, { status: 400 });
    }
    if (!eventType.startsWith(ALLOWED_EVENT_PREFIX)) {
      return NextResponse.json(
        { error: $t('app.api.matrix.rooms.roomId.state-event.handlers.POST.4', ALLOWED_EVENT_PREFIX) },
        { status: 400 },
      );
    }
  } catch {
    return NextResponse.json({ error: $t('app.api.matrix.rooms.roomId.state-event.handlers.POST.5') }, { status: 400 });
  }

  // Audit attribution (same pattern as matrix.invite.accept): prefer the dashboard session identity,
  // fall back to the Matrix token identity.
  let actor = 'unknown';
  let actorLevel: number | undefined;
  try {
    const session = await getSessionFromRequest(request);
    if (session?.user) {
      actor = session.user;
      actorLevel = session.level;
    }
  } catch {
    /* stateless: token identity is embedded in the record content by the caller */
  }
  if (actor === 'unknown' && typeof content.actor === 'string') {
    actor = content.actor;
  }

  const encodedRoomId = encodeURIComponent(roomId);
  const encodedType = encodeURIComponent(eventType);
  const encodedKey = encodeURIComponent(stateKey);
  const path = `/_matrix/client/v3/rooms/${encodedRoomId}/state/${encodedType}/${encodedKey}`;

  // proxyToMatrix forwards the incoming request body verbatim; swap in the
  // bare event content (the client body wraps it with eventType/stateKey).
  const forwardRequest = new NextRequest(request.url, {
    method: 'PUT',
    headers: request.headers,
    body: JSON.stringify(content),
  });
  const response = await proxyToMatrix(forwardRequest, homeserver, path, accessToken, {
    method: 'PUT',
  });

  if (response.ok) {
    await appendAuditEvent({
      actor,
      actor_level: actorLevel,
      entity_type: 'system',
      entity_name: typeof content.project_id === 'string' ? content.project_id : roomId,
      action: auditActionFor(eventType, content),
      details: JSON.stringify({
        eventType,
        stateKey,
        task_id: content.task_id,
        round: content.round,
        auto_release: content.auto_release,
      }),
      severity: 'info',
    });
  }

  return response;
}
