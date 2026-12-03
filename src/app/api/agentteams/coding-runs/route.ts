import { NextRequest } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../proxy-helper';

// Coding execution record list (#146 gap 2, read-only): GET passes through upstream
// `GET /api/v1/coding-runs`. The response is [{task_id, run, team?}], already filtered upstream by
// the storage prefixes readable by the caller (L1 all / L2 own team) — filtering is server side, not repeated by the frontend.
// Read-only endpoint, no audit (consistent with the chats / checkpoints precedent). 404 / empty array = old Controller
// or no readable records → frontend placeholder/empty state, no error.

export async function GET(request: NextRequest) {
  const controllerUrl = getControllerUrl(request);
  return proxyToAgentTeams(request, controllerUrl, '/api/v1/coding-runs', {
    forwardBody: false,
    method: 'GET',
  });
}
