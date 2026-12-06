import { NextRequest } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../proxy-helper';

export const dynamic = 'force-dynamic';

// GET /api/agentteams/model-access-tables → controller GET /api/v1/model-access-tables
// Shared model authorization table list. 404 = old Controller lacks this capability (frontend hides the table selector).
export async function GET(request: NextRequest) {
  return proxyToAgentTeams(
    request,
    getControllerUrl(request),
    '/api/v1/model-access-tables',
    { forwardBody: false, method: 'GET' },
  );
}
