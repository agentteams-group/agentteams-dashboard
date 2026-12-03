import { NextRequest } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../../../proxy-helper';

export const dynamic = 'force-dynamic';

// GET/PUT /api/agentteams/tasks/{id}/meta
//
// Proxies the controller's task meta endpoint (task_meta_commit.go), same
// contract as the project endpoint:
//   GET 200 = raw meta.json (not reordered) + ETag
//   PUT requires If-Match (missing → 428; mismatch → 409 {"code":"conflict"})
//   ?team=<team> disambiguation: 409 when the same task id exists in multiple teams
//   {"code":"ambiguous_task"}, retry with ?team=.
// 405 (old Controller not deployed) / 404 / 409 pass through as is.

const pathFor = (id: string) => `/api/v1/tasks/${encodeURIComponent(id)}/meta`;

/** Pass through query params such as ?team= (disambiguation key), skipping the internal controllerUrl override. */
function forwardedQuery(request: NextRequest): string {
  const forwarded = new URLSearchParams();
  for (const [key, value] of request.nextUrl.searchParams.entries()) {
    if (key === 'controllerUrl') continue;
    forwarded.append(key, value);
  }
  const qs = forwarded.toString();
  return qs ? `?${qs}` : '';
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return proxyToAgentTeams(
    request,
    getControllerUrl(request),
    `${pathFor(id)}${forwardedQuery(request)}`,
    {
      forwardBody: false,
      // ETag is the editor's concurrent-write baseline (If-Match).
      passthroughHeaders: ['etag'],
    },
  );
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return proxyToAgentTeams(
    request,
    getControllerUrl(request),
    `${pathFor(id)}${forwardedQuery(request)}`,
    {
      method: 'PUT',
      ifMatch: request.headers.get('if-match'),
      passthroughHeaders: ['etag'],
    },
  );
}
