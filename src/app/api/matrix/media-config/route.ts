import { NextRequest, NextResponse } from 'next/server';
import { getMatrixHomeserver, getAccessToken, proxyToMatrix } from '../proxy-helper';

export async function GET(request: NextRequest) {
  try {
    const server = getMatrixHomeserver(request);
    const token = getAccessToken(request);
    const config = (path: string) => proxyToMatrix(request, server, path, token, { forwardBody: false, timeout: 3000 });
    let response = await config('/_matrix/client/v1/media/config');
    if (response.status === 404) response = await config('/_matrix/media/v3/config');
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch {
    return NextResponse.json({ error: '无法读取聊天附件限制' }, { status: 400 });
  }
}
