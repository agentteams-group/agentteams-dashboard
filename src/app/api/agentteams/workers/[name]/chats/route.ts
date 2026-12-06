import { NextRequest, NextResponse } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../../../proxy-helper';
import { isValidNameSegment } from '@/lib/skill-package';
import { $t } from '@/lib/i18n';

// C worker sessions read-only list (upstream #1295, awaiting merge; issue #1293):
// GET passthrough, status code returned as-is (existing proxy-helper semantics):
// - response = list[ChatSpec]: {id, name, session_id, user_id, channel,
//   created_at, updated_at, pinned, archived, source, metadata}
// - query allowlist (user_id/channel/archived/include_app_owned) and 400 on unknown params
//   are enforced upstream (this layer is a thin passthrough and does not reimplement the allowlist)
// - the L2 server enforces the room-level participation boundary (caller token → joined_rooms),
//   the frontend does no filtering: filtering ≠ authorization
// - 404 = unknown worker / L2 not in that worker's team (W8 not probeable) / old Controller
//   → frontend placeholder banner; 400 / 502 (worker unreachable) / 503 (not embedded) passed through
// - read-only endpoint, no audit (consistent with the checkpoints/channels-GET precedent)

const pathFor = (name: string, search: string) =>
  `/api/v1/workers/${encodeURIComponent(name)}/chats${search}`;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.chats.route.GET.1') }, { status: 400 });
  }
  const controllerUrl = getControllerUrl(request);
  return proxyToAgentTeams(request, controllerUrl, pathFor(name, request.nextUrl.search), {
    forwardBody: false,
    method: 'GET',
  });
}
