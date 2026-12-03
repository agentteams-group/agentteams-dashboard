import { NextRequest, NextResponse } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../../../../agentteams/proxy-helper';
import { $t } from '@/lib/i18n';

export async function POST(request: NextRequest, { params }: { params: Promise<{ roomId: string }> }) {
  try {
    const controller = getControllerUrl(request);
    const { roomId } = await params;
    return proxyToAgentTeams(request, controller, `/api/v1/task-rooms/${encodeURIComponent(roomId)}/unarchive`, { method: 'POST', forwardBody: false });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : $t('app.api.matrix.rooms.roomId.unarchive.route.POST.1') }, { status: 400 });
  }
}
