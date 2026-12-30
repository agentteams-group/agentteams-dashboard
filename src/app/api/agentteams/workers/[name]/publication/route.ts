import { NextRequest, NextResponse } from 'next/server';
import { readServerIdentity } from '@/lib/server-auth';
import { getControllerUrl, proxyToAgentTeams } from '../../../proxy-helper';

async function publication(request: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const identity = readServerIdentity(request);
  if (identity?.level !== 3) return NextResponse.json({ error: '仅管理员可管理 API' }, { status: identity ? 403 : 401 });
  const { name } = await params;
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(name) || request.nextUrl.search) {
    return NextResponse.json({ error: '请求无效' }, { status: 400 });
  }
  if (request.method === 'POST' && request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    return NextResponse.json({ error: '请使用 JSON' }, { status: 415 });
  }
  const result = await proxyToAgentTeams(request, getControllerUrl(request),
    `/api/v1/workers/${name}/publication`, { method: request.method, timeoutMs: 30000 });
  result.headers.set('Cache-Control', 'no-store');
  return result;
}

export { publication as GET, publication as POST };
