import { NextRequest, NextResponse } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../../../../proxy-helper';
import { enforceServerSideRbac } from '@/lib/server-auth';
import { isValidNameSegment } from '@/lib/skill-package';
import { $t } from '@/lib/i18n';

// B6 PATCH a single tool (upstream #1255): declarative, retryable —
// - body = { enabled?: boolean, asyncExecution?: boolean }, at least one;
//   unknown field → upstream 400 (the two writable fields are the whole surface, fail-closed)
// - this layer only pre-validates (worker name + tool name charset, same values as upstream toolNamePattern);
//   authorization and semantics are authoritative at the Controller:
//   403 (L2 cross-team write / team Leader read-only) / 404 (unknown worker or tool, W8 anti-probing) /
//   400 (non-qwenpaw runtime / invalid body) / 502 / 503 all passed through as-is
// - audit is attached uniformly by proxyToAgentTeams (PATCH ∈ AUDITED_METHODS, entity=worker)

const TOOL_NAME_RE = /^[A-Za-z0-9_]+$/;

const pathFor = (name: string, tool: string) =>
  `/api/v1/workers/${encodeURIComponent(name)}/tools/${encodeURIComponent(tool)}`;

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ name: string; tool: string }> },
) {
  const { name, tool } = await params;
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.tools.tool.route.PATCH.1') }, { status: 400 });
  }
  if (!tool || !TOOL_NAME_RE.test(tool)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.tools.tool.route.PATCH.2') }, { status: 400 });
  }
  const denied = await enforceServerSideRbac(request, 'update', 'worker', name);
  if (denied) return denied;
  const controllerUrl = getControllerUrl(request);
  return proxyToAgentTeams(request, controllerUrl, pathFor(name, tool), {
    forwardBody: true,
    method: 'PATCH',
  });
}
