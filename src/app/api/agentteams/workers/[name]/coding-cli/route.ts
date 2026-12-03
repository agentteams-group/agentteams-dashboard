import { NextRequest, NextResponse } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../../../proxy-helper';
import { isValidNameSegment } from '@/lib/skill-package';
import { $t } from '@/lib/i18n';

// B7 worker Coding CLI detection (consumes #1360).
// GET passthrough; old Controller / L2 cross-team hidden → 404 → frontend placeholder banner.
// For nested settings/install see [..rest]/route.ts (fixed path allowlist, no generic reverse proxy).

const pathFor = (name: string) => `/api/v1/workers/${encodeURIComponent(name)}/coding-cli`;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.coding-cli.route.GET.1') }, { status: 400 });
  }
  const controllerUrl = getControllerUrl(request);
  return proxyToAgentTeams(request, controllerUrl, pathFor(name), {
    forwardBody: false,
    method: 'GET',
  });
}
