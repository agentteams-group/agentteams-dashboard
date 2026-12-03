/**
 * Matrix-side session capability list (plan v3 B-6, addresses "why is this feature missing" confusion).
 *
 * Not the same as `capability-probe.ts`: that one probes the AgentTeams **Controller**'s
 * optional contracts (loop writes, project writes, v2 protocol blocks); this one describes **Matrix session capabilities**
 * as supported by this console and the homeserver. Both follow the same rule (§7.4 visible degradation):
 * state who is missing what; never leave an unexplained dead button.
 *
 * Each item must answer two questions: how far this console implements it, and, when unimplemented/unusable, whose
 * limitation it is. Lumping "server capability" and "console capability" together as "unsupported" would send operators digging through
 * homeserver config when what is actually missing is code here.
 *
 * Only full-text search has measured data: with indexing off, `/search` returns an error code rather than empty results, so the search path
 * gets a definitive answer, which is recorded (`recordSearchProbe`); the popover shows "measured" instead of guessing.
 * The other four are code facts in this repo, need no probing, and don't pretend to be probed.
 */

import type { StatusToken } from '@/lib/status-tokens';
import { $t } from '@/lib/i18n';

/** Support status of a capability. `server-dependent` is only for items like search that really depend on the server. */
export type MatrixCapabilityState = 'supported' | 'not-supported' | 'server-dependent';

export interface MatrixCapabilityRow {
  key: 'threads' | 'reactions' | 'search' | 'encryption' | 'push';
  label: string;
  state: MatrixCapabilityState;
  /** One sentence: whether it works and whose limitation. Written for operators; no jargon beyond protocol codes. */
  detail: string;
  /** Measured result for the search item; always undefined for others (no probeable source). */
  probe?: { unsupported: boolean; reason?: string; atText: string };
}

/** Status → badge token and copy (single track: status tokens only, no new color values). */
export const MATRIX_CAPABILITY_PRESENTATION: Record<
  MatrixCapabilityState,
  { token: StatusToken; label: string }
> = {
  'supported': { token: 'done', get label() { return $t('lib.matrix-capabilities.MATRIX_CAPABILITY_PRESENTATION.1'); } },
  'not-supported': { token: 'blocked', get label() { return $t('lib.matrix-capabilities.MATRIX_CAPABILITY_PRESENTATION.2'); } },
  'server-dependent': { token: 'waiting', get label() { return $t('lib.matrix-capabilities.MATRIX_CAPABILITY_PRESENTATION.3'); } },
};

/**
 * Measured result of full-text search.
 *
 * Kept at module level, not in a store: it is a fact obtained as a by-product of one HTTP call, has no second writer,
 * and needs no re-render — the popover reads it only when the user opens it.
 */
export interface SearchProbe {
  unsupported: boolean;
  /** Raw server `error` text (e.g. Synapse's "Searching is not enabled"). */
  reason?: string;
  /** Probe time (epoch ms). */
  at: number;
}

let searchProbe: SearchProbe | null = null;

/** Called each time the search path gets a definitive result (record both available and unavailable). */
export function recordSearchProbe(unsupported: boolean, reason?: string): void {
  searchProbe = { unsupported, ...(reason ? { reason } : {}), at: Date.now() };
}

export function getSearchProbe(): SearchProbe | null {
  return searchProbe;
}

/** Test hook: clear the measured record so each case starts from "not probed". */
export function resetSearchProbeForTests(): void {
  searchProbe = null;
}

/** Short copy for the probe time; handed out rather than hardcoded in the list, to ease testing and localization. */
export function probeTimeText(at: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 60) return $t('lib.matrix-capabilities.probeTimeText.1');
  if (seconds < 3600) return $t('lib.matrix-capabilities.probeTimeText.2', Math.floor(seconds / 60));
  if (seconds < 86_400) return $t('lib.matrix-capabilities.probeTimeText.3', Math.floor(seconds / 3600));
  return $t('lib.matrix-capabilities.probeTimeText.4', Math.floor(seconds / 86_400));
}

const SEARCH_UNAVAILABLE_DETAIL =
  $t('lib.matrix-capabilities.SEARCH_UNAVAILABLE_DETAIL.1');

/**
 * Capability list. The four items rest on code facts; update here when changing these implementations:
 * - threads: `sections/chat/structures/ThreadPanel.tsx` and the sending side's `rel_type: 'm.thread'`.
 * - reactions: no `m.reaction` anywhere in the repo (neither sent nor rendered), so it is "unsupported by this console",
 *   not something to blame on the homeserver.
 * - encryption: the surface is a hand-written REST proxy with no olm/megolm and no decryption (decision in plan v3 B-5).
 * - push: no pusher registration, no push gateway; real-time comes from the /sync long connection.
 */
export function listMatrixCapabilities(now: number = Date.now()): MatrixCapabilityRow[] {
  const probe = getSearchProbe();
  const searchRow: MatrixCapabilityRow = {
    key: 'search',
    label: $t('lib.matrix-capabilities.listMatrixCapabilities.1'),
    state: probe ? (probe.unsupported ? 'not-supported' : 'supported') : 'server-dependent',
    detail: probe
      ? probe.unsupported
        ? $t('lib.matrix-capabilities.listMatrixCapabilities.2', probe.reason ? `——${probe.reason}` : '')
        : $t('lib.matrix-capabilities.listMatrixCapabilities.3')
      : SEARCH_UNAVAILABLE_DETAIL,
    ...(probe ? { probe: { unsupported: probe.unsupported, ...(probe.reason ? { reason: probe.reason } : {}), atText: probeTimeText(probe.at, now) } } : {}),
  };

  return [
    {
      key: 'threads',
      label: $t('lib.matrix-capabilities.listMatrixCapabilities.4'),
      state: 'supported',
      detail:
        $t('lib.matrix-capabilities.listMatrixCapabilities.5'),
    },
    {
      key: 'reactions',
      label: $t('lib.matrix-capabilities.listMatrixCapabilities.6'),
      state: 'not-supported',
      detail:
        $t('lib.matrix-capabilities.listMatrixCapabilities.7'),
    },
    searchRow,
    {
      key: 'encryption',
      label: $t('lib.matrix-capabilities.listMatrixCapabilities.8'),
      state: 'not-supported',
      detail:
        $t('lib.matrix-capabilities.listMatrixCapabilities.9'),
    },
    {
      key: 'push',
      label: $t('lib.matrix-capabilities.listMatrixCapabilities.10'),
      state: 'not-supported',
      detail:
        $t('lib.matrix-capabilities.listMatrixCapabilities.11'),
    },
  ];
}
