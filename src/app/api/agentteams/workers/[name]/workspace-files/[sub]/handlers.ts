import { NextRequest, NextResponse } from 'next/server';
import { getAuthToken, getControllerUrl } from '../../../../proxy-helper';
import { backendAuthHeader } from '@/lib/backend-config';
import { getSessionFromRequest } from '@/lib/dashboard-session';
import { isValidNameSegment } from '@/lib/skill-package';
import { isSensitiveFileName } from '@/lib/sensitive-files';
import { enforceServerSideRbac } from '@/lib/server-auth';
import { $t } from '@/lib/i18n';

// 知识库 v2（workbench 插件同款数据面：Controller Docker 代理只读）。
// 9/16 装验定案：「知识库照插件做」——插件 KB 不依赖 #1208 端点，走
// Controller Docker 代理 tarball，旧 Controller 即开即用；dashboard 换同款
// 数据面后 404 横幅场景消失（#1208 端点 dashboard 不再消费，上游保留不影响）。
//
// 数据面（workbench connector/router.py _kb_docker/_kb_workspace 移植）：
//   GET/HEAD {controller}/docker/v1.41/containers/{agentteams-worker-<name>}/archive?path=...
//   Authorization 凭据链（服务端，见 resolveDockerAuth）：
//     per-address controller Basic/Bearer > AGENTTEAMS_AUTH_TOKEN（env/token-file）
//     > dashboard session（controller-token / Matrix token）；全无 → 401
//   Controller Docker 代理 GET/HEAD 恒放行（插件实测）；单 tar 上限 20MB（daemon 限制）
//   工作区探测：候选路径 HEAD archive 并行探测（qwenpaw→copaw→顶层），30min 缓存
//   （容器挂载决定路径、实际不变；插件同款 5min→30min 调优）
//   敏感文件：lib/sensitive-files（与插件 _kb_is_sensitive / 文件面板同定义）
//
// KB 布局（插件四分类，dashboard 范围=workers，manager 有独立 console 入口）：
//   档案=顶层 md 文件 / 文件=其余顶层条目（只列不展开）/ 日记=memory/** / 知识库=digest/**
//   展开（tree?path=）仅允许 memory/** 与 digest/**（其余顶层目录禁展开——插件同款）。
//
// 契约（前端无感，面板形状不变）：
//   tree          → { directory, entries:[{kind,name,path,size,modified_at,preview_kind}], has_more, next_cursor }
//   file-metadata → { etag, modified_at, path, preview_kind, size }
//   file-content  → { content, encoding, eof, etag, limit, next_offset, offset }（单块 ≤1MB，eof 恒 true）

const SUB_WHITELIST: ReadonlySet<string> = new Set(['tree', 'file-metadata', 'file-content']);

const DOCKER_API_VERSION = 'v1.41';
const MAX_TAR_BYTES = 20 * 1024 * 1024; // daemon archive 上限（插件实测 20MB）
const MAX_FILE_BYTES = 1024 * 1024; // 单文件预览上限
const WS_CACHE_TTL_MS = 30 * 60 * 1000;

interface TarEntry {
  name: string;
  size: number;
  mtime: number;
  isdir: boolean;
}

// 工作区路径探测缓存（模块级；单实例 dashboard，投影 token 轮换与路径无关）。
const wsCache = new Map<string, { ws: string; ts: number }>();

interface TarMember {
  name: string;
  size: number;
  mtime: number;
  typeflag: string; // '0' 文件 / '5' 目录 / 'x'·'g' pax 扩展 / 其他
  dataStart: number; // 数据区起点（文件=off+512）
}

/**
 * 最小 ustar 顺序解析（Docker archive 产物；pax 扩展头 'x'/'g' 跳过不产出条目）。
 * Docker archive 条目语义（9/16 真机实测 + 插件 _kb_tar_entries 同款）：
 *   目录请求 = 所请求路径的 basename 根前缀（'default/AGENTS.md'）+ 根成员自身；
 *   文件请求 = 裸文件名成员。消费方（listDir）按 uniform 检测剥离根前缀。
 */
