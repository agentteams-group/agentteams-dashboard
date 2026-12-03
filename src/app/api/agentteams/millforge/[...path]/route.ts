import { NextRequest, NextResponse } from 'next/server';
import { enforceLevelOnlyRbac } from '@/lib/server-auth';
import { $t } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

// /api/agentteams/millforge/{...path}
//
// Fixed path allowlist forwarding for the Millforge (千锻) compile/inject domain (no generic reverse proxy):
// source（GET/PUT）、import、packs、packs/{pack}/file、compile、
// inject、inject/preflight、rollback、prompt、parse-team-json、injections。
//
// Backend ownership (2026-11-08, fixing dashboard 404/405):
// - The compile/inject core domain is **not in the Controller**; it exists only in the workbench plugin connector
//   (agentteams_connector/millforge_api.py, mounted on the QwenPaw host at
//   /api/agentteams-proxy/millforge/*) → this layer forwards per AGENTTEAMS_MILLFORGE_URL
//   to `<connector>/api/agentteams-proxy/millforge/{rest}`.
// - Module update surfaces (millforge/index, teams/{team}/modules, install) are still
//   Controller routes, each with its own route file, not through this layer.
// Connector unreachable → 503 (not disguised as 404/405); upstream 404/405 passed to the UI as is.
//
// Read endpoints keep short timeouts; import/compile/inject are long jobs (clone 90s, compiler
// 120s, per-Worker injection), so the upstream timeout is relaxed to the same order as the plugin frontend.
// Write endpoints (source PUT / import / inject / rollback) first pass the server-side level gate
// (update = L1), consistent with the defense in depth for team module installation.

interface Rule {
  forwardBody: boolean;
  timeoutMs?: number;
  /** Write operations (source PUT / import / inject / rollback). */
  mutates?: boolean;
}

const READ_TIMEOUT_MS = 30_000;
const LONG_TIMEOUT_MS = 300_000;
const COMPILE_TIMEOUT_MS = 180_000;
const ACTION_TIMEOUT_MS = 60_000;

/** Default workbench plugin connector address (docker side reaches the host QwenPaw via host-gateway). */
const DEFAULT_CONNECTOR_URL = 'http://host.docker.internal:8088';
/** Server-side identity on the connector side, for plugin audit attribution (no credentials forwarded). */
const IDENTITY_HEADERS = ['x-agentteams-user', 'x-agentteams-user-level'];

/** Connector base URL: env first, trailing slash normalized. */
function getConnectorUrl(): string {
  const configured = process.env.AGENTTEAMS_MILLFORGE_URL?.trim();
  return (configured || DEFAULT_CONNECTOR_URL).replace(/\/+$/, '');
}

/** rest segment → endpoint rule; unlisted combinations are always 400. */
function resolveRule(method: string, rest: string[]): Rule | null {
  if (rest.length === 0) return null;
  const [head, second, third] = rest;
  if (rest.length === 1) {
    if (head === 'source') {
      if (method === 'GET') return { forwardBody: false, timeoutMs: READ_TIMEOUT_MS };
      if (method === 'PUT') return { forwardBody: true, timeoutMs: READ_TIMEOUT_MS, mutates: true };
      return null;
    }
    if (head === 'packs' && method === 'GET') return { forwardBody: false, timeoutMs: READ_TIMEOUT_MS };
    if (head === 'injections' && method === 'GET') return { forwardBody: false, timeoutMs: READ_TIMEOUT_MS };
    if (head === 'import' && method === 'POST') return { forwardBody: true, timeoutMs: LONG_TIMEOUT_MS, mutates: true };
    if (head === 'compile' && method === 'POST') return { forwardBody: true, timeoutMs: COMPILE_TIMEOUT_MS };
    if (head === 'inject' && method === 'POST') return { forwardBody: true, timeoutMs: LONG_TIMEOUT_MS, mutates: true };
    if (head === 'rollback' && method === 'POST') return { forwardBody: true, timeoutMs: ACTION_TIMEOUT_MS, mutates: true };
    if (head === 'prompt' && method === 'POST') return { forwardBody: true, timeoutMs: ACTION_TIMEOUT_MS };
    if (head === 'parse-team-json' && method === 'POST') return { forwardBody: true, timeoutMs: ACTION_TIMEOUT_MS };
    return null;
  }
  if (rest.length === 2 && head === 'inject' && second === 'preflight' && method === 'POST') {
    return { forwardBody: true, timeoutMs: ACTION_TIMEOUT_MS };
  }
  if (rest.length === 3 && head === 'packs' && third === 'file' && method === 'GET') {
    return { forwardBody: false, timeoutMs: READ_TIMEOUT_MS };
  }
  return null;
}

