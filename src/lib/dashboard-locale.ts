'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { english } from './dashboard-messages';

export type DashboardLocale = 'zh-CN' | 'en';
export type DashboardTranslator = (_message: string, _values?: Record<string, string | number>) => string;

export const DEFAULT_LOCALE: DashboardLocale = 'zh-CN';
const STORAGE_KEY = 'agentteams-dashboard-locale';
const LOCALE_CHANGE = 'agentteams:locale-change';
let temporaryLocale: DashboardLocale | undefined;

function getLocale(): DashboardLocale {
  if (temporaryLocale) return temporaryLocale;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'zh-CN') return saved;
  } catch {
    // The preference still works for the current page when storage is disabled.
  }
  return DEFAULT_LOCALE;
}

function subscribe(onChange: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === STORAGE_KEY || event.key === null) onChange();
  }

  window.addEventListener(LOCALE_CHANGE, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(LOCALE_CHANGE, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

function setLocale(locale: DashboardLocale) {
  temporaryLocale = locale;
  try {
    window.localStorage.setItem(STORAGE_KEY, locale);
    temporaryLocale = undefined;
  } catch {
    // Keep the new preference in memory.
  }
  window.dispatchEvent(new Event(LOCALE_CHANGE));
}

export function useDashboardLocale() {
  const locale = useSyncExternalStore(subscribe, getLocale, () => DEFAULT_LOCALE);
  const t = useCallback<DashboardTranslator>((message, values) => {
    const text = locale === 'en' && Object.hasOwn(english, message) ? english[message] : message;
    if (!values) return text;
    return text.replace(/\{(\w+)\}/g, (placeholder, key: string) =>
      Object.hasOwn(values, key) ? String(values[key]) : placeholder);
  }, [locale]);

  return { locale, setLocale, t };
}
