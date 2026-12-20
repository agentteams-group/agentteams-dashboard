import { NextRequest, NextResponse } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../../proxy-helper';
import { readServerIdentity } from '@/lib/server-auth';

export async function POST(request: NextRequest) {
  if (!readServerIdentity(request)) return NextResponse.json({ error: '请先登录' }, { status: 401 });
  return proxyToAgentTeams(request, getControllerUrl(request), '/api/v1/navigation/resolve', {
    useChatCredential: true, forwardBody: true, redirect: 'error', timeoutMs: 18000,
  });
}
