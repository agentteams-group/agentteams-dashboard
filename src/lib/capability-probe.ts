'use client';

/**
 * Controller capability probe (PRD F5.6): probe availability of optional upstream contracts at startup/use;
 * when missing, the UI degrades (canvas→orchestration view, dispatch→instruction message) with a capability badge stating why:
 * no dead buttons and no error popups on old Controllers.
 *
 * Probe criteria (corresponding to the PRD §8.2 gap table):
 * - loopsWrite (G3): whether GET /api/v1/loops/status exists (404/405 = not wired up);
 * - projectWrite (G2): whether the task/project creation BFF is available (not yet provided in this repo, always false,
 *   to become a real probe once the upstream contract is connected);
 * - reviewProtocol (G4): whether org.agentteams.run v2 intervention/report blocks appear
 *   (only known at runtime → set on the first structured block hit, session-level cache).
 */

import { create } from 'zustand';
import { apiUrl } from '@/lib/api-base';
import { $t } from '@/lib/i18n';

export interface ControllerCapabilities {
  /** Loop write API (G3): when false, canvas output can only export JSON + guide manual dispatch. */
  loopsWrite: boolean;
  /** Project/task write BFF (G2): when false, dispatch only generates a structured instruction message. */
  projectWrite: boolean;
  /** v2 protocol blocks (G4): set once a review.report / intervention option block has appeared. */
  reviewProtocol: boolean;
  /** Last probe timestamp (0 = not probed). */
  probedAt: number;
}

interface CapabilityState extends ControllerCapabilities {
  probeLoops: () => Promise<void>;
  markReviewProtocolSeen: () => void;
}

/** Session-level cache of probe results (zustand, not persisted: re-probed on every cold start). */
export const useCapabilityStore = create<CapabilityState>()((set) => ({
  loopsWrite: false,
  projectWrite: false,
  reviewProtocol: false,
  probedAt: 0,

  probeLoops: async () => {
    try {
      const res = await fetch(apiUrl('/api/agentteams/loops/status'), {
        credentials: 'same-origin',
      });
      // 200/4xx business errors (semantic errors other than e.g. 401) = endpoint exists; 404/405 = not wired up upstream.
      const exists = res.status !== 404 && res.status !== 405;
      set({ loopsWrite: exists, probedAt: Date.now() });
    } catch {
      set({ loopsWrite: false, probedAt: Date.now() });
    }
  },

  markReviewProtocolSeen: () => {
    const state = useCapabilityStore.getState();
    if (!state.reviewProtocol) set({ reviewProtocol: true });
  },
}));

/** Degradation reason copy (shared by capability badge tooltip / degradation note, §7.4 visible degradation). */
export function capabilityNote(key: keyof Pick<ControllerCapabilities, 'loopsWrite' | 'projectWrite' | 'reviewProtocol'>): string {
  switch (key) {
    case 'loopsWrite':
      return $t('lib.capability-probe.capabilityNote.1');
    case 'projectWrite':
      return $t('lib.capability-probe.capabilityNote.2');
    case 'reviewProtocol':
      return $t('lib.capability-probe.capabilityNote.3');
  }
}
