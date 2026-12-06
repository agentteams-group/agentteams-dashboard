import { NextRequest, NextResponse } from 'next/server';
import { getSessionFromRequest } from '@/lib/dashboard-session';
import { getControllerUrl, proxyToAgentTeams } from '../../proxy-helper';
import { $t } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

async function adminPassword(request: NextRequest) {
  const session = getSessionFromRequest(request);
  if (!session || session.level !== 3) {
    return NextResponse.json({ error: $t('app.api.agentteams.admin.password.route.adminPassword.1') }, { status: 403 });
  }
  const site = request.headers.get('sec-fetch-site');
  if (request.nextUrl.search || site === 'cross-site' || site === 'same-site') {
    return NextResponse.json({ error: $t('app.api.agentteams.admin.password.route.adminPassword.2') }, { status: 400 });
  }
  const response = await proxyToAgentTeams(request, getControllerUrl(request), '/api/v1/admin/password', {
    forwardBody: request.method === 'POST',
    timeoutMs: request.method === 'POST' ? 55000 : undefined,
    redirect: 'manual',
  });
  response.headers.set('cache-control', 'no-store');
  return response;
}

export const GET = adminPassword;
export const POST = adminPassword;
