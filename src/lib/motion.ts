'use client';

import { useEffect, useState } from 'react';
import type { Transition } from 'framer-motion';

/**
 * Motion budget spec (plan v3 A-7):
 * 1. Duration constraint: micro-interactions and structural transitions are always ≤ 200ms;
 * 2. Property constraint: only transform (translate/scale) and opacity may be manipulated; no animating geometric properties
 *    such as height/width/padding that trigger layout reflow;
 * 3. Accessibility constraint: globally respect prefers-reduced-motion and the user's explicit disable-motion preference.
 */
export const MOTION_BUDGET_MS = 200;
export const MOTION_BUDGET_SEC = 0.2;

export const MOTION_EASE_OUT = [0.16, 1, 0.3, 1] as const;

export const MOTION_PRESETS = {
  fade: {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    exit: { opacity: 0 },
    transition: { duration: MOTION_BUDGET_SEC, ease: 'easeOut' },
  },
  slideDown: {
    initial: { opacity: 0, y: -4 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: -4 },
    transition: { duration: MOTION_BUDGET_SEC, ease: 'easeOut' },
  },
  slideUp: {
    initial: { opacity: 0, y: 4 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: 4 },
    transition: { duration: MOTION_BUDGET_SEC, ease: 'easeOut' },
  },
  tapScale: {
    scale: 0.99,
  },
} as const;

const STORAGE_KEY = 'agentteams_reduced_motion';

/**
 * Hook for global motion state and preference listening.
 * Combines the system media query and the locally persisted switch to decide whether to degrade to static/zero-motion mode.
 */
export function useAppReducedMotion(): {
  shouldReduceMotion: boolean;
  setOverride: (_reduced: boolean | null) => void;
  override: boolean | null;
} {
  const [systemReduced, setSystemReduced] = useState(false);
  const [override, setOverrideState] = useState<boolean | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const val = localStorage.getItem(STORAGE_KEY);
      if (val === 'true') return true;
      if (val === 'false') return false;
    } catch {
      // localStorage disabled
    }
    return null;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    setSystemReduced(media.matches);

    const handler = (e: MediaQueryListEvent) => {
      setSystemReduced(e.matches);
    };

    media.addEventListener?.('change', handler);
    return () => media.removeEventListener?.('change', handler);
  }, []);

  const setOverride = (val: boolean | null) => {
    setOverrideState(val);
    try {
      if (val === null) {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, String(val));
      }
    } catch {
      // ignore storage failure
    }
  };

  const shouldReduceMotion = override !== null ? override : systemReduced;

  return { shouldReduceMotion, setOverride, override };
}

/**
 * Safely trim the transition object according to whether motion is reduced:
 * with reduced motion on, return { duration: 0 } for an instant switch, avoiding visual jitter.
 */
export function getSafeTransition(
  baseTransition?: Transition,
  shouldReduce?: boolean,
): Transition {
  if (shouldReduce) {
    return { duration: 0 };
  }
  return {
    duration: MOTION_BUDGET_SEC,
    ease: 'easeOut',
    ...baseTransition,
  };
}
