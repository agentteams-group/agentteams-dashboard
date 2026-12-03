import { NextRequest, NextResponse } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../../../../proxy-helper';
import { isValidNameSegment } from '@/lib/skill-package';
import { $t } from '@/lib/i18n';

// Worker active loop status (the loop budget row of the drawer status card):
//   GET /api/v1/workers/{name}/loops/status?session_id=matrix:{roomID}
// 404 (old Controller / no such session) → returned as is, frontend hides the whole row (honest degradation).
// Read-only endpoint, no audit.

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.loops.status.route.GET.1') }, { status: 400 });
  }
  const sessionId = request.nextUrl.searchParams.get('session_id') ?? '';
  if (!sessionId) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.loops.status.route.GET.2') }, { status: 400 });
  }
  const controllerUrl = getControllerUrl(request);
  return proxyToAgentTeams(
    request,
    controllerUrl,
    `/api/v1/workers/${encodeURIComponent(name)}/loops/status?session_id=${encodeURIComponent(sessionId)}`,
    { forwardBody: false, method: 'GET' },
  );
}
