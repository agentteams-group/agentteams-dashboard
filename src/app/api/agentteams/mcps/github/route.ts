import { constants, generateKeyPairSync, privateDecrypt } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireHigressConsoleAccess } from '@/app/api/higress/access';
import { callControllerAsset } from '@/app/api/higress/controller-helper';
import { isRecord } from '@/app/api/higress/helpers';
import { developmentSquadNameError, developmentSquadRepositorySlug } from '@/lib/development-squad-repository';
import { emptyMcpConnection } from '@/lib/mcp-management';
import { $t } from '@/lib/i18n';

let keys: ReturnType<typeof generateKeys> | undefined;

function generateKeys() {
  return generateKeyPairSync('rsa', { modulusLength: 2048 });
}

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET(request: NextRequest) {
  const denied = await requireHigressConsoleAccess(request);
  if (denied) return denied;
  keys ??= generateKeys();
  return NextResponse.json({ publicKey: keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64') },
    { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: NextRequest) {
  const denied = await requireHigressConsoleAccess(request);
  if (denied) return denied;
  const body: unknown = await request.json().catch(() => null);
  if (!isRecord(body) || typeof body.team !== 'string' || developmentSquadNameError(body.team)
      || typeof body.repository !== 'string' || typeof body.encryptedToken !== 'string'
      || !/^[A-Za-z0-9+/]{342}==$/.test(body.encryptedToken)) {
    return error($t('app.api.agentteams.mcps.github.route.POST.1'), 400);
  }
  const repository = developmentSquadRepositorySlug(body.repository);
  if (!repository) return error($t('app.api.agentteams.mcps.github.route.POST.2'), 400);
  let token: string;
  try {
    keys ??= generateKeys();
    token = privateDecrypt({ key: keys.privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
      Buffer.from(body.encryptedToken, 'base64')).toString('utf8');
  } catch {
    return error($t('app.api.agentteams.mcps.github.route.POST.3'), 400);
  }
  if (!/^[A-Za-z0-9_-]{1,160}$/.test(token)) return error($t('app.api.agentteams.mcps.github.route.POST.4'), 400);

  const name = `github-${body.team}`;
  try {
    const upstream = await fetch(`https://api.github.com/repos/${repository}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    if (upstream.status === 401) return error($t('app.api.agentteams.mcps.github.route.POST.5'), 400);
    if ([403, 404].includes(upstream.status)) return error($t('app.api.agentteams.mcps.github.route.POST.6'), 400);
    if (!upstream.ok) return error($t('app.api.agentteams.mcps.github.route.POST.7'), 502);

    const saved = await callControllerAsset(request, 'mcps', { action: 'save', input: {
      name, description: $t('app.api.agentteams.mcps.github.route.POST.8', repository),
      connection: { ...emptyMcpConnection(), backendUrl: 'https://api.githubcopilot.com/mcp/',
        auth: { type: 'bearer', secret: token },
        headers: [{ name: 'X-MCP-Toolsets', value: 'repos,issues,pull_requests' }] },
    } });
    if (!saved?.response.ok) return error($t('app.api.agentteams.mcps.github.route.POST.9'), 502);

    for (const delay of [0, 2000, 5000]) {
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      const probe = await callControllerAsset(request, 'mcps', { action: 'verify', name });
      if (probe?.response.ok && isRecord(probe.body) && probe.body.success === true) return NextResponse.json({ name });
      if (!probe?.response.ok) break;
    }
    return error($t('app.api.agentteams.mcps.github.route.POST.10'), 502);
  } catch {
    return error($t('app.api.agentteams.mcps.github.route.POST.11'), 502);
  }
}
