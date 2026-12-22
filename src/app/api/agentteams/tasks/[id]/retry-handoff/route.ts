import { NextRequest } from 'next/server';
import { enforceLevelOnlyRbac } from '@/lib/server-auth';
import { getControllerUrl, proxyToAgentTeams } from '../../../proxy-helper';

export const dynamic = 'force-dynamic';

async function access(request: NextRequest, id: string, method: 'GET' | 'POST') {
  const action = method === 'GET' ? 'view' : 'update';
  const denied = await enforceLevelOnlyRbac(request, action, 'task-meta', id);
  if (denied) return denied;

  const team = request.nextUrl.searchParams.get('team');
  const path = `/api/v1/tasks/${encodeURIComponent(id)}${method === 'POST' ? '/retry-handoff' : ''}`;
  const query = team ? `?team=${encodeURIComponent(team)}` : '';
  return proxyToAgentTeams(request, getControllerUrl(request), path + query, { method, forwardBody: method === 'POST' });
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return access(request, (await params).id, 'GET');
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return access(request, (await params).id, 'POST');
}
