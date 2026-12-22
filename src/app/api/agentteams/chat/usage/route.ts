import { NextRequest, NextResponse } from 'next/server';
import { readServerIdentity } from '@/lib/server-auth';
import { getControllerUrl, proxyToAgentTeams } from '../../proxy-helper';

export async function GET(request: NextRequest) {
  if (!readServerIdentity(request)) return NextResponse.json({}, { status: 401 });
  const room = request.nextUrl.searchParams.get('room_id');
  if (!room?.startsWith('!')) return NextResponse.json({}, { status: 400 });
  const response = await proxyToAgentTeams(request, getControllerUrl(request),
    '/api/v1/chat/usage?' + new URLSearchParams({ room_id: room }), { useChatCredential: true, redirect: 'error' });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
