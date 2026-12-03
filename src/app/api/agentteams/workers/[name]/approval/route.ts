import { NextRequest, NextResponse } from 'next/server';
import { getSessionFromRequest } from '@/lib/dashboard-session';
import { getAuthToken, getControllerUrl, auditProxiedMutation } from '../../../proxy-helper';
import { appendAuditEvent } from '@/lib/audit-log';
import { readServerIdentity } from '@/lib/server-auth';
import { isValidNameSegment } from '@/lib/skill-package';
import {
  APPROVAL_LEVELS,
  ApprovalLevel,
  ApprovalPlaneError,
  readApprovalDocker,
  writeApprovalDocker,
} from '@/lib/approval-docker';
import { $t } from '@/lib/i18n';

// Worker tool execution safety (approval_level, four levels) — dual data plane, 9/18 install check decided "follow the plugin".
//
// Plane 1 (REST, Controller >= #1216, primary plane):
//   GET/PUT /api/v1/workers/{name}/approval
//   L2 can read/write own team (OFF→403); team leader is read-only (PUT 403); cross-team 404 (W8).
//   Both reads and writes prefer this plane (includes Controller-side audit; review revision: write path also REST-first,
//   so new Controllers no longer bypass the #1216 boundary).
// Plane 2 (Docker, fallback; enabled only with env flag AGENTTEAMS_APPROVAL_DOCKER_PLANE=1,
// off by default — review revision: writing into containers via exec is highly sensitive and must be explicitly enabled):
//   Only L1 sessions (credential kind 'sa' / 'controller-token', dashboard level 3)
//   may use it — aligned with the L1-only semantics of the Controller's RequireAuthz(ActionGateway).
//   L2 (kind 'matrix') never uses the Docker plane (anti-escalation: the BFF blocks first, not relying
//   on a Controller-side 403).
//   Read = archive read of the container's agent.json directly (same channel as KB v2)
//   Write = exec python inside the container: GET → change approval_level → PUT the whole running-config
//        (live hot reload + agent.json persisted + push_loop MinIO sync; same as plugin)
//
// Routing order (same for read/write): REST first → on 404:
//   L1 + flag on → Docker fallback;
//   otherwise distinguish "Worker not in this session's scope (cross-team W8 anti-probing, hidden as 404)" from
//   "endpoint not deployed (old Controller, GET 403 amber notice / PUT 404 message)" — review
//   revision: the two must not be conflated.
//
// Status semantics (UI contract):
//   GET 200 {approval_level, source}        → display
//   GET 403 {error, l2_hint}                → amber notice (endpoint not deployed / no permission, not an error)
//   GET 404 {error}                         → hide whole section (Worker missing/unauthorized/both planes unavailable)
//   PUT 200 {ok, level, verified, source}   → success toast (verified=null → frontend re-reads)
//   PUT 400 {error}                         → invalid level (upstream untouched)
//   PUT 403 {error}                         → no permission (L2 setting OFF / team leader)
//   PUT 404 {error}                         → Worker missing/unauthorized/endpoint not deployed
//   PUT 409 {error}                         → concurrency conflict, retry later

const ENDPOINT_MISSING_HINT = $t('app.api.agentteams.workers.name.approval.route.ENDPOINT_MISSING_HINT.1');
const L2_READ_HINT = $t('app.api.agentteams.workers.name.approval.route.L2_READ_HINT.1');

// Docker plane switch (review revision: off by default; =1 / =true enables explicitly).
function dockerPlaneEnabled(): boolean {
  const v = process.env.AGENTTEAMS_APPROVAL_DOCKER_PLANE;
  return v === '1' || v === 'true';
}

// Same token resolution as proxyToAgentTeams (proxy-helper L205-215): session token
// first (L2 matrix / CR level 1 controller-token); without a session token fall back to the SA env
// token, and only then the browser header (legacy dev fallback only).
async function resolveRestToken(request: NextRequest): Promise<string | undefined> {
  const session = getSessionFromRequest(request);
  const sessionToken =
    session?.credential.kind === 'matrix' || session?.credential.kind === 'controller-token'
      ? session.credential.token
      : undefined;
  const saToken = await getAuthToken();
  return (
    sessionToken ||
    saToken ||
    request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ||
    undefined
  );
}

// Docker plane token: the L1 session's own credential ('controller-token' uses its own token,
// 'sa'/pre-login uses the env SA token). L2 sessions never enter the Docker plane (gated by the caller).
async function resolveDockerToken(request: NextRequest): Promise<string | undefined> {
  const session = getSessionFromRequest(request);
  if (session?.credential.kind === 'controller-token') return session.credential.token;
  return getAuthToken();
}

