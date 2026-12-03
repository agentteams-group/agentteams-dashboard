import { NextRequest, NextResponse } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../../../../proxy-helper';
import { isValidNameSegment } from '@/lib/skill-package';
import { $t } from '@/lib/i18n';

// Read-only proxy for Worker checkpoints (Controller worker_checkpoints.go):
//   GET /api/v1/workers/{name}/checkpoints/graph?limit=
//   GET /api/v1/workers/{name}/checkpoints/status
// Semantics (same pattern as chats/tools): status code returned as is —
//   404/405 = old Controller lacks the route (capability gap, frontend hides/placeholder)
//   403     = L2 is not in this Worker's team (W8 unprobeable)
//   502     = QwenPaw < 2.1 / worker container unreachable
//   503     = non-embedded mode
// Read-only endpoint, no audit (consistent with the chats precedent).

const SUB_WHITELIST = new Set(['graph', 'status']);

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string; sub: string }> },
) {
  const { name, sub } = await params;
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.checkpoints.sub.route.GET.1') }, { status: 400 });
  }
  if (!SUB_WHITELIST.has(sub)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.checkpoints.sub.route.GET.2', sub) }, { status: 400 });
  }
  // The graph allowlist only has limit; other parameters are rejected upstream (thin pass-through, not reimplemented).
  const search = sub === 'graph' ? request.nextUrl.search : '';
  const controllerUrl = getControllerUrl(request);
  return proxyToAgentTeams(
    request,
    controllerUrl,
    `/api/v1/workers/${encodeURIComponent(name)}/checkpoints/${sub}${search}`,
    { forwardBody: false, method: 'GET' },
  );
}
