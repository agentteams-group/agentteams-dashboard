// POST /api/matrix/delete-devices - F7 S4: revoke a Matrix device session.
//
// Deletes the device identified by the client (the browser's own
// device_id, persisted from login). Deleting the device invalidates its
// access token server-side — the "revoke this device" button in the
// client settings. The caller authenticates with the device's own access
// token (Authorization header, the same convention as the other
// /api/matrix/* proxy routes).
//
// allowPrivateNetwork note (review): the operator MUST configure
// MATRIX_HOMESERVER_ALLOWLIST for stateless deployments — validation runs in
// requireAllowlist mode so device-revoke requests only ever reach an
// operator-approved host; unset list → the request is rejected outright.
import { NextRequest, NextResponse } from 'next/server';
import {
  HomeserverValidationError,
  validateHomeserverUrl,
} from '@/lib/homeserver-allowlist';
import { $t } from '@/lib/i18n';

function getAccessToken(request: NextRequest): string {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader) return '';
  const [scheme, token] = authHeader.split(' ');
  return scheme?.toLowerCase() === 'bearer' ? token || '' : '';
}

export async function POST(request: NextRequest) {
  const accessToken = getAccessToken(request);
  if (!accessToken) {
    return NextResponse.json(
      { error: $t('app.api.matrix.delete-devices.route.POST.2') },
      { status: 401 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: $t('app.api.matrix.delete-devices.route.POST.3') }, { status: 400 });
  }
  const { homeserver, deviceId } = body as { homeserver?: string; deviceId?: string };
  if (!homeserver || !deviceId) {
    return NextResponse.json(
      { error: $t('app.api.matrix.delete-devices.route.POST.4') },
      { status: 400 },
    );
  }

  // Stateless hard requirement (review): same as static-login — an explicit
  // operator allowlist is mandatory; the access token must only reach an
  // approved host.
  if (!process.env.MATRIX_HOMESERVER_ALLOWLIST?.trim()) {
    return NextResponse.json(
      {
        error:
          $t('app.api.matrix.delete-devices.route.POST.1'),
        reason: 'allowlist-not-configured',
      },
      { status: 403 },
    );
  }

  let parsed: URL;
  try {
    parsed = validateHomeserverUrl(homeserver, { requireAllowlist: true });
  } catch (err) {
    if (err instanceof HomeserverValidationError) {
      return NextResponse.json({ error: err.message, reason: err.reason }, { status: 403 });
    }
    return NextResponse.json({ error: $t('app.api.matrix.delete-devices.route.POST.5') }, { status: 400 });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    // Spec endpoint: DELETE /_matrix/client/v3/devices/{deviceId} (single-device deletion).
    // POST /_matrix/client/v3/delete_devices is a bulk endpoint requiring UIA and does not accept
    // the DELETE method — the old path only 404s on spec-compliant homeservers (including embedded Tuwunel).
    const res = await fetch(
      `${parsed.origin}/_matrix/client/v3/devices/${encodeURIComponent(deviceId)}`,
      {
        method: 'DELETE',
        signal: controller.signal,
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json(
        { error: data.error || data.errmsg || $t('app.api.matrix.delete-devices.route.POST.6'), code: data.errcode },
        { status: res.status },
      );
    }
    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : $t('app.api.matrix.delete-devices.route.POST.7');
    return NextResponse.json({ error: message, reason: 'unreachable' }, { status: 502 });
  } finally {
    clearTimeout(timeout);
  }
}
