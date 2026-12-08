import type { NextRequest } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../../../proxy-helper';

async function handle(request: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  return proxyToAgentTeams(request, getControllerUrl(request), `/api/v1/managers/${encodeURIComponent(name)}/prompt`, {
    forwardBody: request.method === 'PUT',
    passthroughHeaders: ['cache-control'],
  });
}

export { handle as GET, handle as PUT };
