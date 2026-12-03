// Pure functions for Manager container logs: container name derivation / tail count clamping / line formatting / error classification.
// No React / window dependency, tested directly in a node environment.
//
// Endpoint = GET /api/agentteams/managers/{name}/logs?tail=300 (Dashboard proxies the
// Controller's Docker API `/docker/v1.41/containers/{container}/logs`) —
// the Controller itself has no manager log route, only the docker API passthrough surface.

import { ApiError } from '@/lib/api-error';

/** Fixed tail count for the detail drawer (same tier as plugin ManagerLogsCard). */
export const MANAGER_LOG_TAIL = 300;
/** Maximum tail count the server accepts. */
export const MANAGER_LOG_TAIL_MAX = 2000;

/**
 * Manager CR name → container name (aligned with controller `auth.ResourcePrefix.ManagerPodName`):
 * `default` uses the shared `agentteams-manager` (compatible with install script/CMS service name), others
 * use `agentteams-manager-<name>`. The prefix is fixed to `agentteams-` (same convention as the Dashboard's existing
 * logs/[component] allowlist — the frontend is unaware of a custom AGENTTEAMS_RESOURCE_PREFIX).
 */
export function managerContainerName(name: string): string {
  const trimmed = name.trim();
  return trimmed === 'default' ? 'agentteams-manager' : `agentteams-manager-${trimmed}`;
}

/** Tail count clamp: missing/invalid → 300, max 2000. */
export function clampLogTail(raw: string | number | null | undefined): number {
  const parsed = typeof raw === 'number' ? raw : Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return MANAGER_LOG_TAIL;
  return Math.min(Math.floor(parsed), MANAGER_LOG_TAIL_MAX);
}

/** Display line (`timestamp message`; error level adds ❌). Empty message lines are dropped, nothing invented. */
export function formatManagerLogLines(
  lines: Array<{ timestamp?: string; level?: string; message?: string }> | null | undefined,
): string[] {
  if (!Array.isArray(lines)) return [];
  const out: string[] = [];
  for (const line of lines) {
    if (!line || typeof line !== 'object') continue;
    const timestamp = typeof line.timestamp === 'string' ? line.timestamp : '';
    const marker = line.level === 'error' ? '❌ ' : '';
    const message = typeof line.message === 'string' ? line.message : '';
    const text = `${timestamp} ${marker}${message}`.trim();
    if (text) out.push(text);
  }
  return out;
}

const TIMESTAMPED_LINE = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)\s(.*)$/;

/** Raw Docker log text → LogLine[] (timestamps=1 → each line `<ts> <msg>`). */
export function parseManagerLogText(
  text: string,
  component: string,
): Array<{ timestamp: string; level: string; component: string; message: string }> {
  const lines: Array<{ timestamp: string; level: string; component: string; message: string }> = [];
  for (const raw of text.split('\n')) {
    if (!raw.trim()) continue;
    const match = raw.match(TIMESTAMPED_LINE);
    if (match) {
      lines.push({ timestamp: match[1], level: 'info', component, message: match[2].trimEnd() });
      continue;
    }
    lines.push({ timestamp: '', level: 'info', component, message: raw.trimEnd() });
  }
  return lines;
}

/** Readable classification of log read failures: 404/405 = endpoint or container missing, 403 = no permission, others retryable. */
export type ManagerLogErrorKind = 'missing' | 'forbidden' | 'error';

export function classifyManagerLogError(err: unknown): ManagerLogErrorKind {
  if (err instanceof ApiError) {
    if (err.status === 404 || err.status === 405) return 'missing';
    if (err.status === 403) return 'forbidden';
  }
  return 'error';
}