function isL1Session(request: NextRequest): boolean {
  const session = getSessionFromRequest(request);
  return !session || session.credential.kind !== 'matrix';
}

function identityHeaders(request: NextRequest): Record<string, string> {
  // Forward the server-resolved identity headers (written by middleware) so the Controller can attribute L2 writes.
  const out: Record<string, string> = {};
  for (const name of ['x-agentteams-user', 'x-agentteams-user-level']) {
    const value = request.headers.get(name);
    if (value) out[name] = value;
  }
  return out;
}

async function restApproval(
  request: NextRequest,
  controllerUrl: string,
  token: string | undefined,
  name: string,
  method: 'GET' | 'PUT',
  body?: unknown,
): Promise<{ status: number; json: unknown }> {
  let res: Response;
  try {
    res = await fetch(
      `${controllerUrl.replace(/\/$/, '')}/api/v1/workers/${encodeURIComponent(name)}/approval`,
      {
        method,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...identityHeaders(request),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        cache: 'no-store',
        signal: AbortSignal.timeout(30_000),
      },
    );
  } catch (err) {
    return {
      status: 502,
      json: { error: $t('app.api.agentteams.workers.name.approval.route.restApproval.1', err instanceof Error ? err.message : String(err)) },
    };
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = { error: $t('app.api.agentteams.workers.name.approval.route.restApproval.2', res.status) };
  }
  return { status: res.status, json };
}

function jsonFromError(e: unknown): NextResponse {
  if (e instanceof ApprovalPlaneError) {
    const payload: Record<string, unknown> = { error: e.message };
    if (e.status === 403) payload.l2_hint = L2_READ_HINT;
    return NextResponse.json(payload, { status: e.status });
  }
  return NextResponse.json(
    { error: e instanceof Error ? e.message : String(e) },
    { status: 500 },
  );
}

