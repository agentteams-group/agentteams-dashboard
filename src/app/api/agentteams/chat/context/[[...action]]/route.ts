import { NextRequest, NextResponse } from 'next/server';
import { readServerIdentity } from '@/lib/server-auth';
import { getControllerUrl, proxyToAgentTeams } from '../../../proxy-helper';

async function forward(request: NextRequest, context: { params: Promise<{ action?: string[] }> }) {
  if (!readServerIdentity(request)) return NextResponse.json({}, { status: 401 });
  const { action = [] } = await context.params;
  const query = request.nextUrl.searchParams;
  const read = request.method === 'GET';
  if (read ? action.length || query.size !== 2 || !query.get('room_id') || !query.get('agent_id')
    : query.size || action.length !== 1 || !['compact', 'cancel'].includes(action[0])) {
    return NextResponse.json({}, { status: 400 });
  }
  const path = '/api/v1/chat/context' + (read ? '?' + query : '/' + action[0]);
  const response = await proxyToAgentTeams(request, getControllerUrl(request), path, {
    useChatCredential: true, redirect: 'error',
  });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

export const GET = forward;
export const POST = forward;
