import type { NextRequest } from 'next/server';

// Native clients already have a Matrix login. Use only the listed resource
// endpoints, never service configuration or a caller-selected verifier.
export function resourceBearer(request: NextRequest) {
  const path = request.nextUrl.pathname.replace(/\/$/, '');
  const allowed = path === '/api/agentteams/collaboration-files' || path === '/api/agentteams/speech'
    ? ['GET','POST']
    : path === '/api/agentteams/avatars/presets' || /^\/api\/agentteams\/avatars\/agent\/[^/]+$/.test(path)
      ? ['GET']
      : /^\/api\/agentteams\/avatars\/human\/[^/]+$/.test(path) ? ['GET','PUT'] : [];
  if (!allowed.includes(request.method) || request.nextUrl.searchParams.has('controllerUrl')) return;
  return /^Bearer (\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
}

export async function resourceIdentity(controller: string, token: string) {
  const response = await fetch(controller + '/api/v1/me', {
    headers: { Authorization: 'Bearer ' + token },
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000),
  });
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new Error('Identity service unavailable');
  const { name, permissionLevel } = await response.json();
  if (typeof name !== 'string' || !name || ![1,2,3].includes(permissionLevel)) return null;
  return { name, level: 4 - permissionLevel };
}
