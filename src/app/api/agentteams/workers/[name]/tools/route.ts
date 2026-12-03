import { NextRequest, NextResponse } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../../../proxy-helper';
import { isValidNameSegment } from '@/lib/skill-package';
import { $t } from '@/lib/i18n';

// B6 worker built-in tool settings (upstream #1255 merged into main; issue #1254):
// GET pass-through, status code returned as is (existing proxy-helper semantics) —
// - response = { tools: [{name, enabled, description, asyncExecution, icon, requiresConfig}], total }
// - tool config values (config_fields/config_values) are stripped at the upstream proxy boundary; this layer only sees status
// - old Controller versions (without #1255) → 404 passed through → frontend placeholder banner (neutral text, upstream PR number not exposed)
// - 400 (non-qwenpaw runtime) / 502 (worker-local API unavailable) / 503 (not embedded) passed through → frontend error banner
// - 404 (unknown worker / L2 cross-team W8 anti-probing hide) passed through → frontend placeholder banner
// - audit is attached uniformly by proxyToAgentTeams (GET is not a mutation and is not audited)

const pathFor = (name: string) => `/api/v1/workers/${encodeURIComponent(name)}/tools`;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.tools.route.GET.1') }, { status: 400 });
  }
  const controllerUrl = getControllerUrl(request);
  return proxyToAgentTeams(request, controllerUrl, pathFor(name), {
    forwardBody: false,
    method: 'GET',
  });
}
