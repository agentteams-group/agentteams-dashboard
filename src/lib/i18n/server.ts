import { AsyncLocalStorage } from 'node:async_hooks';
import http from 'node:http';
import { localeFromCookie, type Locale } from './config';

/**
 * Run every incoming HTTP request inside a store holding its locale cookie, so
 * the synchronous `$t()` works in SSR, route handlers and the proxy alike.
 */
export function installRequestLocale(): void {
  if (globalThis.__agentteamsRequestLocale) return;
  const store = new AsyncLocalStorage<Locale>();
  globalThis.__agentteamsRequestLocale = store;
  const emit = http.Server.prototype.emit;
  http.Server.prototype.emit = function (this: http.Server, event: string, ...args: unknown[]) {
    if (event !== 'request') return Reflect.apply(emit, this, [event, ...args]);
    const locale = localeFromCookie((args[0] as http.IncomingMessage).headers.cookie);
    return store.run(locale, () => Reflect.apply(emit, this, [event, ...args]));
  } as typeof emit;
}
