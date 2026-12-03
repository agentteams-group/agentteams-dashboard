import { NextRequest, NextResponse } from 'next/server';
import { getAuthToken, getControllerUrl } from '../../../../proxy-helper';
import { backendAuthHeader } from '@/lib/backend-config';
import { getSessionFromRequest } from '@/lib/dashboard-session';
import { isValidNameSegment } from '@/lib/skill-package';
import { isSensitiveFileName } from '@/lib/sensitive-files';
import { enforceServerSideRbac } from '@/lib/server-auth';
import { $t } from '@/lib/i18n';

// Knowledge base v2 (same data plane as the workbench plugin: read-only Controller Docker proxy).
// 9/16 install-verification decision: "build the knowledge base the way the plugin does" — the plugin KB does not depend on the #1208 endpoint and goes through
// the Controller Docker proxy tarball, working out of the box on old Controllers; with the dashboard switched to the same
// data plane, the 404 banner scenario disappears (the dashboard no longer consumes the #1208 endpoint; keeping it upstream has no effect).
//
// Data plane (port of _kb_docker/_kb_workspace from the workbench connector/router.py):
//   GET/HEAD {controller}/docker/v1.41/containers/{agentteams-worker-<name>}/archive?path=...
//   Authorization credential chain (server side, see resolveDockerAuth):
//     per-address controller Basic/Bearer > AGENTTEAMS_AUTH_TOKEN（env/token-file）
//     > dashboard session (controller-token / Matrix token); none at all → 401
//   The Controller Docker proxy always allows GET/HEAD (verified with the plugin); single tar limit 20MB (daemon limit)
//   Workspace probing: candidate paths probed in parallel with HEAD archive (qwenpaw→copaw→top level), 30min cache
//   (the container mount determines the path and it does not actually change; same 5min→30min tuning as the plugin)
//   Sensitive files: lib/sensitive-files (same definition as the plugin's _kb_is_sensitive / file panel)
//
// KB layout (the plugin's four categories; dashboard scope = workers, managers have a separate console entry):
//   Profile = top-level md files / Files = other top-level entries (listed only, not expanded) / Diary = memory/** / Knowledge base = digest/**
//   Expansion (tree?path=) is only allowed for memory/** and digest/** (other top-level directories cannot be expanded — same as the plugin).
//
// Contract (transparent to the frontend, panel shapes unchanged):
//   tree          → { directory, entries:[{kind,name,path,size,modified_at,preview_kind}], has_more, next_cursor }
//   file-metadata → { etag, modified_at, path, preview_kind, size }
//   file-content  → { content, encoding, eof, etag, limit, next_offset, offset } (single chunk ≤1MB, eof always true)

const SUB_WHITELIST: ReadonlySet<string> = new Set(['tree', 'file-metadata', 'file-content']);

const DOCKER_API_VERSION = 'v1.41';
const MAX_TAR_BYTES = 20 * 1024 * 1024; // daemon archive limit (20MB as verified with the plugin)
const MAX_FILE_BYTES = 1024 * 1024; // single-file preview limit
const WS_CACHE_TTL_MS = 30 * 60 * 1000;

interface TarEntry {
  name: string;
  size: number;
  mtime: number;
  isdir: boolean;
}

// Workspace path probe cache (module level; single-instance dashboard, projected token rotation is unrelated to the path).
const wsCache = new Map<string, { ws: string; ts: number }>();

interface TarMember {
  name: string;
  size: number;
  mtime: number;
  typeflag: string; // '0' file / '5' directory / 'x'·'g' pax extension / other
  dataStart: number; // start of the data area (file = off+512)
}

/**
 * Minimal sequential ustar parsing (output of Docker archive; pax extended headers 'x'/'g' are skipped and yield no entries).
 * Docker archive entry semantics (verified on a real machine 9/16 + same as the plugin's _kb_tar_entries):
 *   Directory request = root prefix equal to the basename of the requested path ('default/AGENTS.md') + the root member itself;
 *   File request = a bare filename member. The consumer (listDir) strips the root prefix by uniform detection.
 */
