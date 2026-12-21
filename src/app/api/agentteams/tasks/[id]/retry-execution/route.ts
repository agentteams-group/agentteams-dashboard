import { NextRequest } from 'next/server';
import { enforceLevelOnlyRbac } from '@/lib/server-auth';
import { getControllerUrl, proxyToAgentTeams } from '../../../proxy-helper';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const denied = await enforceLevelOnlyRbac(request, 'manage', 'task-meta', id);
  if (denied) return denied;

  const team = request.nextUrl.searchParams.get('team');
  if (!team?.trim()) return Response.json({ message: 'Team required' }, { status: 400 });
  const path = `/api/v1/tasks/${encodeURIComponent(id)}/retry-execution?team=${encodeURIComponent(team)}`;
  return proxyToAgentTeams(request, getControllerUrl(request), path, { method: 'POST', forwardBody: true });
}
