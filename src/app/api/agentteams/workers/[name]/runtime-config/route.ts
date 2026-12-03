import { NextRequest, NextResponse } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../../../proxy-helper';
import { enforceServerSideRbac } from '@/lib/server-auth';
import { isValidNameSegment } from '@/lib/skill-package';
import { $t } from '@/lib/i18n';

// B5 worker runtime-config (consumes #1231, spec=方案与设计/.../PR/worker-runtime-config/scope.md):
// GET/PUT passthrough, status codes returned as is (existing proxy-helper semantics) —
// - PUT body = changed fields only (field-level merge happens in the Controller; unchanged fields including loop_config round-trip as is)
// - Old Controller versions (without the #1231 endpoint) → 404 passthrough → frontend placeholder banner (neutral copy, no raw upstream PR number)
// - 409 (per-file path lock) passes status+body through → frontend suggests retrying later
// - Auditing is hooked uniformly by proxyToAgentTeams (action=runtime-config, entity=worker)

const pathFor = (name: string) => `/api/v1/workers/${encodeURIComponent(name)}/runtime-config`;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.runtime-config.route.GET.1') }, { status: 400 });
  }
  const controllerUrl = getControllerUrl(request);
  return proxyToAgentTeams(request, controllerUrl, pathFor(name), {
    forwardBody: false,
    method: 'GET',
    passthroughHeaders: ['etag'],
  });
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.runtime-config.route.PUT.1') }, { status: 400 });
  }
  const denied = await enforceServerSideRbac(request, 'update', 'worker', name);
  if (denied) return denied;
  const controllerUrl = getControllerUrl(request);
  return proxyToAgentTeams(request, controllerUrl, pathFor(name), {
    forwardBody: true,
    method: 'PUT',
    ifMatch: request.headers.get('If-Match'),
    passthroughHeaders: ['etag'],
  });
}
