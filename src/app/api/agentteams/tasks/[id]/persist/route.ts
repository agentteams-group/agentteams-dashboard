import { NextRequest } from 'next/server';
import { enforceLevelOnlyRbac } from '@/lib/server-auth';
import { getControllerUrl, proxyToAgentTeams } from '../../../proxy-helper';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const denied = await enforceLevelOnlyRbac(request, 'update', 'task-meta', id);
  if (denied) return denied;

  const team = request.nextUrl.searchParams.get('team');
  const path = `/api/v1/tasks/${encodeURIComponent(id)}/persist${team ? `?team=${encodeURIComponent(team)}` : ''}`;
  return proxyToAgentTeams(request, getControllerUrl(request), path, { method: 'POST', forwardBody: true });
}
