import { NextRequest, NextResponse } from 'next/server';
import { readServerIdentity } from '@/lib/server-auth';
import { getControllerUrl, proxyToAgentTeams } from '../../../proxy-helper';
import { $t } from '@/lib/i18n';

export async function POST(request: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const identity = readServerIdentity(request);
  if (!identity) return NextResponse.json({ error: $t('app.api.agentteams.humans.name.reset-password.route.POST.1') }, { status: 401 });
  if (identity.level < 3) return NextResponse.json({ error: $t('app.api.agentteams.humans.name.reset-password.route.POST.2') }, { status: 403 });
  const { name } = await params;
  return proxyToAgentTeams(request, getControllerUrl(request), `/api/v1/humans/${encodeURIComponent(name)}/reset-password`);
}
