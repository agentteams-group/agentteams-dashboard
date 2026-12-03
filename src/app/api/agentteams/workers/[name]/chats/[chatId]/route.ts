import { NextRequest, NextResponse } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../../../../proxy-helper';
import { isValidNameSegment } from '@/lib/skill-package';
import { $t } from '@/lib/i18n';

// C worker session details (agent context, read-only) — upstream #1295, issue #1293.
// - response = ChatHistory{messages: list[Message], status}; Message content
//   blocks may include tool calls/results (the frontend must label them "Agent context", distinct from actually sent room messages)
// - chat_id charset validation has the same value as upstream chatIDPattern (full uuid4 match + blocks path injection);
//   upstream forbids any query on the detail endpoint — this layer does not pass search through (fail-closed)
// - 404 = unknown worker / unknown chat / outside the L2 room boundary (W8 uniformly unprobeable) / old Controller
// - read-only endpoint, no audit

const CHAT_ID_RE = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

const pathFor = (name: string, chatId: string) =>
  `/api/v1/workers/${encodeURIComponent(name)}/chats/${encodeURIComponent(chatId)}`;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string; chatId: string }> },
) {
  const { name, chatId } = await params;
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.chats.chatId.route.GET.1') }, { status: 400 });
  }
  if (!chatId || !CHAT_ID_RE.test(chatId)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.chats.chatId.route.GET.2') }, { status: 400 });
  }
  const controllerUrl = getControllerUrl(request);
  return proxyToAgentTeams(request, controllerUrl, pathFor(name, chatId), {
    forwardBody: false,
    method: 'GET',
  });
}
