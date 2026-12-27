import { NextRequest, NextResponse } from 'next/server';
import { readServerIdentity } from '@/lib/server-auth';
import { getControllerUrl, proxyToAgentTeams } from '../proxy-helper';

export async function POST(request: NextRequest) {
  if (!readServerIdentity(request)) return NextResponse.json({}, { status: 401 });
  const response = await proxyToAgentTeams(request, getControllerUrl(request), '/api/v1/secure-inputs', {
    useChatCredential: true, timeoutMs: 15000, redirect: 'error',
  });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
