import { NextRequest } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../proxy-helper';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const params = new URLSearchParams();
  const team = request.nextUrl.searchParams.get('team');
  if (team) params.set('team', team);
  if (request.nextUrl.searchParams.get('scope') === 'archived') {
    params.set('scope', 'archived');
    params.set('limit', '200');
    params.set('from', request.nextUrl.searchParams.get('from') || '0');
  }
  return proxyToAgentTeams(request, getControllerUrl(request), `/api/v1/tasks${params.size ? `?${params}` : ''}`, { forwardBody: false });
}
