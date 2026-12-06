// GET /api/matrix/rooms/[roomId]/state - Get room state
import { NextRequest, NextResponse } from 'next/server';
import { getMatrixHomeserver, getAccessToken, proxyToMatrix } from '../../../proxy-helper';
import { $t } from '@/lib/i18n';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ roomId: string }> }
) {
  try {
    const { roomId } = await params;
    const homeserver = getMatrixHomeserver(request);
    const accessToken = getAccessToken(request);

    const encodedRoomId = encodeURIComponent(roomId);
    const path = `/_matrix/client/v3/rooms/${encodedRoomId}/state`;

    return await proxyToMatrix(request, homeserver, path, accessToken, {
      method: 'GET',
      forwardBody: false,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : $t('app.api.matrix.rooms.roomId.state.route.GET.1');
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
