import { NextRequest } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../../../proxy-helper';

export const dynamic = 'force-dynamic';

// GET/PUT /api/agentteams/projects/{id}/meta
//
// Proxies the controller's project meta.json endpoint (project_handler.go):
//   GET 200 = raw meta.json (not reordered) + ETag response header (passed through to the browser)
//   PUT requires If-Match (missing → 428; mismatch → 409 {"code":"conflict"}),
//       200 → ETag of the new content
// 405 (route not deployed on old Controller) / 404 / 409 all pass through as is; the frontend uses them to hide
// the entry or notify of a conflict.

const pathFor = (id: string) => `/api/v1/projects/${encodeURIComponent(id)}/meta`;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return proxyToAgentTeams(request, getControllerUrl(request), pathFor(id), {
    forwardBody: false,
    // ETag is the editor's concurrent-write baseline (If-Match) and must reach the browser unchanged.
    passthroughHeaders: ['etag'],
  });
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return proxyToAgentTeams(request, getControllerUrl(request), pathFor(id), {
    method: 'PUT',
    ifMatch: request.headers.get('if-match'),
    passthroughHeaders: ['etag'],
  });
}
