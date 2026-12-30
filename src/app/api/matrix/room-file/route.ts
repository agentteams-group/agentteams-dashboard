import { NextRequest, NextResponse } from 'next/server';
import { getDefaultControllerUrl } from '../../agentteams/proxy-helper';
import { validRoomRef } from '@/lib/room-file';

// Pin the upstream. Never forward the Matrix bearer to a browser-supplied host.
async function forward(request: NextRequest) {
  const token = request.headers.get('authorization');
  if (!token?.startsWith('Bearer ')) return NextResponse.json({ error: '请登录 Matrix' }, { status: 401 });
  const query = request.nextUrl.searchParams;
  const read = request.method === 'GET';
  const ref = query.get('ref');
  const room = query.get('room');
  if (read ? !validRoomRef(ref) : !room?.startsWith('!')) return new Response(null, { status: 400 });
  const url = new URL(getDefaultControllerUrl().replace(/\/$/, '') + '/api/v1/room-files' + (read ? '/' + ref : ''));
  if (!read && room) {
    url.searchParams.set('room', room);
    if (query.get('copy') === '1') url.searchParams.set('copy', '1');
  }
  const headers = new Headers({ authorization: token });
  const size = request.headers.get('content-length');
  if (!read && size) headers.set('content-length', size);
  try {
    const init: RequestInit & { duplex: 'half' } = {
      method: request.method, headers, redirect: 'error', cache: 'no-store', signal: request.signal,
      body: read ? undefined : request.body, duplex: 'half',
    };
    const res = await fetch(url, init);
    const output = new Headers({ 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
    if (read && res.ok) {
      output.set('content-type', 'application/octet-stream');
      output.set('content-disposition', 'attachment');
      const length = res.headers.get('content-length');
      if (length) output.set('content-length', length);
    } else output.set('content-type', 'application/json');
    return new Response(res.body, { status: res.status, headers: output });
  } catch {
    return NextResponse.json({ error: '会话文件服务暂不可用' }, { status: 502 });
  }
}
export const POST = forward;
export const GET = forward;
