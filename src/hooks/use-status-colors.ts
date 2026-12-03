'use client';

import { useEffect, useState } from 'react';
import { STATUS_TOKENS, type StatusToken } from '@/lib/status-tokens';

/**
 * Approximate real colors of the six tokens in the light theme, used only when computed styles are unavailable (SSR, jsdom).
 * Same tones as the oklch values in globals.css `:root`, not a second palette: resolved real colors always take precedence.
 */
const LIGHT_FALLBACK: Record<StatusToken, string> = {
  running: '#0d8a80',
  waiting: '#a16207',
  blocked: '#c2410c',
  done: '#15803d',
  failed: '#b91c1c',
  info: '#1d4ed8',
};

/**
 * Resolve var() into the browser's computed real color. Same probe technique as `knowledge-graph3d/palette.ts`:
 * Recharts' `fill` is an SVG attribute, and attributes don't understand var(), so it must be resolved before render.
 */
function resolveCssColor(value: string): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') return '';
  const probe = document.createElement('span');
  probe.style.color = value;
  probe.style.display = 'none';
  document.body.appendChild(probe);
  const resolved = window.getComputedStyle(probe).color;
  probe.remove();
  return resolved === '' || resolved.startsWith('var') ? '' : resolved;
}

function readStatusColors(): Record<StatusToken, string> {
  const out = { ...LIGHT_FALLBACK };
  for (const token of STATUS_TOKENS) {
    const resolved = resolveCssColor(`var(--status-${token})`);
    if (resolved) out[token] = resolved;
  }
  return out;
}

/**
 * Real colors of the six semantic status tokens under the current theme, for charts / canvas and other places that don't accept var().
 * First paint returns the light fallback; after mount it resolves per the actual theme and follows root class/style changes (updates on theme switch).
 */
export function useStatusColors(): Record<StatusToken, string> {
  const [colors, setColors] = useState<Record<StatusToken, string>>(LIGHT_FALLBACK);
  useEffect(() => {
    const refresh = () => setColors(readStatusColors());
    refresh();
    const observer = new MutationObserver(refresh);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style'],
    });
    return () => observer.disconnect();
  }, []);
  return colors;
}
