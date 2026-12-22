import { NextRequest } from 'next/server';
import { enforceLevelOnlyRbac } from '@/lib/server-auth';
import { getControllerUrl, proxyToAgentTeams } from '../../../proxy-helper';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[\w.-]+$/.test(id) || id === '.' || id === '..') return new Response(null, { status: 400 });
  const denied = await enforceLevelOnlyRbac(request, 'update', 'task-meta', id);
  if (denied) return denied;
  return proxyToAgentTeams(request, getControllerUrl(request), `/api/v1/tasks/${encodeURIComponent(id)}/review-decision`,
    { method: 'POST', forwardBody: true, useChatCredential: true, redirect: 'error' });
}
