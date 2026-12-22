import { NextRequest } from 'next/server';
import { enforceLevelOnlyRbac } from '@/lib/server-auth';
import { getControllerUrl, proxyToAgentTeams } from '../../../proxy-helper';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; action: string }> }) {
  const { id, action } = await params;
  if (!['archive', 'unarchive', 'delete'].includes(action)) return new Response(null, { status: 404 });
  const denied = await enforceLevelOnlyRbac(request, 'update', 'task-meta', id);
  if (denied) return denied;

  const team = request.nextUrl.searchParams.get('team');
  const path = `/api/v1/tasks/${encodeURIComponent(id)}/${action}${team ? `?team=${encodeURIComponent(team)}` : ''}`;
  return proxyToAgentTeams(request, getControllerUrl(request), path, { method: 'POST', forwardBody: true });
}
