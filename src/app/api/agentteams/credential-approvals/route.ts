import { NextRequest, NextResponse } from 'next/server';
import { readServerIdentity } from '@/lib/server-auth';
import { getControllerUrl, proxyToAgentTeams } from '../proxy-helper';

async function forward(request: NextRequest) {
  const identity = readServerIdentity(request);
  if (!identity) return NextResponse.json({}, { status: 401 });
  if (identity.level !== 3) return NextResponse.json({}, { status: 403 });
  const query = request.nextUrl.search;
  if ((query && (request.method !== 'GET' || !/^\?worker=[a-z0-9][a-z0-9.-]{0,252}$/.test(query))) ||
      (request.method === 'POST' && (!request.headers.get('content-type')?.startsWith('application/json') ||
        request.headers.get('sec-fetch-site') === 'cross-site'))) {
    return NextResponse.json({}, { status: 400 });
  }
  const response = await proxyToAgentTeams(request, getControllerUrl(request), '/api/v1/credential-approvals' + query, {
    useChatCredential: true, timeoutMs: 10000, redirect: 'error',
  });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

export const GET = forward;
export const POST = forward;
