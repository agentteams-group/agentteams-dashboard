import type { AsyncLocalStorage } from 'node:async_hooks';
import type { Locale } from './config';

declare global {
  var __agentteamsRequestLocale: AsyncLocalStorage<Locale> | undefined;
}