// On REST 404, distinguish "cross-team W8 anti-probing" from "endpoint not deployed" (review revision): query this session's
// in-scope Worker list (identity headers are trimmed Controller-side); target listed → endpoint
// not deployed; not listed → Worker invisible (hide). List itself unavailable → null (caller uses
// conservative semantics).
async function workerVisibleInScope(
  request: NextRequest,
  controllerUrl: string,
  token: string | undefined,
  name: string,
): Promise<boolean | null> {
  try {
    const res = await fetch(`${controllerUrl.replace(/\/$/, '')}/api/v1/workers`, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...identityHeaders(request),
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as
      | Array<{ name?: unknown }>
      | { workers?: Array<{ name?: unknown }> }
      | null;
    const items = Array.isArray(data) ? data : (data?.workers ?? []);
    return items.some((w) => typeof w?.name === 'string' && w.name === name);
  } catch {
    return null;
  }
}

function auditDockerWrite(request: NextRequest, name: string, level: string, source: string): void {
  // Docker plane writes don't go through proxyToAgentTeams → add audit here (same semantics as the proxy hook).
  const identity = readServerIdentity(request);
  if (!identity) return;
  void appendAuditEvent({
    actor: identity.name,
    actor_level: identity.level,
    entity_type: 'worker',
    entity_name: name,
    action: 'approval',
    details: `PUT /api/agentteams/workers/${name}/approval (${source}) → ${level}`,
    severity: 'info',
    source_ip: identity.sourceIp,
  });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.approval.route.GET.1') }, { status: 400 });
  }
  const controllerUrl = getControllerUrl(request);
  const token = await resolveRestToken(request);
  const rest = await restApproval(request, controllerUrl, token, name, 'GET');
  if (rest.status === 200 && typeof (rest.json as { approval_level?: unknown })?.approval_level === 'string') {
    return NextResponse.json({
      approval_level: (rest.json as { approval_level: string }).approval_level.toUpperCase(),
      source: 'controller',
    });
  }
  if (rest.status === 401 || rest.status === 403 || rest.status === 503) {
    // Auth/permission/mode issues: pass through (bad L1 token / kube mode 503 / leader reads unaffected).
    return NextResponse.json(rest.json, { status: rest.status });
  }
  // 404 (old Controller or cross-team W8) / other:
  //   L1 + Docker flag on → Docker fallback;
  //   otherwise distinguish "endpoint not deployed" (403 amber notice) from "Worker invisible" (404 hide).
  const dockerOk = isL1Session(request) && dockerPlaneEnabled();
  if (!dockerOk) {
    const visible = await workerVisibleInScope(request, controllerUrl, token, name);
    if (visible === true) {
      return NextResponse.json(
        { error: ENDPOINT_MISSING_HINT, l2_hint: ENDPOINT_MISSING_HINT },
        { status: 403 },
      );
    }
    if (visible === false) {
      return NextResponse.json(
        { error: $t('app.api.agentteams.workers.name.approval.route.GET.2') },
        { status: 404 },
      );
    }
    // List unavailable → conservative fallback: amber notice for L2 (same as old version), hide for L1.
    if (!isL1Session(request)) {
      return NextResponse.json({ error: L2_READ_HINT, l2_hint: L2_READ_HINT }, { status: 403 });
    }
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.approval.route.GET.3') }, { status: 404 });
  }
  try {
    const level = await readApprovalDocker(controllerUrl, await resolveDockerToken(request), name);
    return NextResponse.json({ approval_level: level, source: 'docker-archive' });
  } catch (e) {
    return jsonFromError(e);
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.approval.route.PUT.1') }, { status: 400 });
  }
  let body: { approval_level?: unknown };
  try {
    body = (await request.json()) as { approval_level?: unknown };
  } catch {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.approval.route.PUT.2') }, { status: 400 });
  }
  const raw = String(body.approval_level ?? '').trim().toUpperCase();
  if (!(APPROVAL_LEVELS as readonly string[]).includes(raw)) {
    return NextResponse.json(
      { error: $t('app.api.agentteams.workers.name.approval.route.PUT.3', APPROVAL_LEVELS.join(' / ')) },
      { status: 400 },
    );
  }
  const level = raw as ApprovalLevel;
  const controllerUrl = getControllerUrl(request);
  const l1 = isL1Session(request);
  const token = await resolveRestToken(request);

  // REST plane first (same for L1/L2 — review revision: new Controllers go through the proper boundary, with audit,
  // and the write path no longer bypasses #1216).
  const rest = await restApproval(request, controllerUrl, token, name, 'PUT', {
    approval_level: level,
  });
  auditProxiedMutation(request, `/api/v1/workers/${name}/approval`, 'PUT', rest.status);
  if (rest.status === 200) {
    // Best-effort read-back verification (#1216: 409 passed through, full round trip).
    let verified: string | null = null;
    try {
      const back = await restApproval(request, controllerUrl, token, name, 'GET');
      if (back.status === 200 && typeof (back.json as { approval_level?: unknown })?.approval_level === 'string') {
        verified = (back.json as { approval_level: string }).approval_level.toUpperCase();
      }
    } catch {
      verified = null;
    }
    return NextResponse.json({ ok: true, level, verified, source: 'controller' });
  }

  const detail =
    typeof (rest.json as { detail?: unknown })?.detail === 'string'
      ? (rest.json as { detail: string }).detail
      : '';

  // REST 404 + L1 + Docker flag on → Docker fallback (works out of the box with old Controllers).
  if (rest.status === 404 && l1 && dockerPlaneEnabled()) {
    try {
      const { verified } = await writeApprovalDocker(
        controllerUrl,
        await resolveDockerToken(request),
        name,
        level,
      );
      auditDockerWrite(request, name, level, 'docker-exec');
      return NextResponse.json({ ok: true, level, verified, source: 'docker-exec' });
    } catch (e) {
      return jsonFromError(e);
    }
  }

  if (rest.status === 404) {
    // Distinguish "cross-team W8 anti-probing" from "endpoint not deployed" (review revision).
    const visible = await workerVisibleInScope(request, controllerUrl, token, name);
    if (visible === true) {
      const msg = l1 && !dockerPlaneEnabled()
        ? $t('app.api.agentteams.workers.name.approval.route.PUT.4', ENDPOINT_MISSING_HINT)
        : ENDPOINT_MISSING_HINT;
      return NextResponse.json({ error: msg }, { status: 404 });
    }
    return NextResponse.json(
      {
        error:
          visible === false
            ? $t('app.api.agentteams.workers.name.approval.route.PUT.5')
            : $t('app.api.agentteams.workers.name.approval.route.PUT.6'),
      },
      { status: 404 },
    );
  }
  if (rest.status === 403) {
    return NextResponse.json(
      { error: detail || $t('app.api.agentteams.workers.name.approval.route.PUT.7') },
      { status: 403 },
    );
  }
  if (rest.status === 409) {
    return NextResponse.json(
      { error: $t('app.api.agentteams.workers.name.approval.route.PUT.9', detail ? $t('app.api.agentteams.workers.name.approval.route.PUT.8', detail) : '') },
      { status: 409 },
    );
  }
  return NextResponse.json(
    { error: detail || $t('app.api.agentteams.workers.name.approval.route.PUT.10', rest.status) },
    { status: rest.status >= 400 && rest.status < 600 ? rest.status : 502 },
  );
}
