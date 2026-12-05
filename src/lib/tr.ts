import { english } from './dashboard-messages';

const STORAGE_KEY = 'agentteams-dashboard-locale';

/**
 * Translator for code outside React components (label maps, helpers, error
 * messages). Inside components prefer `useDashboardLocale().t`, which also
 * re-renders on a language change. On the server and without a saved
 * preference this returns the Chinese source text.
 */
export function tr(message: string, values?: Record<string, string | number>): string {
  let locale: string | null = null;
  try {
    locale = globalThis.localStorage?.getItem(STORAGE_KEY) ?? null;
  } catch {
    // Storage is disabled: keep the source language.
  }
  const text = locale === 'en' && Object.hasOwn(english, message) ? english[message] : message;
  if (!values) return text;
  return text.replace(/\{(\w+)\}/g, (placeholder, key: string) =>
    Object.hasOwn(values, key) ? String(values[key]) : placeholder);
}
