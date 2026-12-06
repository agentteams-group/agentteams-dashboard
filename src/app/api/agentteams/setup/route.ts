import { NextRequest, NextResponse } from 'next/server';
import { $t } from '@/lib/i18n';
import { getControllerUrl, proxyToAgentTeams } from '../proxy-helper';

// POST /api/agentteams/setup - Persist first-boot setup (LLM API key etc.) and apply it.
export async function POST(request: NextRequest) {
  const controllerUrl = getControllerUrl(request);

  const res = await proxyToAgentTeams(request, controllerUrl, '/api/v1/setup', {
    method: 'POST',
    forwardBody: true,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => $t('app.api.agentteams.setup.route.POST.1'));
    return NextResponse.json({ error: text }, { status: res.status });
  }

  const data = await res.json().catch(() => ({ success: true }));
  return NextResponse.json(data);
}
