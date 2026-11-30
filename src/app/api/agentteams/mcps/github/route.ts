import { constants, generateKeyPairSync, privateDecrypt } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireHigressConsoleAccess } from '@/app/api/higress/access';
import { callControllerAsset } from '@/app/api/higress/controller-helper';
import { isRecord } from '@/app/api/higress/helpers';
import { developmentSquadNameError, developmentSquadRepositorySlug } from '@/lib/development-squad-repository';
import { emptyMcpConnection } from '@/lib/mcp-management';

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
    return error('小队、仓库或加密凭证格式无效。', 400);
  }
  const repository = developmentSquadRepositorySlug(body.repository);
  if (!repository) return error('请填写有效的 GitHub 仓库。', 400);
  let token: string;
  try {
    keys ??= generateKeys();
    token = privateDecrypt({ key: keys.privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
      Buffer.from(body.encryptedToken, 'base64')).toString('utf8');
  } catch {
    return error('加密会话已失效，请重新提交 Token。', 400);
  }
  if (!/^[A-Za-z0-9_-]{1,160}$/.test(token)) return error('GitHub Token 格式无效。', 400);

  const name = `github-${body.team}`;
  try {
    const upstream = await fetch(`https://api.github.com/repos/${repository}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    if (upstream.status === 401) return error('GitHub 拒绝了 Token，请确认它有效且未过期。', 400);
    if ([403, 404].includes(upstream.status)) return error('当前 Token 无法访问该仓库，请检查仓库地址和 Token 的仓库授权。', 400);
    if (!upstream.ok) return error('GitHub 仓库验证暂时不可用，请稍后重试。', 502);

    const saved = await callControllerAsset(request, 'mcps', { action: 'save', input: {
      name, description: `研发小队 GitHub · ${repository}`,
      connection: { ...emptyMcpConnection(), backendUrl: 'https://api.githubcopilot.com/mcp/',
        auth: { type: 'bearer', secret: token },
        headers: [{ name: 'X-MCP-Toolsets', value: 'repos,issues,pull_requests' }] },
    } });
    if (!saved?.response.ok) return error('仓库验证通过，但网关保存 GitHub MCP 失败，请检查网关配置后重试。', 502);

    for (const delay of [0, 2000, 5000]) {
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      const probe = await callControllerAsset(request, 'mcps', { action: 'verify', name });
      if (probe?.response.ok && isRecord(probe.body) && probe.body.success === true) return NextResponse.json({ name });
      if (!probe?.response.ok) break;
    }
    return error('GitHub MCP 已登记，工具验证暂未通过，请稍后重试。', 502);
  } catch {
    return error('GitHub 验证或网关连接失败，请检查网络后重试。', 502);
  }
}
