// POST /api/agentteams/hitl/audit - Record HITL lifecycle audit events.
//
// Audit sink for the intervention loop (PRD F2.4): hitl.request (inbox ingests a new intervention),
// hitl.answer (user submits an answer: chosen answer and time taken), hitl.expire (timeout escalation).
// Event type allowlist validation; actor attribution priority: dashboard session → trusted identity header
// injected by middleware (also available when stateless; body.actor cannot forge attribution) →
// body.actor fallback (only for the compatibility case with neither session nor identity header); the entity is
// identified by confirmation_id, details carry task/answer/time taken.
import { NextRequest, NextResponse } from 'next/server';
import { appendAuditEvent } from '@/lib/audit-log';
import { getSessionFromRequest } from '@/lib/dashboard-session';
import { readServerIdentity } from '@/lib/server-auth';
import { $t } from '@/lib/i18n';

const ALLOWED_ACTIONS = new Set(['request', 'answer', 'expire']);

export async function POST(request: NextRequest) {
  let actor = 'unknown';
  let actorLevel: number | undefined;
  try {
    const session = await getSessionFromRequest(request);
    if (session?.user) {
      actor = session.user;
      actorLevel = session.level;
    }
  } catch {
    /* stateless: fall through to the trusted identity headers below */
  }
  // Trusted identity header takes priority over body.actor: when stateless, middleware resolves identity by token and
  // injects the trusted header (middleware.ts resolveStaticIdentity branch); calls with the header cannot be
  // attributed to an impersonated body.actor.
  if (actor === 'unknown') {
    const identity = readServerIdentity(request);
    if (identity) {
      actor = identity.name;
      actorLevel = identity.level;
    }
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: $t('app.api.agentteams.hitl.audit.route.POST.1') }, { status: 400 });
  }

  const action = typeof body.action === 'string' ? body.action : '';
  const confirmationId = typeof body.confirmation_id === 'string' ? body.confirmation_id : '';
  if (!ALLOWED_ACTIONS.has(action) || !confirmationId) {
    return NextResponse.json(
      { error: $t('app.api.agentteams.hitl.audit.route.POST.2', [...ALLOWED_ACTIONS].join('/')) },
      { status: 400 },
    );
  }

  if (actor === 'unknown' && typeof body.actor === 'string' && body.actor.length > 0) {
    actor = body.actor;
  }

  const details: Record<string, unknown> = {
    confirmation_id: confirmationId,
  };
  if (typeof body.room_id === 'string') details.room_id = body.room_id;
  if (typeof body.tool_name === 'string') details.tool_name = body.tool_name;
  if (typeof body.question === 'string') details.question = body.question;
  if (typeof body.answer === 'string') details.answer = body.answer;
  if (typeof body.elapsed_ms === 'number') details.elapsed_ms = body.elapsed_ms;

  await appendAuditEvent({
    actor,
    actor_level: actorLevel,
    entity_type: 'system',
    entity_name: confirmationId,
    action: `hitl.${action}`,
    details: JSON.stringify(details),
    severity: action === 'expire' ? 'warning' : 'info',
  });

  return NextResponse.json({ ok: true });
}
