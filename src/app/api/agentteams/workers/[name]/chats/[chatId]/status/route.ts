import { NextRequest, NextResponse } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../../../../../proxy-helper';
import { isValidNameSegment } from '@/lib/skill-package';
import { $t } from '@/lib/i18n';

// C worker session status: upstream #1295, issue #1293.
// - response = {status: "idle"|"running"}, always 200 (only checks task_tracker,
//   returns idle even if the chat does not exist)
// - version gate: the /status route exists only in QwenPaw ≥2.2.1: old runtimes return 404
//   (FastAPI default Not Found), on which the frontend hides the status light (version-agnostic gate, skills precedent)
// - chat_id validation same value as upstream; this layer passes no query through
// - read-only endpoint, no audit

const CHAT_ID_RE = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

const pathFor = (name: string, chatId: string) =>
  `/api/v1/workers/${encodeURIComponent(name)}/chats/${encodeURIComponent(chatId)}/status`;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string; chatId: string }> },
) {
  const { name, chatId } = await params;
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.chats.chatId.status.route.GET.1') }, { status: 400 });
  }
  if (!chatId || !CHAT_ID_RE.test(chatId)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.chats.chatId.status.route.GET.2') }, { status: 400 });
  }
  const controllerUrl = getControllerUrl(request);
  return proxyToAgentTeams(request, controllerUrl, pathFor(name, chatId), {
    forwardBody: false,
    method: 'GET',
  });
}
