import { NextRequest, NextResponse } from 'next/server';
import { fetchAgentSpec } from '@/lib/agentspec-fetcher';
import { $t } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const name = request.nextUrl.searchParams.get('name');
  const version = request.nextUrl.searchParams.get('version');

  if (!name || !version) {
    return NextResponse.json({ error: $t('app.api.agentteams.agentspecs.nacos.detail.route.GET.1') }, { status: 400 });
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.agentspecs.nacos.detail.route.GET.2') }, { status: 400 });
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(version)) {
    return NextResponse.json({ error: $t('app.api.agentteams.agentspecs.nacos.detail.route.GET.3') }, { status: 400 });
  }

  const result = await fetchAgentSpec(name, version);
  if (!result.ok || !result.mapping) {
    return NextResponse.json({ error: result.error ?? $t('app.api.agentteams.agentspecs.nacos.detail.route.GET.4') }, { status: 502 });
  }

  return NextResponse.json(result.mapping);
}
