import { NextRequest, NextResponse } from 'next/server';
import { getAuthToken, getControllerUrl } from '../../../proxy-helper';
import { enforceLevelOnlyRbac } from '@/lib/server-auth';
import { isValidNameSegment } from '@/lib/skill-package';
import { clampLogTail, managerContainerName, parseManagerLogText } from '@/lib/manager-logs';
import { demuxDockerStream } from '../../../debug-log/docker';
import { $t } from '@/lib/i18n';

// GET /api/agentteams/managers/{name}/logs?tail=300
//
// Manager container logs: the Controller has no manager log route, only the Docker API passthrough
// (same approach as logs/[component] and wen-tian/logs). The container name is derived per the Controller's
// ResourcePrefix.ManagerPodName convention (default → agentteams-manager).
//
// Gate: host/Docker-level reads are admin-adjacent ('manage', L3-only) — consistent with the
// SEC-07 ruling for logs/[component]. 404 (container missing)/403 pass through as is; other
// upstream errors collapse to 502 (in-card "load failed · retry").

export const dynamic = 'force-dynamic';

const DOCKER_API_VERSION = 'v1.41';
const DOCKER_TIMEOUT_MS = 10000;


export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.managers.name.logs.route.GET.1') }, { status: 400 });
  }

  const denied = await enforceLevelOnlyRbac(request, 'manage', 'container-log', name);
  if (denied) return denied;

  const tail = clampLogTail(request.nextUrl.searchParams.get('tail'));
  const container = managerContainerName(name);

  try {
    const token = await getAuthToken();
    const target = new URL(
      `/docker/${DOCKER_API_VERSION}/containers/${encodeURIComponent(container)}/logs` +
        `?stdout=1&stderr=1&timestamps=1&tail=${tail}`,
      getControllerUrl(request),
    ).toString();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DOCKER_TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(target, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      // 404 = container doesn't exist (Manager has no container/was deleted); 403 = no permission; the two let the frontend
      // show the "no log source" and "no permission" readable states respectively.
      const status = res.status === 404 || res.status === 403 ? res.status : 502;
      return NextResponse.json(
        { error: $t('app.api.agentteams.managers.name.logs.route.GET.2', res.status, text.slice(0, 500)) },
        { status },
      );
    }

    const text = demuxDockerStream(await res.arrayBuffer());
    return NextResponse.json(parseManagerLogText(text, name));
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : $t('app.api.agentteams.managers.name.logs.route.GET.3');
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
