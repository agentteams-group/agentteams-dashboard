'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { $t } from '@/lib/i18n';

/**
 * Waiting window for intervention requests (F2.2 / plan v3 C-4).
 *
 * It isn't `useState`/`usePersistentState` because one threshold simultaneously drives
 * the `intervention-card` countdown, the HITL inbox's "overdue collapse", and the grouping on
 * My Workbench. If each component kept its own copy, changing one would leave others stale until
 * remount, and the collapse boundary would contradict the card countdown. So it is an external store; the whole app reads one value.
 *
 * SSR follows the repo convention (`use-view-mode`): server and first frame render the default,
 * the localStorage preference applies only **after mount**, so there is no hydration text mismatch.
 */

// The default tier keeps the 30 minutes previously hardcoded in `intervention-card.tsx` (plan v3 C-4 only asks for
// "configurable", not to change existing users' behavior), so old users see exactly the same as before upgrading.
export const DEFAULT_INTERVENTION_TIMEOUT_MS = 30 * 60 * 1000;

const STORAGE_KEY = 'agentteams:intervention-timeout-ms';

/** Options; no free input, so the collapse threshold can't be set to a number nobody understands. */
export const INTERVENTION_TIMEOUT_PRESETS = [
  { get label() { return $t('lib.intervention-timeout.INTERVENTION_TIMEOUT_PRESETS.1'); }, ms: 10 * 60 * 1000 },
  { get label() { return $t('lib.intervention-timeout.INTERVENTION_TIMEOUT_PRESETS.2'); }, ms: 30 * 60 * 1000 },
  { get label() { return $t('lib.intervention-timeout.INTERVENTION_TIMEOUT_PRESETS.3'); }, ms: 60 * 60 * 1000 },
  { get label() { return $t('lib.intervention-timeout.INTERVENTION_TIMEOUT_PRESETS.4'); }, ms: 4 * 60 * 60 * 1000 },
] as const;

export const INTERVENTION_TIMEOUT_STORAGE_KEY = STORAGE_KEY;

const PRESET_MS: readonly number[] = INTERVENTION_TIMEOUT_PRESETS.map((p) => p.ms);

function isValidTimeout(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isFinite(raw) && PRESET_MS.includes(raw);
}

let current: number = DEFAULT_INTERVENTION_TIMEOUT_MS;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/**
 * When no tier can be read, always "keep the default": unset, corrupted JSON, and privacy-mode read failure
 * are not distinguished here — the preference has only one consumption (which tier), with no failure semantics
 * for callers to report; to investigate, look at the raw localStorage value rather than the return value.
 */
function readStored(): number | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValidTimeout(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

let loadedFromStorage = false;

/**
 * Reads the localStorage preference into the store (idempotent; effective only after the first call).
 * Called by the mount effect of `useInterventionTimeoutMs()`, so it runs once per client session.
 */
function ensureLoaded(): void {
  if (loadedFromStorage) return;
  loadedFromStorage = true;
  const stored = readStored();
  if (stored !== null && stored !== current) {
    current = stored;
    emit();
  }
}

export function getInterventionTimeoutMs(): number {
  ensureLoaded();
  return current;
}

/** Set the timeout and persist it; invalid values ignored (only preset tiers accepted). */
export function setInterventionTimeoutMs(ms: number): void {
  ensureLoaded();
  if (!isValidTimeout(ms) || ms === current) return;
  current = ms;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ms));
  } catch {
    // Persistence is best-effort; still effective for this session
  }
  emit();
}

/** Current threshold (ms). Returns the default for SSR and first frame, switches to the stored preference after mount. */
export function useInterventionTimeoutMs(): number {
  const value = useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    getInterventionTimeoutMs,
    () => DEFAULT_INTERVENTION_TIMEOUT_MS,
  );
  useEffect(() => {
    ensureLoaded();
  }, []);
  return value;
}

/** The same number the timeout notification text reads (human-readable). */
export function formatInterventionTimeout(ms: number): string {
  const match = INTERVENTION_TIMEOUT_PRESETS.find((p) => p.ms === ms);
  if (match) return match.label;
  return ms >= 60 * 60 * 1000 ? $t('lib.intervention-timeout.formatInterventionTimeout.1', Math.round(ms / (60 * 60 * 1000))) : $t('lib.intervention-timeout.formatInterventionTimeout.2', Math.round(ms / 60_000));
}

/**
 * Whether an item is overdue: still unanswered past the waiting window.
 * Overdue doesn't mean void — C-4 requires no loss and no silent truncation, only collapsing in the UI.
 */
export function isAgedPending(
  timestamp: number,
  timeoutMs: number,
  now: number = Date.now(),
): boolean {
  return now - timestamp > timeoutMs;
}

/**
 * Splits items into "within window" and "overdue" by the waiting window (C-4 collapse semantics).
 * Input must be pre-sorted (both lists use `selectConfirmationList`, newest first);
 * each bucket keeps its original order. Overdue ones are merely tucked away, not deleted or lost.
 */
export function partitionByAge<T extends { timestamp: number }>(
  items: T[],
  timeoutMs: number,
  now: number = Date.now(),
): { fresh: T[]; aged: T[] } {
  const fresh: T[] = [];
  const aged: T[] = [];
  for (const item of items) {
    (isAgedPending(item.timestamp, timeoutMs, now) ? aged : fresh).push(item);
  }
  return { fresh, aged };
}
