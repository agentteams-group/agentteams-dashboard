export const LOCALES = ['zh-CN', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'zh-CN';
/** Cookie carrying the choice, so the server renders and answers in the same language. */
export const LOCALE_COOKIE = 'agentteams-locale';

export function isLocale(value: unknown): value is Locale {
  return (LOCALES as readonly unknown[]).includes(value);
}

export function localeFromCookie(header: string | null | undefined): Locale {
  const match = header?.match(new RegExp(`(?:^|;\\s*)${LOCALE_COOKIE}=([^;]*)`));
  return isLocale(match?.[1]) ? match[1] : DEFAULT_LOCALE;
}