function tarMembers(buf: Buffer): TarMember[] {
  const out: TarMember[] = [];
  for (let off = 0; off + 512 <= buf.length; ) {
    const h = buf.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break; // terminating zero block
    const rawName = h.subarray(0, 100).toString('utf8').split('\0')[0];
    const prefix = h.subarray(345, 500).toString('utf8').split('\0')[0];
    const sizeStr = h.subarray(124, 136).toString('utf8').replace(/\0/g, '').trim();
    const mtimeStr = h.subarray(136, 148).toString('utf8').replace(/\0/g, '').trim();
    const size = parseInt(sizeStr || '0', 8);
    const mtime = parseInt(mtimeStr || '0', 8); // tar mtime field = octal
    const typeflag = String.fromCharCode(h[156] || 0);
    const name = prefix ? `${prefix}/${rawName}` : rawName;
    if (name && typeflag !== 'x' && typeflag !== 'g') {
      out.push({
        name,
        size: Number.isFinite(size) ? size : 0,
        mtime: Number.isFinite(mtime) ? mtime : 0,
        typeflag,
        dataStart: off + 512,
      });
    }
    off += 512 + Math.ceil((Number.isFinite(size) ? size : 0) / 512) * 512;
  }
  return out;
}

function previewKindOf(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'md' || ext === 'markdown') return 'markdown';
  if (ext === 'txt' || ext === 'log') return 'text';
  return 'binary';
}

const iso = (sec: number) => (sec > 0 ? new Date(sec * 1000).toISOString() : '');

// ── Docker proxy credential chain (server side only; credentials go only into request headers, never into logs/responses) ─────────
// Priority (task brief 11/8):
//   1. per-address controller override credentials (public gateway Basic / API key) — on a hit
//      Authorization is replaced entirely, without also adding the SA Bearer (the gateway is the door in front of the service);
//   2. AGENTTEAMS_AUTH_TOKEN (env / token-file, projected SA, re-read on rotation);
//   3. dashboard session credentials (controller-token → its token; matrix → its
//      Matrix token; when the Controller rejects it, 401/403 is passed back as is);
//   4. none at all → 401 "未配置 Controller 服务账号 token".
interface DockerAuth {
  /** Authorization header value (including scheme); undefined = no credentials at all */
  header?: string;
}

async function resolveDockerAuth(request: NextRequest, controllerUrl: string): Promise<DockerAuth> {
  const perAddress = backendAuthHeader('controller', controllerUrl).Authorization;
  if (perAddress) return { header: perAddress };
  const saToken = await getAuthToken();
  if (saToken) return { header: `Bearer ${saToken}` };
  // Neither per-address nor SA — fall back to the dashboard server-side session credentials.
  const session = getSessionFromRequest(request);
  const credential = session?.credential;
  if (credential && credential.kind !== 'sa' && credential.token) {
    return { header: `Bearer ${credential.token}` };
  }
  return {};
}

/** Docker proxy 401/403 → readable message (status code passed through as is, not collapsed into 502). */
function dockerAuthMessage(status: number): string {
  return status === 401
    ? $t('app.api.agentteams.workers.name.workspace-files.sub.handlers.dockerAuthMessage.1')
    : $t('app.api.agentteams.workers.name.workspace-files.sub.handlers.dockerAuthMessage.2');
}

