// GET /api/matrix/search - full-text search of room content (proposal v3 B-1)
//
// Goes through a server proxy instead of the browser hitting the homeserver directly, same convention as other matrix routes:
// homeserver allowlist validation (SEC-05) and audit stay server-side, the Bearer token is only taken from the
// Authorization header, and tokens via query are never accepted.
// The filter JSON is assembled here; the client passes only the four allowlisted params search_term / room_id / limit / next_batch
// (next_batch for paging, passed through upstream as-is),
// to prevent the ops UI from being fed arbitrary filters hitting upstream. No room_id means no room restriction.
import { NextRequest, NextResponse } from 'next/server';
import { getMatrixHomeserver, getAccessToken, proxyToMatrix } from '../proxy-helper';
import { buildRoomSearchFilter, buildSearchProxyPath } from '@/lib/matrix-search';
import { $t } from '@/lib/i18n';

const MAX_TERM_LENGTH = 256;

export async function GET(request: NextRequest) {
  try {
    const homeserver = getMatrixHomeserver(request);
    const accessToken = getAccessToken(request);

    const roomId = request.nextUrl.searchParams.get('room_id') || null;
    const term = (request.nextUrl.searchParams.get('search_term') || '').slice(0, MAX_TERM_LENGTH);
    const nextBatch = request.nextUrl.searchParams.get('next_batch') || undefined;
    const limitParam = Number(request.nextUrl.searchParams.get('limit') || '50');
    const limit = Number.isFinite(limitParam) ? limitParam : 50;

    // search_term required; room_id optional: without it this is a cross-room search (command palette message entity).
    if (!term.trim()) {
      return NextResponse.json(
        { errcode: 'M_MISSING_PARAM', error: $t('app.api.matrix.search.route.GET.1') },
        { status: 400 },
      );
    }

    const path = buildSearchProxyPath(buildRoomSearchFilter(roomId, term, limit), nextBatch);
    return await proxyToMatrix(request, homeserver, path, accessToken, {
      method: 'GET',
      forwardBody: false,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : $t('app.api.matrix.search.route.GET.2');
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
