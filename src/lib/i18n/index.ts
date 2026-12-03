import en from '@/locales/en.json';
import zhCN from '@/locales/zh-CN.json';
import { DEFAULT_LOCALE, LOCALE_COOKIE, localeFromCookie, type Locale } from './config';

export * from './config';

export type MessageKey = keyof typeof zhCN;

const MESSAGES: Record<Locale, Record<string, string>> = { 'zh-CN': zhCN, en };

/**
 * Active locale. In the browser it comes from the cookie; on the server from the
 * per-request store installed by `instrumentation.ts`. Anything else (build,
 * tests, background jobs) gets the default.
 */
export function getLocale(): Locale {
  if (typeof document !== 'undefined') return localeFromCookie(document.cookie);
  return globalThis.__agentteamsRequestLocale?.getStore() ?? DEFAULT_LOCALE;
}

/**
 * Persist the choice and reload. A reload (rather than a re-render) is what
 * guarantees that module-level constants and server-provided text switch too.
 */
export function setLocale(locale: Locale): void {
  if (locale === getLocale()) return;
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`;
  window.location.reload();
}

/**
 * Fill `{0}` with the matching argument. `{0|task|tasks}` picks a word by
 * whether argument 0 equals 1 (English plurals). Braces that do not reference a
 * supplied argument are literal text.
 */
export function formatMessage(message: string, args: readonly unknown[]): string {
  if (!args.length) return message;
  return message.replace(
    /\{(\d+)(?:\|([^{}|]*)\|([^{}|]*))?\}/g,
    (whole, index: string, one?: string, other?: string) => {
      const i = Number(index);
      if (i >= args.length) return whole;
      if (one !== undefined) return Number(args[i]) === 1 ? one : (other as string);
      return String(args[i]);
    },
  );
}

/** Translate a message key into the active locale. */
export function $t(key: MessageKey, ...args: unknown[]): string {
  const message = MESSAGES[getLocale()][key] ?? MESSAGES[DEFAULT_LOCALE][key] ?? key;
  return formatMessage(message, args);
}
