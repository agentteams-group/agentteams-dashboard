import * as React from 'react';

// ── Theme adaptation (dashboard has no antd/no plugin useThemeColors) ──────────────────
export interface G3DPalette {
  surface: string;
  label: string;
  labelBackground: string;
  labelBorder: string;
  root: string;
  active: string;
  muted: string;
  isDark: boolean;
}

const SSR_FALLBACK: G3DPalette = {
  surface: '#ffffff',
  label: '#292522',
  labelBackground: '#fffdfb',
  labelBorder: '#ffc58f',
  root: '#ff7f16',
  active: '#d9650b',
  muted: '#c7bfb8',
  isDark: false,
};

/** Any CSS color value (after oklch/var expansion) → the browser-serialized rgb(a) string
 * (THREE.Color is unreliable parsing oklch directly, so DOM serialization is the uniform fallback). */
function resolveCssColor(value: string): string {
  if (!value) return '';
  const probe = document.createElement('span');
  probe.style.color = value;
  document.body.appendChild(probe);
  const resolved = window.getComputedStyle(probe).color;
  probe.remove();
  return resolved;
}

/** Read the current theme: .dark class + computed CSS variables (follows any ThemeProvider
 * built-in/custom/enterprise theme — variables are written by apply.ts to root element inline styles). */
function readPalette(): G3DPalette {
  const root = document.documentElement;
  const cs = window.getComputedStyle(root);
  const isDark = root.classList.contains('dark');
  return {
    surface:
      resolveCssColor(cs.getPropertyValue('--background').trim()) ||
      (isDark ? '#141414' : '#ffffff'),
    label:
      resolveCssColor(cs.getPropertyValue('--foreground').trim()) ||
      (isDark ? 'rgba(255,255,255,0.88)' : '#292522'),
    // Official QwenPaw fallback values (warm gray, fits any theme — original values copied as is).
    labelBackground: isDark ? '#2a2622' : '#fffdfb',
    labelBorder: isDark ? 'rgba(255,127,22,0.55)' : '#ffc58f',
    root: '#ff7f16',
    active: isDark ? '#ff8a33' : '#d9650b',
    muted: isDark ? '#57534e' : '#c7bfb8',
    isDark,
  };
}

export function useGraph3DPalette(): G3DPalette {
  const [palette, setPalette] = React.useState<G3DPalette>(SSR_FALLBACK);
  React.useEffect(() => {
    const refresh = () => setPalette(readPalette());
    const root = document.documentElement;
    const mo = new MutationObserver(refresh);
    mo.observe(root, { attributes: true, attributeFilter: ['class', 'style'] });
    // jsdom has no matchMedia (test environment guard; real browsers always have it)
    const mq = typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;
    mq?.addEventListener?.('change', refresh);
    refresh();
    return () => {
      mo.disconnect();
      mq?.removeEventListener?.('change', refresh);
    };
  }, []);
  return palette;
}
