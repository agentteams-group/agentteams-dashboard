import { NextRequest, NextResponse } from 'next/server';
import { getSessionFromRequest } from '@/lib/dashboard-session';
import { getControllerUrl, proxyToAgentTeams } from '../../proxy-helper';

async function certificate(request: NextRequest) {
  if (getSessionFromRequest(request)?.level !== 3) {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 });
  }
  const post = request.method === 'POST';
  const origin = request.headers.get('origin') ?? '';
  const trusted = origin.startsWith('https://') || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin);
  if (request.nextUrl.search || (post && (!trusted || request.headers.get('sec-fetch-site') !== 'same-origin'))) {
    return NextResponse.json({ error: '请从本机或 HTTPS 打开当前工作区' }, { status: 400 });
  }
  const response = await proxyToAgentTeams(request, getControllerUrl(request), '/api/v1/admin/entry-tls', {
    forwardBody: post, redirect: 'manual',
  });
  response.headers.set('cache-control', 'no-store');
  return response;
}

export const GET = certificate;
export const POST = certificate;
