import type { ThemeDefinition } from './types';
import { $t } from '@/lib/i18n';

/**
 * Built-in themes.
 *
 * `light` and `dark` are rendered by the CSS custom properties in
 * `src/app/globals.css` (`:root` and `.dark`). `high-contrast` stacks a
 * `.high-contrast` class on top of `dark` and overrides the tokens there as
 * well, so the pre-paint inline script only needs to toggle classes.
 * Custom (user-created) themes instead set inline variables, which win over
 * any stylesheet rule.
 */
export const BUILTIN_THEMES: ThemeDefinition[] = [
  {
    id: 'light',
    name: 'Light',
    get nameZh() { return $t('lib.theme.themes.BUILTIN_THEMES.1'); },
    base: 'light',
    builtin: true,
  },
  {
    id: 'dark',
    name: 'Dark',
    get nameZh() { return $t('lib.theme.themes.BUILTIN_THEMES.2'); },
    base: 'dark',
    builtin: true,
  },
  {
    id: 'high-contrast',
    name: 'High Contrast',
    get nameZh() { return $t('lib.theme.themes.BUILTIN_THEMES.3'); },
    base: 'dark',
    builtin: true,
  },
  {
    id: 'warm',
    name: 'Warm White',
    get nameZh() { return $t('lib.theme.themes.BUILTIN_THEMES.4'); },
    base: 'light',
    builtin: true,
  },
];

export const DEFAULT_THEME_ID = 'light';

export function findBuiltinTheme(id: string): ThemeDefinition | undefined {
  return BUILTIN_THEMES.find((t) => t.id === id);
}

/** All ids that resolve purely via CSS classes (no inline variables). */
export function isBuiltinThemeId(id: string): boolean {
  return BUILTIN_THEMES.some((t) => t.id === id);
}