function tarMembers(buf: Buffer): TarMember[] {
  const out: TarMember[] = [];
  for (let off = 0; off + 512 <= buf.length; ) {
    const h = buf.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break; // 终止零块
    const rawName = h.subarray(0, 100).toString('utf8').split('\0')[0];
    const prefix = h.subarray(345, 500).toString('utf8').split('\0')[0];
    const sizeStr = h.subarray(124, 136).toString('utf8').replace(/\0/g, '').trim();
    const mtimeStr = h.subarray(136, 148).toString('utf8').replace(/\0/g, '').trim();
    const size = parseInt(sizeStr || '0', 8);
    const mtime = parseInt(mtimeStr || '0', 8); // tar mtime 字段=八进制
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

// ── Docker 代理凭据链（服务端独占；凭据只进请求头，不入日志/响应）─────────
// 优先级（任务书 11/8）：
//   1. per-address controller 覆盖凭据（公网网关 Basic / API key）——命中时
//      整体替换 Authorization，不再叠加 SA Bearer（网关是服务前的门）；
//   2. AGENTTEAMS_AUTH_TOKEN（env / token-file，投影 SA，随轮换重读）；
//   3. dashboard session 凭据（controller-token → 其 token；matrix → 其
//      Matrix token，Controller 拒绝时按 401/403 原样回传）；
//   4. 全无 → 401「未配置 Controller 服务账号 token」。
interface DockerAuth {
  /** Authorization 头值（含 scheme）；undefined = 无任何凭据 */
  header?: string;
}

async function resolveDockerAuth(request: NextRequest, controllerUrl: string): Promise<DockerAuth> {
  const perAddress = backendAuthHeader('controller', controllerUrl).Authorization;
  if (perAddress) return { header: perAddress };
  const saToken = await getAuthToken();
  if (saToken) return { header: `Bearer ${saToken}` };
  // per-address / SA 均无 —— 回退到 dashboard 服务端 session 凭据。
  const session = getSessionFromRequest(request);
  const credential = session?.credential;
  if (credential && credential.kind !== 'sa' && credential.token) {
    return { header: `Bearer ${credential.token}` };
  }
  return {};
}

/** Docker 代理 401/403 → 可读文案（状态码原样透传，不折叠成 502）。 */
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

/** 工作区路径探测（插件 _kb_workspace 移植：inspect→候选并行 HEAD，30min 缓存）。 */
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
    // 凭据不足/无权 —— 原样透传状态码，前端可据此提示，不折叠成 502。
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
  // 候选全部 401/403 → 凭据/权限问题（不是「目录不存在」）。
  const denied = results.find((status) => status === 401 || status === 403);
  if (denied) {
    throw Object.assign(new Error(dockerAuthMessage(denied)), { status: denied });
  }
  // 候选全部网络失败（dockerProxy 抛错被折叠成 0）→ 502，不误导成 404。
  if (results.every((status) => status === 0)) {
    throw Object.assign(new Error($t('app.api.agentteams.workers.name.workspace-files.sub.handlers.resolveWorkspace.3')), { status: 502 });
  }
  throw Object.assign(new Error($t('app.api.agentteams.workers.name.workspace-files.sub.handlers.resolveWorkspace.4', container)), { status: 404 });
}

/**
 * 取 {ws}{dir} 的直接子级条目。
 * Docker archive 语义（9/16 真机实测，插件 _kb_tar_entries 同款处理）：
 *   · 目录请求：tar 根 = 所请求路径的 basename（如 'default/AGENTS.md'），
 *     首个成员 = 所请求目录自身；顶层段一致（uniform）时剥离根前缀。
 *   · 文件请求：成员 = 裸文件名（如 '2026-09-04.md'）。
 *   · 个别 daemon 版本可能直接返回相对名（无根前缀）——按插件同款 uniform
 *     检测兼容两种形态。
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
  // 拆段（跳空段与 '.'，对齐插件 parts 语义）
  const all = tarMembers(r.body)
    .map((m) => ({
      parts: m.name.split('/').filter((p) => p && p !== '.'),
      isdir: m.typeflag === '5',
      size: m.size,
      mtime: m.mtime,
    }))
    .filter((e) => e.parts.length > 0);
  const tops = new Set(all.map((e) => e.parts[0]));
  const uniform = tops.size === 1; // 目录请求（根前缀一致）→ 剥离首段
  const entries: TarEntry[] = [];
  for (const e of all) {
    const relParts = uniform ? e.parts.slice(1) : e.parts;
    if (relParts.length === 0) continue; // 所请求目录自身（根成员）——跳过
    const rel = relParts.join('/');
    if (rel.includes('/')) continue; // 只取直接子级（懒展开：子目录点开时再列）
    entries.push({ name: rel, size: e.size, mtime: e.mtime, isdir: e.isdir });
  }
  // 码元序（非 localeCompare——locale 相关排序跨环境不确定，测试与 UI 均期望稳定序）
  entries.sort((a, b) => (a.isdir === b.isdir ? (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) : a.isdir ? -1 : 1));
  return { status: 200, entries };
}

/** 测试钩子：清工作区探测缓存（30min TTL 会跨用例残留）。 */
export function __resetKbCacheForTests(): void {
  wsCache.clear();
}

/** path 合法性：顶层单文件 或 memory/** / digest/**（展开/读取同域；禁 '..'）。 */
function validateKbPath(path: string): string | null {
  if (!path || path.includes('..') || path.startsWith('/')) return $t('app.api.agentteams.workers.name.workspace-files.sub.handlers.validateKbPath.1');
  const top = path.split('/')[0];
  if (path.includes('/')) {
    if (top !== 'memory' && top !== 'digest') return $t('app.api.agentteams.workers.name.workspace-files.sub.handlers.validateKbPath.2');
    return null;
  }
  return null; // 顶层单文件（档案/文件分类）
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
    // 无任何服务端凭据：明确 401（此前是 Docker 代理 401 → 折叠成 502）。
    return jsonError($t('app.api.agentteams.workers.name.workspace-files.sub.handlers.GET.3'), 401);
  }
  const container = `${process.env.AGENTTEAMS_RESOURCE_PREFIX || 'agentteams-'}worker-${name}`;
  const qs = request.nextUrl.searchParams;

  try {
    const ws = await resolveWorkspace(controllerUrl, authHeader, name);

    if (sub === 'tree') {
      const dir = (qs.get('path') ?? '').replace(/^\/+|\/+$/g, '');
      // 展开白名单：仅 memory/**·digest/**（顶层目录如 credentials/ 禁展开——插件同款）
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
      // file-content：?raw=1 → 原始字节直下（对齐插件文件下载）；
      // 缺省 → JSON 单块返回（≤1MB，面板分块循环首块即 eof）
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

// ── 文本写回（Controller workspace-files PUT；QwenPaw ≥ 2.1）─────────────
// 读走 Docker 代理（老 Controller 亦可用），写只有 Controller 有端点：
//   PUT /api/v1/workers/{name}/workspace-files/file-content?path=
//   body {"content": string}；现有文件必须带 If-Match（读回的 ETag），
//   新建文件必须不带。客户端不传 If-Match 时这里先 GET 一次拿 ETag，
//   避免把「已存在文件」误判成新建而吃 400。
// 404/403/405 → 原样回传，前端降级为只读；409 = 读后文件被改。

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
    if (typeof body?.content !== 'string') throw new Error('content must be a string');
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
          // 非 JSON 读回：交给控制器按 existence 判定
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

