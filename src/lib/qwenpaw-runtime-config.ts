// QwenPaw legacy runtime-config client (dashboard side).
//
// QwenPaw workers expose their running config through the controller's
// `GET/PUT /api/v1/workers/{name}/runtime-config` end (upstream #1231), which
// the dashboard already proxies at
// `src/app/api/agentteams/workers/[name]/runtime-config/route.ts`.
//
// This is deliberately NOT the member-config surface: the controller only
// registers surface adapters for openclaw + hermes, so a QwenPaw worker answers
// 429/404 "endpoint unsupported" there. The legacy endpoint is the one the
// workbench plugin uses for QwenPaw and the only one that carries
// AgentsRunningConfig.
//
// Write contract (controller enforced):
//   · PUT body = changed top-level keys only; nested keys are merged upstream
//     read-merge-write.
//   · If-Match = the ETag read with GET; stale/missing → 409/412/428.
//   · 403 = L2 caller writing a key outside the whitelist (or missing token).
//   · 503 = controller not in embedded mode.

import { ApiError, NetworkError, shortErrorMessage } from '@/lib/api-error';
import { apiUrl, extractErrorDetail } from '@/lib/api-base';
import type { Rc } from './qwenpaw-runtime-config-model';
import { $t } from '@/lib/i18n';

export interface QwenpawRuntimeConfigSnapshot {
  config: Rc;
  etag: string | null;
}

const configPath = (workerName: string, kind = 'workers') =>
  apiUrl(`/api/agentteams/${kind}/${encodeURIComponent(workerName)}/runtime-config`);

export async function fetchQwenpawRuntimeConfig(
  workerName: string,
  kind: 'workers' | 'managers' = 'workers',
): Promise<QwenpawRuntimeConfigSnapshot> {
  const url = configPath(workerName, kind);
  let res: Response;
  try {
    res = await fetch(url, { cache: 'no-store' });
  } catch (err) {
    throw new NetworkError(url, err);
  }
  if (!res.ok) {
    const detail = await extractErrorDetail(res, `HTTP ${res.status}`);
    throw new ApiError(detail, res.status, url);
  }
  const config = (await res.json()) as Rc;
  return { config: config && typeof config === 'object' ? config : {}, etag: res.headers.get('ETag') };
}

/** PUT the diff; the controller returns the merged config (ignored — callers
 * refetch so the UI shows the authoritative values). */
export async function putQwenpawRuntimeConfig(
  workerName: string,
  patch: Rc,
  ifMatch: string | null,
  kind: 'workers' | 'managers' = 'workers',
): Promise<void> {
  const url = configPath(workerName, kind);
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        ...(ifMatch ? { 'If-Match': ifMatch } : {}),
      },
      body: JSON.stringify(patch),
    });
  } catch (err) {
    throw new NetworkError(url, err);
  }
  if (!res.ok) {
    const detail = await extractErrorDetail(res, `HTTP ${res.status}`);
    throw new ApiError(detail, res.status, url);
  }
}

export const STALE_CONFIG_STATUSES = [409, 412, 428] as const;

export function isStaleConfigError(err: unknown): boolean {
  return err instanceof ApiError && (STALE_CONFIG_STATUSES as readonly number[]).includes(err.status);
}

/** Load-failure copy: every branch keeps the real reason and offers a retry. */
export function describeQwenpawLoadError(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.status) {
      case 404:
        return $t('lib.qwenpaw-runtime-config.describeQwenpawLoadError.1');
      case 400:
        return $t('lib.qwenpaw-runtime-config.describeQwenpawLoadError.2', shortErrorMessage(err));
      case 403:
        return $t('lib.qwenpaw-runtime-config.describeQwenpawLoadError.3');
      case 503:
        return $t('lib.qwenpaw-runtime-config.describeQwenpawLoadError.4');
      default:
        return $t('lib.qwenpaw-runtime-config.describeQwenpawLoadError.5', shortErrorMessage(err));
    }
  }
  return err instanceof Error ? err.message : $t('lib.qwenpaw-runtime-config.describeQwenpawLoadError.6');
}

/** Write-failure copy (409/403/400/503 are the contract's meaningful cases). */
export function describeQwenpawWriteError(err: unknown): string {
  if (err instanceof ApiError) {
    if (isStaleConfigError(err)) return $t('lib.qwenpaw-runtime-config.describeQwenpawWriteError.1');
    switch (err.status) {
      case 403:
        return $t('lib.qwenpaw-runtime-config.describeQwenpawWriteError.2');
      case 400:
        return $t('lib.qwenpaw-runtime-config.describeQwenpawWriteError.3', shortErrorMessage(err));
      case 503:
        return $t('lib.qwenpaw-runtime-config.describeQwenpawWriteError.4');
      case 404:
        return $t('lib.qwenpaw-runtime-config.describeQwenpawWriteError.5');
      default:
        return $t('lib.qwenpaw-runtime-config.describeQwenpawWriteError.6', shortErrorMessage(err));
    }
  }
  return err instanceof Error ? err.message : $t('lib.qwenpaw-runtime-config.describeQwenpawWriteError.7');
}
