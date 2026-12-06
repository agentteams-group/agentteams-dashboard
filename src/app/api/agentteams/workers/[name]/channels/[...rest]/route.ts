import { NextRequest, NextResponse } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../../../../proxy-helper';
import { enforceServerSideRbac } from '@/lib/server-auth';
import { isValidNameSegment } from '@/lib/skill-package';
import { $t } from '@/lib/i18n';

// B4 worker channel matrix (consumes #1219, contract = 方案与设计/AgentTeams/PR/1219-worker-channels-api/pr-body.md,
// finalized 9/14: 9 endpoints; conflict-check (2.2.x-only route) was removed then and added back 9/16
// (upstream #1269 conflict-check proxy merged + production runtime on the 2.2.x line) → 10th endpoint.
// Discipline (same as upstream): forward only a fixed path whitelist, no generic reverse proxy.
//   - upstream 404 has two meanings: #1219 not merged / qwenpaw build has no channel router (version gate) → frontend placeholder banner
//   - PUT read-back verification header X-AgentTeams-MinIO-Persisted (true/false/skipped) passed through to the frontend
//   - qrcode/status query whitelist (token only) is enforced by the Controller; the query string is forwarded as-is here
//   - PUT empty body 400 before dialing / kube 503 / Leader write 403 / cross-team 404 are all enforced by the Controller
// Source of truth for contract shape = QwenPaw console (SC/QwenPaw/console/src/api/modules/channel.ts + types/channel.ts).

interface Endpoint {
  method: 'GET' | 'PUT' | 'POST';
  forwardBody: boolean;
  mutates: boolean;
}

// Whitelist: rest segments → endpoint. All other combinations are 400.
function resolveEndpoint(rest: string[]): Endpoint | null {
  if (rest.length === 0) return { method: 'GET', forwardBody: false, mutates: false };
  if (rest[0] === 'types') return rest.length === 1 ? { method: 'GET', forwardBody: false, mutates: false } : null;
  if (rest[0] === 'schemas') return rest.length === 1 ? { method: 'GET', forwardBody: false, mutates: false } : null;
  if (rest.length === 1) {
    return { method: 'GET', forwardBody: false, mutates: false }; // single channel config (PUT handled separately)
  }
  if (rest.length === 2) {
    if (rest[1] === 'health') return { method: 'GET', forwardBody: false, mutates: false };
    if (rest[1] === 'qrcode') return { method: 'GET', forwardBody: false, mutates: false };
    if (rest[1] === 'restart') return { method: 'POST', forwardBody: true, mutates: true };
    if (rest[1] === 'conflict-check') return { method: 'POST', forwardBody: true, mutates: true };
    return null;
  }
  if (rest.length === 3 && rest[1] === 'qrcode' && rest[2] === 'status') {
    return { method: 'GET', forwardBody: false, mutates: false };
  }
  return null;
}

const seg = (s: string) => encodeURIComponent(s);

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string; rest: string[] }> },
) {
  const { name, rest = [] } = await params;
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.channels....rest.route.GET.1') }, { status: 400 });
  }
  for (const s of rest) {
    // segment names other than types/schemas and ch must also pass the character check (no path traversal/illegal chars)
    if (!isValidNameSegment(s)) {
      return NextResponse.json({ error: $t('app.api.agentteams.workers.name.channels....rest.route.GET.2') }, { status: 400 });
    }
  }
  const ep = resolveEndpoint(rest);
  if (!ep || ep.method !== 'GET') {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.channels....rest.route.GET.3') }, { status: 400 });
  }
  const qs = request.nextUrl.search;
  const path = `/api/v1/workers/${seg(name)}/channels${rest.length ? '/' + rest.map(seg).join('/') : ''}${qs}`;
  const controllerUrl = getControllerUrl(request);
  return proxyToAgentTeams(request, controllerUrl, path, {
    forwardBody: false,
    method: 'GET',
    passthroughHeaders: ['x-agentteams-minio-persisted'],
  });
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ name: string; rest: string[] }> },
) {
  const { name, rest = [] } = await params;
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.channels....rest.route.PUT.1') }, { status: 400 });
  }
  if (rest.length !== 1 || !isValidNameSegment(rest[0])) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.channels....rest.route.PUT.2') }, { status: 400 });
  }
  const denied = await enforceServerSideRbac(request, 'update', 'worker', name);
  if (denied) return denied;
  const path = `/api/v1/workers/${seg(name)}/channels/${seg(rest[0])}`;
  const controllerUrl = getControllerUrl(request);
  return proxyToAgentTeams(request, controllerUrl, path, {
    forwardBody: true,
    method: 'PUT',
    passthroughHeaders: ['x-agentteams-minio-persisted'],
  });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ name: string; rest: string[] }> },
) {
  const { name, rest = [] } = await params;
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.channels....rest.route.POST.1') }, { status: 400 });
  }
  if (rest.length !== 2 || !isValidNameSegment(rest[0]) || !isValidNameSegment(rest[1])) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.channels....rest.route.POST.2') }, { status: 400 });
  }
  const ep = resolveEndpoint(rest);
  if (!ep || ep.method !== 'POST') {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.channels....rest.route.POST.3') }, { status: 400 });
  }
  const denied = await enforceServerSideRbac(request, 'update', 'worker', name);
  if (denied) return denied;
  const path = `/api/v1/workers/${seg(name)}/channels/${seg(rest[0])}/${seg(rest[1])}`;
  const controllerUrl = getControllerUrl(request);
  return proxyToAgentTeams(request, controllerUrl, path, {
    forwardBody: true,
    method: 'POST',
    passthroughHeaders: ['x-agentteams-minio-persisted'],
  });
}
