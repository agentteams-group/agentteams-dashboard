import { NextRequest } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../../../../../proxy-helper';

export const dynamic = 'force-dynamic';

// POST /api/agentteams/humans/{name}/trash/{id}/restore[?overwrite=1]
//
// Trash restore (human_files_handler.go restoreTrash). Target path already exists → 409;
// admin may overwrite-restore with ?overwrite=1. Permission is finally decided by the Controller.
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ name: string; id: string }> },
) {
  const { name, id } = await params;
  const forwarded = new URLSearchParams();
  for (const [key, value] of request.nextUrl.searchParams.entries()) {
    if (key !== 'controllerUrl') forwarded.append(key, value);
  }
  const qs = forwarded.toString();
  const upstream = `/api/v1/humans/${encodeURIComponent(name)}/trash/${encodeURIComponent(id)}/restore${
    qs ? `?${qs}` : ''
  }`;
  return proxyToAgentTeams(request, getControllerUrl(request), upstream, {
    method: 'POST',
    forwardBody: false,
  });
}
