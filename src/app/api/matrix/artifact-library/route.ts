import { NextRequest, NextResponse } from 'next/server';
import { getMatrixHomeserver, getAccessToken, proxyToMatrix } from '../proxy-helper';

async function library(request: NextRequest) {
  const user = request.nextUrl.searchParams.get('userId');
  const scope = request.nextUrl.searchParams.get('scope');
  if (!user?.startsWith('@') || !scope || !/^[0-9a-f]{64}$/.test(scope)) {
    return NextResponse.json({ error: 'Invalid library target' }, { status: 400 });
  }
  try {
    const path =
      '/_matrix/client/v3/user/' +
      encodeURIComponent(user) +
      '/account_data/org.agentteams.artifacts.v1.' +
      scope;
    return await proxyToMatrix(request, getMatrixHomeserver(request), path, getAccessToken(request));
  } catch {
    return NextResponse.json({ error: 'Library unavailable' }, { status: 400 });
  }
}
export { library as GET, library as PUT };
