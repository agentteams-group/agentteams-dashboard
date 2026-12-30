import { NextRequest, NextResponse } from 'next/server';
import { readServerIdentity } from '@/lib/server-auth';
import { getControllerUrl, proxyToAgentTeams } from '../../proxy-helper';

async function forward(request: NextRequest, method: 'GET' | 'PUT') {
  const actor = readServerIdentity(request);
  if (!actor || actor.level < 3) return NextResponse.json({ error: '需要管理员权限' }, { status: actor ? 403 : 401 });
  const response = await proxyToAgentTeams(request, getControllerUrl(request), '/api/v1/files/policy', {
    method, forwardBody: method === 'PUT',
  });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
export function GET(request: NextRequest) { return forward(request, 'GET'); }
export function PUT(request: NextRequest) { return forward(request, 'PUT'); }
