import { NextRequest, NextResponse } from 'next/server';
import { readServerIdentity } from '@/lib/server-auth';
import { getControllerUrl, proxyToAgentTeams } from '../../proxy-helper';

async function forward(request: NextRequest) {
  if (!readServerIdentity(request)) return NextResponse.json({}, { status: 401 });
  if (request.nextUrl.searchParams.size) return NextResponse.json({}, { status: 400 });
  const response = await proxyToAgentTeams(request, getControllerUrl(request), '/api/v1/chat/timezone', {
    useChatCredential: true, redirect: 'error',
  });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

export const GET = forward;
export const PUT = forward;