async function dockerProxy(
  controllerUrl: string,
  authHeader: string | undefined,
  path: string,
  head: boolean,
  timeoutMs = 40_000,
): Promise<{ status: number; body: Buffer }> {
  const url = `${controllerUrl.replace(/\/$/, '')}/docker/${DOCKER_API_VERSION}${path}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: head ? 'HEAD' : 'GET',
      headers: authHeader ? { Authorization: authHeader } : {},
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    throw Object.assign(
      new Error(
        timedOut
          ? $t('app.api.agentteams.workers.name.workspace-files.sub.handlers.dockerProxy.1', timeoutMs)
          : $t('app.api.agentteams.workers.name.workspace-files.sub.handlers.dockerProxy.2', err instanceof Error ? err.message : String(err)),
      ),
      { status: 502 },
    );
  }
  const body = head ? Buffer.alloc(0) : Buffer.from(await res.arrayBuffer());
  return { status: res.status, body };
}

function jsonError(message: string, status: number): NextResponse {
  return NextResponse.json({ error: message }, { status });
}

/** Workspace path probe (port of the plugin's _kb_workspace: inspect → parallel HEAD on candidates, 30min cache). */
async function resolveWorkspace(
  controllerUrl: string,
  authHeader: string | undefined,
  name: string,
): Promise<string> {
  const now = Date.now();
  const hit = wsCache.get(name);
  if (hit && now - hit.ts < WS_CACHE_TTL_MS) return hit.ws;

  const container = `${process.env.AGENTTEAMS_RESOURCE_PREFIX || 'agentteams-'}worker-${name}`;
  const stInspect = await dockerProxy(controllerUrl, authHeader, `/containers/${container}/json`, false, 15_000);
  if (stInspect.status === 404) {
    throw Object.assign(new Error($t('app.api.agentteams.workers.name.workspace-files.sub.handlers.resolveWorkspace.1', container)), { status: 404 });
  }
  if (stInspect.status === 401 || stInspect.status === 403) {
    // Insufficient credentials/no permission — pass the status code through as is so the frontend can hint accordingly; do not collapse into 502.
    throw Object.assign(new Error(dockerAuthMessage(stInspect.status)), { status: stInspect.status });
  }
  if (stInspect.status !== 200) {
    throw Object.assign(new Error($t('app.api.agentteams.workers.name.workspace-files.sub.handlers.resolveWorkspace.2', stInspect.status)), { status: 502 });
  }

  const home = `/root/agentteams-fs/agents/${name}`;
  const candidates = [
    `${home}/.qwenpaw/workspaces/default`,
    `${home}/.copaw/workspaces/default`,
    home,
  ];
  const results = await Promise.all(
    candidates.map((cand) =>
      dockerProxy(controllerUrl, authHeader, `/containers/${container}/archive?path=${encodeURIComponent(cand)}`, true, 40_000)
        .then((r) => r.status)
        .catch(() => 0),
    ),
  );
  for (let i = 0; i < candidates.length; i += 1) {
    if (results[i] === 200 || results[i] === 304) {
      wsCache.set(name, { ws: candidates[i], ts: now });
      return candidates[i];
    }
  }
  wsCache.delete(name);
  // All candidates 401/403 → credential/permission problem (not "directory does not exist").
  const denied = results.find((status) => status === 401 || status === 403);
  if (denied) {
    throw Object.assign(new Error(dockerAuthMessage(denied)), { status: denied });
  }
  // All candidates failed on network (dockerProxy errors are collapsed into 0) → 502, so it is not misreported as 404.
  if (results.every((status) => status === 0)) {
    throw Object.assign(new Error($t('app.api.agentteams.workers.name.workspace-files.sub.handlers.resolveWorkspace.3')), { status: 502 });
  }
  throw Object.assign(new Error($t('app.api.agentteams.workers.name.workspace-files.sub.handlers.resolveWorkspace.4', container)), { status: 404 });
}

/**
 * Get the direct children of {ws}{dir}.
 * Docker archive semantics (verified on a real machine 9/16, handled the same way as the plugin's _kb_tar_entries):
 *   · Directory request: tar root = basename of the requested path (e.g. 'default/AGENTS.md'),
 *     first member = the requested directory itself; strip the root prefix when the top segment is consistent (uniform).
 *   · File request: member = bare filename (e.g. '2026-09-04.md').
 *   · Some daemon versions may return relative names directly (no root prefix) — both forms are supported
 *     using the same uniform detection as the plugin.
 */
async function listDir(
  controllerUrl: string,
  authHeader: string | undefined,
  container: string,
  ws: string,
  dir: string,
): Promise<{ status: number; error?: string; entries?: TarEntry[] }> {
  const target = dir ? `${ws}/${dir}` : ws;
  const r = await dockerProxy(
    controllerUrl,
    authHeader,
    `/containers/${container}/archive?path=${encodeURIComponent(target)}`,
    false,
  );
  if (r.status === 404) return { status: 404, error: $t('app.api.agentteams.workers.name.workspace-files.sub.handlers.listDir.2', dir || $t('app.api.agentteams.workers.name.workspace-files.sub.handlers.listDir.1')) };
  if (r.status === 401 || r.status === 403) {
    return { status: r.status, error: dockerAuthMessage(r.status) };
  }
  if (r.status !== 200 && r.status !== 304) {
    return { status: 502, error: $t('app.api.agentteams.workers.name.workspace-files.sub.handlers.listDir.3', r.status) };
  }
  if (r.body.length > MAX_TAR_BYTES) {
    return { status: 502, error: $t('app.api.agentteams.workers.name.workspace-files.sub.handlers.listDir.4') };
  }
  // Split into segments (skip empty segments and '.', aligned with the plugin's parts semantics)
  const all = tarMembers(r.body)
    .map((m) => ({
      parts: m.name.split('/').filter((p) => p && p !== '.'),
      isdir: m.typeflag === '5',
      size: m.size,
      mtime: m.mtime,
    }))
    .filter((e) => e.parts.length > 0);
  const tops = new Set(all.map((e) => e.parts[0]));
  const uniform = tops.size === 1; // directory request (consistent root prefix) → strip the first segment
  const entries: TarEntry[] = [];
  for (const e of all) {
    const relParts = uniform ? e.parts.slice(1) : e.parts;
    if (relParts.length === 0) continue; // the requested directory itself (root member) — skip
    const rel = relParts.join('/');
    if (rel.includes('/')) continue; // only direct children (lazy expansion: subdirectories are listed when opened)
    entries.push({ name: rel, size: e.size, mtime: e.mtime, isdir: e.isdir });
  }
  // Code unit order (not localeCompare — locale-dependent sorting is nondeterministic across environments; both tests and UI expect a stable order)
  entries.sort((a, b) => (a.isdir === b.isdir ? (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) : a.isdir ? -1 : 1));
  return { status: 200, entries };
}

/** Test hook: clear the workspace probe cache (the 30min TTL would otherwise carry across test cases). */
export function __resetKbCacheForTests(): void {
  wsCache.clear();
}

/** path validity: a single top-level file, or memory/** / digest/** (same domain for expand/read; '..' forbidden). */
function validateKbPath(path: string): string | null {
  if (!path || path.includes('..') || path.startsWith('/')) return $t('app.api.agentteams.workers.name.workspace-files.sub.handlers.validateKbPath.1');
  const top = path.split('/')[0];
  if (path.includes('/')) {
    if (top !== 'memory' && top !== 'digest') return $t('app.api.agentteams.workers.name.workspace-files.sub.handlers.validateKbPath.2');
    return null;
  }
  return null; // single top-level file (Profile/Files categories)
}

function tooLarge(err: unknown): boolean {
  return err instanceof Error && /20MB|上限/.test(err.message);
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string; sub: string }> },
) {
  const { name, sub } = await params;
  if (!isValidNameSegment(name)) {
    return jsonError($t('app.api.agentteams.workers.name.workspace-files.sub.handlers.GET.1'), 400);
  }
  if (!SUB_WHITELIST.has(sub)) {
    return jsonError($t('app.api.agentteams.workers.name.workspace-files.sub.handlers.GET.2', sub), 400);
  }
  // Defense-in-depth second gate (main #117 keeps this on the v2 data plane
  // too): records an audit trail and enforces the dashboard level matrix;
  // the middleware remains the authority.
  const denied = await enforceServerSideRbac(request, 'view', 'worker', name);
  if (denied) return denied;
  const controllerUrl = getControllerUrl(request);
  const auth = await resolveDockerAuth(request, controllerUrl);
  const authHeader = auth.header;
  if (!authHeader) {
    // No server-side credentials at all: explicit 401 (previously the Docker proxy 401 was collapsed into 502).
    return jsonError($t('app.api.agentteams.workers.name.workspace-files.sub.handlers.GET.3'), 401);
  }
  const container = `${process.env.AGENTTEAMS_RESOURCE_PREFIX || 'agentteams-'}worker-${name}`;
  const qs = request.nextUrl.searchParams;

  try {
    const ws = await resolveWorkspace(controllerUrl, authHeader, name);

    if (sub === 'tree') {
      const dir = (qs.get('path') ?? '').replace(/^\/+|\/+$/g, '');
      // Expansion allowlist: only memory/**·digest/** (top-level directories such as credentials/ cannot be expanded — same as the plugin)
      const dirOk = dir === '' || dir === 'memory' || dir === 'digest'
        || dir.startsWith('memory/') || dir.startsWith('digest/');
      if (!dirOk) {
        return jsonError($t('app.api.agentteams.workers.name.workspace-files.sub.handlers.GET.4'), 400);
      }
      const r = await listDir(controllerUrl, authHeader, container, ws, dir);
      if (r.status !== 200 || !r.entries) return jsonError(r.error ?? $t('app.api.agentteams.workers.name.workspace-files.sub.handlers.GET.5'), r.status);
      const entries = r.entries
        .filter((e) => !isSensitiveFileName(e.name, dir ? `${dir}/${e.name}` : e.name))
        .map((e) => ({
          kind: e.isdir ? 'directory' : 'file',
          name: e.name,
          path: dir ? `${dir}/${e.name}` : e.name,
          size: e.isdir ? null : e.size,
          modified_at: iso(e.mtime),
          preview_kind: e.isdir ? '' : previewKindOf(e.name),
        }));
      return NextResponse.json({
        directory: dir || 'workspace',
        entries,
        has_more: false,
        next_cursor: null,
      });
    }

    const path = qs.get('path') ?? '';
    if (sub === 'file-metadata' || sub === 'file-content') {
      const bad = validateKbPath(path);
      if (bad) return jsonError(bad, 400);
      if (isSensitiveFileName(path.split('/').pop() ?? path, path)) {
        return jsonError($t('app.api.agentteams.workers.name.workspace-files.sub.handlers.GET.6'), 400);
      }
      const target = `${ws}/${path}`;
      const r = await dockerProxy(
        controllerUrl,
        authHeader,
        `/containers/${container}/archive?path=${encodeURIComponent(target)}`,
        false,
      );
      if (r.status === 404) return jsonError($t('app.api.agentteams.workers.name.workspace-files.sub.handlers.GET.7', path), 404);
      if (r.status === 401 || r.status === 403) {
        return jsonError(dockerAuthMessage(r.status), r.status);
      }
      if (r.status !== 200 && r.status !== 304) {
        return jsonError($t('app.api.agentteams.workers.name.workspace-files.sub.handlers.GET.8', r.status), 502);
      }
      const file = tarMembers(r.body).find((m) => m.typeflag === '0' || m.typeflag === '');
      if (!file) return jsonError($t('app.api.agentteams.workers.name.workspace-files.sub.handlers.GET.9', path), 404);
      if (file.size > MAX_FILE_BYTES) {
        return jsonError($t('app.api.agentteams.workers.name.workspace-files.sub.handlers.GET.10', (file.size / 1024 / 1024).toFixed(1)), 502);
      }
      if (sub === 'file-metadata') {
        return NextResponse.json({
          etag: '',
          modified_at: iso(file.mtime),
          path,
          preview_kind: previewKindOf(file.name),
          size: file.size,
        });
      }
      // file-content: ?raw=1 → raw bytes downloaded directly (aligned with the plugin's file download);
      // default → single JSON chunk (≤1MB; the panel's chunk loop gets eof on the first chunk)
      const rawBytes = r.body.subarray(file.dataStart, file.dataStart + file.size);
      if (qs.get('raw') === '1') {
        const safeName = (path.split('/').pop() ?? 'download').replace(/[^\w.\-一-龥]/g, '_');
        return new NextResponse(new Uint8Array(rawBytes), {
          status: 200,
          headers: {
            'Content-Type': 'application/octet-stream',
            'Content-Disposition': `attachment; filename="${encodeURIComponent(safeName)}"`,
            'Cache-Control': 'no-store',
          },
        });
      }
      const content = rawBytes.toString('utf8');
      return NextResponse.json({
        content,
        encoding: 'utf8',
        eof: true,
        etag: '',
        limit: 0,
        next_offset: 0,
        offset: 0,
      });
    }
    return jsonError($t('app.api.agentteams.workers.name.workspace-files.sub.handlers.GET.11', sub), 400);
  } catch (err) {
    const status = (err as { status?: number })?.status ?? (tooLarge(err) ? 502 : 500);
    const message = err instanceof Error ? err.message : $t('app.api.agentteams.workers.name.workspace-files.sub.handlers.GET.12');
    if (process.env.NODE_ENV !== 'test') {
      console.error(`[kb] ${name} ${sub}: ${message}`);
    }
    return jsonError(message, status);
  }
}

// ── Text write-back (Controller workspace-files PUT; QwenPaw ≥ 2.1) ─────────────
// Reads go through the Docker proxy (works on old Controllers too); only the Controller has an endpoint for writes:
//   PUT /api/v1/workers/{name}/workspace-files/file-content?path=
//   body {"content": string}; existing files must send If-Match (the ETag from reading),
//   new files must not send it. When the client does not send If-Match, do a GET here first to obtain the ETag,
//   to avoid mistaking an "existing file" for a new one and getting a 400.
// 404/403/405 → passed back as is, frontend degrades to read-only; 409 = file changed after it was read.

const WRITE_TIMEOUT_MS = 40_000;

async function controllerRequest(
  controllerUrl: string,
  token: string | undefined,
  path: string,
  init: { method: string; body?: string; headers?: Record<string, string> },
): Promise<{ status: number; body: string; contentType: string }> {
  const url = `${controllerUrl.replace(/\/$/, '')}${path}`;
  const res = await fetch(url, {
    method: init.method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
    body: init.body,
    cache: 'no-store',
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  });
  return {
    status: res.status,
    body: await res.text(),
    contentType: res.headers.get('content-type') ?? 'application/json',
  };
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ name: string; sub: string }> },
) {
  const { name, sub } = await params;
  if (!isValidNameSegment(name)) {
    return jsonError($t('app.api.agentteams.workers.name.workspace-files.sub.handlers.PUT.1'), 400);
  }
  if (sub !== 'file-content') {
    return jsonError($t('app.api.agentteams.workers.name.workspace-files.sub.handlers.PUT.2'), 400);
  }
  const path = request.nextUrl.searchParams.get('path') ?? '';
  if (!path || path.includes('..') || path.startsWith('/')) {
    return jsonError($t('app.api.agentteams.workers.name.workspace-files.sub.handlers.PUT.3'), 400);
  }
  const denied = await enforceServerSideRbac(request, 'update', 'worker', name);
  if (denied) return denied;

  let content: string;
  try {
    const body = (await request.json()) as { content?: unknown };
    if (typeof body?.content !== 'string') throw new Error($t('app.api.agentteams.workers.name.workspace-files.sub.handlers.PUT.7'));
    content = body.content;
  } catch {
    return jsonError($t('app.api.agentteams.workers.name.workspace-files.sub.handlers.PUT.4'), 400);
  }
  if (content.length > MAX_FILE_BYTES) {
    return jsonError($t('app.api.agentteams.workers.name.workspace-files.sub.handlers.PUT.5'), 400);
  }

  const controllerUrl = getControllerUrl(request);
  const token = await getAuthToken();
  const qs = `path=${encodeURIComponent(path)}`;
  const basePath = `/api/v1/workers/${encodeURIComponent(name)}/workspace-files/file-content`;

  try {
    let ifMatch = request.headers.get('if-match') ?? '';
    if (!ifMatch) {
      const probe = await controllerRequest(controllerUrl, token, `${basePath}?${qs}`, { method: 'GET' });
      if (probe.status === 200) {
        try {
          const parsed = JSON.parse(probe.body) as { etag?: unknown };
          if (typeof parsed.etag === 'string' && parsed.etag) ifMatch = parsed.etag;
        } catch {
          // non-JSON read-back: let the controller decide based on existence
        }
      } else if (probe.status === 401 || probe.status === 403) {
        return new NextResponse(probe.body, {
          status: probe.status,
          headers: { 'content-type': probe.contentType },
        });
      }
    }

    const written = await controllerRequest(controllerUrl, token, `${basePath}?${qs}`, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        ...(ifMatch ? { 'If-Match': ifMatch } : {}),
      },
      body: JSON.stringify({ content }),
    });
    return new NextResponse(written.body, {
      status: written.status,
      headers: { 'content-type': written.contentType },
    });
  } catch (err) {
    return jsonError(err instanceof Error ? err.message : $t('app.api.agentteams.workers.name.workspace-files.sub.handlers.PUT.6'), 502);
  }
}