/** pack name = repository slug; other segments allow only a literal allowlist (no path traversal). */
const PACK_RE = /^(?!\.+$)[A-Za-z0-9._-]+$/;

function forwardQuery(request: NextRequest): string {
  const forwarded = new URLSearchParams();
  for (const [key, value] of request.nextUrl.searchParams.entries()) {
    if (key === 'controllerUrl') continue; // internal override, not proxied
    forwarded.append(key, value);
  }
  const qs = forwarded.toString();
  return qs ? `?${qs}` : '';
}

async function forwardToConnector(
  request: NextRequest,
  rest: string[],
  method: string,
  rule: Rule,
) {
  const timeoutMs = rule.timeoutMs ?? READ_TIMEOUT_MS;
  const url = new URL(
    `/api/agentteams-proxy/millforge/${rest.map(encodeURIComponent).join('/')}${forwardQuery(request)}`,
    getConnectorUrl(),
  );

  const headers: Record<string, string> = {};
  let body: string | undefined;
  if (rule.forwardBody && ['POST', 'PUT', 'PATCH'].includes(method)) {
    try {
      body = await request.text();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : $t('app.api.agentteams.millforge.path.route.forwardToConnector.1');
      return NextResponse.json({ error: message }, { status: 502 });
    }
    headers['content-type'] = 'application/json';
  }
  for (const name of IDENTITY_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers[name] = value;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url.toString(), {
      method,
      headers,
      body,
      signal: controller.signal,
      cache: 'no-store',
    });
    clearTimeout(timer);
    // Upstream 404/405 and other error statuses go to the UI as is (each panel degrades itself), no rewriting here.
    if (res.status === 204) return new NextResponse(null, { status: 204 });
    const data = await res.arrayBuffer();
    const responseHeaders = new Headers();
    const contentType = res.headers.get('content-type');
    if (contentType) responseHeaders.set('content-type', contentType);
    responseHeaders.set('cache-control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    responseHeaders.set('pragma', 'no-cache');
    responseHeaders.set('expires', '0');
    return new NextResponse(data, { status: res.status, headers: responseHeaders });
  } catch (err: unknown) {
    clearTimeout(timer);
    const detail =
      err instanceof Error && err.name === 'AbortError'
        ? `timeout after ${timeoutMs}ms`
        : err instanceof Error
          ? err.message
          : 'unknown error';
    console.error(
      '[dashboard] millforge connector unreachable',
      JSON.stringify({ url: url.toString(), method, detail }),
    );
    return NextResponse.json(
      {
        error: $t('app.api.agentteams.millforge....path.route.forwardToConnector.1'),
        detail,
      },
      { status: 503 },
    );
  }
}

async function forward(request: NextRequest, rest: string[], method: string) {
  const rule = resolveRule(method, rest);
  if (!rule) {
    return NextResponse.json({ error: $t('app.api.agentteams.millforge....path.route.forward.1') }, { status: 400 });
  }
  if (rest.length >= 2 && rest[0] === 'packs' && !PACK_RE.test(rest[1])) {
    return NextResponse.json({ error: $t('app.api.agentteams.millforge....path.route.forward.2') }, { status: 400 });
  }
  if (rule.mutates) {
    const denied = await enforceLevelOnlyRbac(request, 'update', 'millforge', rest.join('/'));
    if (denied) return denied;
  }
  return forwardToConnector(request, rest, method, rule);
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path = [] } = await params;
  return forward(request, path, 'GET');
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path = [] } = await params;
  return forward(request, path, 'PUT');
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path = [] } = await params;
  return forward(request, path, 'POST');
}
