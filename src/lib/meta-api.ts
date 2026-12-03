// Project/task meta (meta.json) read/write domain — aligned with the workbench plugin 16.113 contract.
//
// Endpoints (Controller, verbatim):
//   GET /api/v1/projects/{id}/meta   200 = raw meta.json (not reordered) + ETag response header
//                                    404 = project missing/no permission (W4 no disclosure)
//   PUT /api/v1/projects/{id}/meta   If-Match required (missing → 428); mismatch → 409
//                                    {"code":"conflict"}; 200 → ETag of the new content
//   GET/PUT /api/v1/tasks/{id}/meta  same contract as projects; same id across multiple teams →
//                                    409 {"code":"ambiguous_task"}, retry with ?team=
//   Old Controller (route not deployed) → 405 → entry silently hidden (no error)
//
// Transport uses bare fetch: (1) the 200 body is raw meta.json, shown verbatim/written back as is (json()
// would lose formatting); (2) the code in the 409 body is the only way to tell conflict from ambiguous_task.
// ETag/If-Match are response/request headers and don't go through the JSON envelope.

import { ApiError, NetworkError } from './api-error';
import { apiUrl } from './api-base';

/** meta.json size cap (shared with the entry's "large text notice/reject"). */
export const META_MAX_BYTES = 256 * 1024;

/** meta request error: explicitly carries status + the code from the 409 body. */
export class MetaApiError extends ApiError {
  /** code in the 409 body: "conflict" | "ambiguous_task". */
  readonly code?: string;

  constructor(message: string, status: number, endpoint: string, code?: string) {
    super(message, status, endpoint);
    this.name = 'MetaApiError';
    this.code = code;
  }
}

export type MetaErrorKind =
  | 'unsupported' // 405: route not deployed on old Controller
  | 'conflict' // 409: If-Match mismatch
  | 'ambiguous' // 409 ambiguous_task: same id across multiple teams
  | 'not_found' // 404: target doesn't exist (also treated as endpoint unavailable, entry hidden)
  | 'forbidden' // 401/403
  | 'other'; // 428/5xx/network etc.

function metaErrorStatus(e: unknown): number | undefined {
  if (e !== null && typeof e === 'object') {
    const status = (e as { status?: unknown }).status;
    if (typeof status === 'number') return status;
  }
  const message = e instanceof Error ? e.message : '';
  const match = /HTTP (\d{3})/.exec(message);
  return match ? Number(match[1]) : undefined;
}

function metaErrorCode(e: unknown): string | undefined {
  if (e !== null && typeof e === 'object') {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return undefined;
}

/** Error classification (pure function, testable). */
export function classifyMetaError(e: unknown): MetaErrorKind {
  const status = metaErrorStatus(e);
  if (status === 405) return 'unsupported';
  if (status === 404) return 'not_found';
  if (status === 409) {
    return metaErrorCode(e) === 'ambiguous_task' ? 'ambiguous' : 'conflict';
  }
  if (status === 401 || status === 403) return 'forbidden';
  return 'other';
}

/** Endpoint unavailable (405 not deployed / 404 target gone): hide the entry + degrade silently. */
export function isMetaEndpointUnavailable(e: unknown): boolean {
  const kind = classifyMetaError(e);
  return kind === 'unsupported' || kind === 'not_found';
}

export type MetaValidationError = 'empty' | 'invalid_json' | 'not_object' | 'oversize';

/** meta editor validation (pure function): must be a JSON object; an empty object {} is valid (= clear).
 *  Empty string / invalid JSON / array / scalar / over 256 KiB are all rejected on save (inline red text). */
export function validateMetaJson(
  text: string,
): { ok: true } | { ok: false; error: MetaValidationError } {
  if (new TextEncoder().encode(text).byteLength > META_MAX_BYTES) {
    return { ok: false, error: 'oversize' };
  }
  const trimmed = text.trim();
  if (trimmed === '') return { ok: false, error: 'empty' };
  let value: unknown;
  try {
    value = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: 'invalid_json' };
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, error: 'not_object' };
  }
  return { ok: true };
}

/** Request headers (pure function): PUT must carry If-Match (server returns 428 if missing). */
export function buildMetaHeaders(
  method: 'GET' | 'PUT',
  ifMatch?: string,
): Record<string, string> {
  if (method !== 'PUT') return {};
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (ifMatch) headers['If-Match'] = ifMatch;
  return headers;
}

/** Editor display text: empty meta → `{}`; valid JSON → pretty; invalid raw text returned as is. */
export function formatMetaText(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === '') return '{}';
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return raw;
  }
}

export interface MetaReadResult {
  /** Raw meta.json (verbatim, not reordered). */
  raw: string;
  /** ETag (the If-Match value for PUT; may be empty on old Controllers). */
  etag: string;
}

const BASE = '/agentteams';

async function metaRequest(
  path: string,
  init: { method: 'GET' | 'PUT'; body?: string; ifMatch?: string },
): Promise<MetaReadResult> {
  let res: Response;
  try {
    res = await fetch(apiUrl(`/api${BASE}${path}`), {
      method: init.method,
      headers: buildMetaHeaders(init.method, init.ifMatch),
      body: init.body,
      cache: 'no-store',
    });
  } catch (err) {
    throw new NetworkError(path, err);
  }

  const raw = await res.text().catch(() => '');
  const etag = res.headers.get('etag') ?? '';

  if (!res.ok) {
    let code: string | undefined;
    let detail = '';
    try {
      const payload: unknown = raw ? JSON.parse(raw) : null;
      if (payload !== null && typeof payload === 'object' && !Array.isArray(payload)) {
        const body = payload as Record<string, unknown>;
        if (typeof body.code === 'string') code = body.code;
        if (typeof body.message === 'string') detail = body.message;
        else if (typeof body.detail === 'string') detail = body.detail;
        else if (typeof body.error === 'string') detail = body.error;
      }
    } catch {
      detail = raw.slice(0, 160);
    }
    throw new MetaApiError(
      detail ? `HTTP ${res.status}: ${detail}` : `HTTP ${res.status}`,
      res.status,
      path,
      code,
    );
  }

  return { raw, etag };
}

/** GET project meta. */
export function getProjectMeta(id: string): Promise<MetaReadResult> {
  return metaRequest(`/projects/${encodeURIComponent(id)}/meta`, { method: 'GET' });
}

/** PUT project meta (body = new raw text; If-Match = the ETag read back by GET). */
export function saveProjectMeta(id: string, raw: string, etag: string): Promise<MetaReadResult> {
  return metaRequest(`/projects/${encodeURIComponent(id)}/meta`, {
    method: 'PUT',
    body: raw,
    ifMatch: etag,
  });
}

/** GET task meta (?team= disambiguates: 409 ambiguous_task when the same id spans multiple teams). */
export function getTaskMeta(id: string, team?: string): Promise<MetaReadResult> {
  const qs = team ? `?team=${encodeURIComponent(team)}` : '';
  return metaRequest(`/tasks/${encodeURIComponent(id)}/meta${qs}`, { method: 'GET' });
}

/** PUT task meta (same contract as projects; ?team= disambiguates). */
export function saveTaskMeta(
  id: string,
  raw: string,
  etag: string,
  team?: string,
): Promise<MetaReadResult> {
  const qs = team ? `?team=${encodeURIComponent(team)}` : '';
  return metaRequest(`/tasks/${encodeURIComponent(id)}/meta${qs}`, {
    method: 'PUT',
    body: raw,
    ifMatch: etag,
  });
}
