import { NextRequest } from 'next/server';
import { getSessionFromRequest } from '@/lib/dashboard-session';
import { isStatelessAuthMode } from '@/lib/static-mode';
import { enforceLevelOnlyRbac, readServerIdentity } from '@/lib/server-auth';
import { getControllerUrl, proxyToAgentTeams } from '../../../proxy-helper';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[\w.-]+$/.test(id) || id === '.' || id === '..') return new Response(null, { status: 400 });
  // Scoped retries must reach the Controller with the caller's own token.
  const credential = getSessionFromRequest(request)?.credential;
  const scoped = isStatelessAuthMode()
    ? /^Bearer \S+$/i.test(request.headers.get('authorization') ?? '')
    : credential?.kind === 'matrix' && !!credential.token;
  // L2 team ownership is checked against the live Team by the Controller.
  // Never grant general update access or fall back to the Dashboard SA for L2.
  if (!scoped || readServerIdentity(request)?.level !== 2) {
    const denied = await enforceLevelOnlyRbac(request, 'manage', 'task-meta', id);
    if (denied) return denied;
  }

  const team = request.nextUrl.searchParams.get('team');
  if (!team?.trim()) return Response.json({ message: 'Team required' }, { status: 400 });
  const path = `/api/v1/tasks/${encodeURIComponent(id)}/retry-execution?team=${encodeURIComponent(team)}`;
  return proxyToAgentTeams(request, getControllerUrl(request), path, { method: 'POST', forwardBody: true, redirect: 'error' });
}
