import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import en from '@/locales/en.json';
import zhCN from '@/locales/zh-CN.json';
import { $t, DEFAULT_LOCALE, formatMessage, getLocale, localeFromCookie, LOCALE_COOKIE } from '.';
import { installRequestLocale } from './server';

const placeholders = (message: string) =>
  [...new Set([...message.matchAll(/\{(\d+)(?:\|[^{}|]*\|[^{}|]*)?\}/g)].map((m) => m[1]))].sort();

afterEach(() => {
  document.cookie = `${LOCALE_COOKIE}=; path=/; max-age=0`;
});

describe('locale files', () => {
  it('cover the same keys, with matching placeholders', () => {
    expect(Object.keys(en)).toEqual(Object.keys(zhCN));
    const mismatched = Object.entries(zhCN).filter(
      ([key, value]) => String(placeholders(value)) !== String(placeholders((en as Record<string, string>)[key])),
    );
    expect(mismatched).toEqual([]);
  });
});

describe('$t', () => {
  it('defaults to zh-CN and follows the locale cookie', () => {
    expect(getLocale()).toBe(DEFAULT_LOCALE);
    expect($t('components.language-switcher.label')).toBe('切换语言');
    document.cookie = `${LOCALE_COOKIE}=en; path=/`;
    expect($t('components.language-switcher.label')).toBe('Change language');
  });

  it('ignores unknown cookie values', () => {
    expect(localeFromCookie(`a=1; ${LOCALE_COOKIE}=fr`)).toBe('zh-CN');
    expect(localeFromCookie(`a=1; ${LOCALE_COOKIE}=en`)).toBe('en');
    expect(localeFromCookie(undefined)).toBe('zh-CN');
  });

  it('fills arguments, picks plurals and leaves other braces alone', () => {
    expect(formatMessage('{1} / {0}', ['a', 'b'])).toBe('b / a');
    expect(formatMessage('{0} {0|task|tasks}', [1])).toBe('1 task');
    expect(formatMessage('{0} {0|task|tasks}', [2])).toBe('2 tasks');
    expect(formatMessage('{0,2} {5} {0}', ['x'])).toBe('{0,2} {5} x');
  });
});

describe('installRequestLocale', () => {
  it('exposes each request cookie to server-side code', async () => {
    installRequestLocale();
    const store = globalThis.__agentteamsRequestLocale!;
    const server = new http.Server();
    const seen: (string | undefined)[] = [];
    server.on('request', () => seen.push(store.getStore()));
    server.emit('request', { headers: { cookie: `${LOCALE_COOKIE}=en` } }, {});
    server.emit('request', { headers: {} }, {});
    expect(seen).toEqual(['en', 'zh-CN']);
    expect(store.getStore()).toBeUndefined();
  });
});
