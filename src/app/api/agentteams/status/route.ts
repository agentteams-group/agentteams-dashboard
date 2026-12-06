import { NextRequest, NextResponse } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../proxy-helper';

// GET /api/agentteams/status - Controller dependency health check
// Used by the Kubernetes readinessProbe to probe whether the backend Controller is reachable.
export async function GET(request: NextRequest) {
  const controllerUrl = getControllerUrl(request);
  const res = await proxyToAgentTeams(request, controllerUrl, '/healthz', { forwardBody: false });

  if (!res.ok) {
    return NextResponse.json(
      { status: 'unhealthy', controllerUrl },
      { status: 502 }
    );
  }

  const text = await res.text().catch(() => '');
  return new NextResponse(text, {
    status: 200,
    headers: { 'Content-Type': 'text/plain' },
  });
}
