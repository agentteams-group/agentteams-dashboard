// Shared proxy helper for Matrix Client-Server API routes
import { NextRequest, NextResponse } from 'next/server';
import {
  HomeserverValidationError,
  validateHomeserverUrl,
} from '@/lib/homeserver-allowlist';
import { backendAuthHeader } from '@/lib/backend-config';
import { $t } from '@/lib/i18n';

const TIMEOUT_MS = 30000; // Matrix sync can take longer

export function getMatrixHomeserver(request: NextRequest): string {
  const url = request.nextUrl.searchParams.get('homeserver');
  if (!url) {
    throw new Error($t('app.api.matrix.proxy-helper.getMatrixHomeserver.1'));
  }
  try {
    // SEC-05: these routes forward the user's Authorization Bearer token to the
    // homeserver — the allowlist must be enforced (the built-in default list covers the embedded deployment's
    // localhost / agentteams-controller / matrix-local.agentteams.io），
    // to avoid relaying the token to any public host not approved by operations.
    validateHomeserverUrl(url, { requireAllowlist: true });
  } catch (err) {
    if (err instanceof HomeserverValidationError) {
      throw err;
    }
    throw new Error($t('app.api.matrix.proxy-helper.getMatrixHomeserver.2'));
  }
  return url;
}

export function getAccessToken(request: NextRequest): string {
  // Authorization header only — never accept tokens via query string, which
  // would leak into access logs, browser history, and referer headers.
  const token = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) {
    throw new Error($t('app.api.matrix.proxy-helper.getAccessToken.1'));
  }
  return token;
}

export async function proxyToMatrix(
  request: NextRequest,
  homeserver: string,
  path: string,
  accessToken: string,
  options: {
    method?: string;
    forwardBody?: boolean;
    timeout?: number;
  } = {}
): Promise<NextResponse> {
  const { method = request.method, forwardBody = true, timeout = TIMEOUT_MS } = options;
  const targetUrl = `${homeserver}${path}`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  try {
    // Per-address override credentials (public gateway Basic / API key door): on a hit of stored credentials for this address,
    // replace Authorization entirely (the plugin's headers_with_auth semantics). Credentials go only into request headers.
    const perAddressAuth = backendAuthHeader('matrix', homeserver).Authorization;
    const fetchOptions: RequestInit = {
      method,
      signal: controller.signal,
      headers: {
        'Authorization': perAddressAuth ?? `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      } as Record<string, string>,
    };

    if (forwardBody && ['POST', 'PUT', 'PATCH'].includes(method)) {
      fetchOptions.body = await request.text();
    }

    const res = await fetch(targetUrl, fetchOptions);
    clearTimeout(timeoutId);

    if (res.status === 204) {
      return new NextResponse(null, { status: 204 });
    }

    const data = await res.arrayBuffer();
    const responseHeaders = new Headers();
    const resCT = res.headers.get('content-type');
    if (resCT) responseHeaders.set('content-type', resCT);

    return new NextResponse(data, {
      status: res.status,
      headers: responseHeaders,
    });
  } catch (err: unknown) {
    clearTimeout(timeoutId);
    const message = err instanceof Error && err.name === 'AbortError'
      ? $t('app.api.matrix.proxy-helper.proxyToMatrix.1')
      : err instanceof Error
        ? err.message
        : $t('app.api.matrix.proxy-helper.proxyToMatrix.2');
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
