/**
 * Name table of the six semantic status tokens (plan v3 A-1).
 *
 * Separate file due to a Next restriction: no module imported by a React Server Component may
 * contain hooks (`useEffect` etc.), while `useStatusColors()`, which resolves real colors, must use hooks.
 * So names and category mapping live here (pure data, importable by both); resolution lives in `@/hooks/use-status-colors`.
 *
 * The values themselves are defined once each only in :root, .dark and .high-contrast of `src/app/globals.css`.
 */
export const STATUS_TOKENS = ['running', 'waiting', 'blocked', 'done', 'failed', 'info'] as const;

export type StatusToken = (typeof STATUS_TOKENS)[number];

/** Badge classes: background = 15% tint of the token color, text = the token color, border = 30%. */
export function statusBadgeClass(token: StatusToken): string {
  return `bg-status-${token}/15 text-status-${token} border-status-${token}/30`;
}

/**
 * Text-color-only classes: for places without a background, such as phase names next to status dots and icons,
 * so call sites don't copy `text-emerald-500` again (exactly what plan v3 A-2 removed).
 */
export function statusTextClass(token: StatusToken): string {
  return `text-status-${token}`;
}

/** Background-only classes: solid small blocks such as status dots and progress bars. */
export function statusDotClass(token: StatusToken): string {
  return `bg-status-${token}`;
}

/** Phase name → semantic token. Charts, status dots and badges all color from this table rather than keeping their own color codes. */
export const PHASE_STATUS_TOKEN: Record<string, StatusToken> = {
  Running: 'running',
  Ready: 'done',
  Sleeping: 'info',
  Updating: 'info',
  Pending: 'waiting',
  Stopped: 'blocked',
  Failed: 'failed',
  // Team / Manager / Human phase names differ from worker ones; they go into the same table.
  Active: 'running',
  Degraded: 'blocked',
};
