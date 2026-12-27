import { NextRequest, NextResponse } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../../../proxy-helper';
import { readServerIdentity } from '@/lib/server-auth';
import { isValidNameSegment } from '@/lib/skill-package';
import { subscriptionProvider } from '@/lib/native-subscriptions';

export async function GET(request: NextRequest, { params }: { params: Promise<{ provider: string; name: string }> }) {
  if (!readServerIdentity(request)) return NextResponse.json({}, { status: 401 });
  const { provider, name } = await params;
  if (!subscriptionProvider(provider) || !isValidNameSegment(name)) return NextResponse.json({}, { status: 400 });
  const response = await proxyToAgentTeams(request, getControllerUrl(request),
    '/api/v1/native-status/' + encodeURIComponent(provider) + '/' + encodeURIComponent(name),
    { useChatCredential: true, forwardBody: false, redirect: 'error', timeoutMs: 30000 });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
