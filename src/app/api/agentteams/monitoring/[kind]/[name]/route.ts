import { NextRequest } from 'next/server';
import { enforceLevelOnlyRbac } from '@/lib/server-auth';
import { getControllerUrl, proxyToAgentTeams } from '../../../proxy-helper';

export async function GET(request: NextRequest, { params }: { params: Promise<{ kind: string; name: string }> }) {
  const denied = await enforceLevelOnlyRbac(request, 'manage', 'monitoring', '*');
  if (denied) return denied;
  const { kind, name } = await params;
  if (kind !== 'worker' || !name.trim() || name === '.' || name === '..' || /[\\/?#]/.test(name)) {
    return Response.json({ message: 'Invalid Worker' }, { status: 400 });
  }
  const path = '/api/v1/monitoring/worker/' + encodeURIComponent(name);
  const response = await proxyToAgentTeams(request, getControllerUrl(request), path, { forwardBody: false });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
