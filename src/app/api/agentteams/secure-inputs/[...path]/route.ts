import { NextRequest, NextResponse } from 'next/server';
import { readServerIdentity } from '@/lib/server-auth';
import { getControllerUrl, proxyToAgentTeams } from '../../proxy-helper';

// Same-origin transport only. Never accept a destination or private key here.
async function forward(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  if (!readServerIdentity(request)) return NextResponse.json({}, { status: 401 });
  const { path } = await context.params;
  const query = request.nextUrl.search;
  if ((query && !(path[1] === 'start' && /^\?port=[0-9]{1,5}(?:%2Fdashboard)?$/i.test(query))) || !/^[a-f0-9]{32}$/.test(path[0]) ||
      (request.method === 'GET' ? path.length !== 1 :
        path.length !== 2 || !['submit', 'complete', 'cancel', 'start', 'status', 'logout'].includes(path[1]))) {
    return NextResponse.json({}, { status: 400 });
  }
  const response = await proxyToAgentTeams(request, getControllerUrl(request), '/api/v1/secure-inputs/' + path.join('/') + query, {
    useChatCredential: true, timeoutMs: 65000, redirect: 'error',
  });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

export const GET = forward;
export const POST = forward;
