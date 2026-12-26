// Only trusted adapters may define authorization destinations. Neither a chat
// message nor a secure-input payload can add a provider or redirect origin.
export interface Subscription {
  runtime: string;
  title: string;
  account: string;
  manager?: string;
  worker?: string;
  login: { origin: string; path: string };
  verification?: { origin: string; path: string };
  regionNotice?: string;
}

export const subscriptions: readonly Subscription[] = [{
  runtime: 'antigravity',
  title: 'Google Antigravity',
  account: 'Google',
  manager: 'antigravity-manager',
  worker: 'antigravity-worker',
  login: { origin: 'https://accounts.google.com', path: '/o/oauth2/' },
  verification: { origin: 'https://accounts.google.com', path: '/v3/signin/' },
  regionNotice: 'Google 提示当前地区无法使用 Antigravity，请检查 Google 服务条款中的国家/地区版本。',
}];

export function memberSubscription(runtime?: string | null) {
  return subscriptions.find(item => item.runtime === runtime);
}

export function subscriptionProvider(provider?: string) {
  return provider ? subscriptions.find(item => item.manager === provider || item.worker === provider) : undefined;
}

export function subscriptionLink(adapter: Subscription, action: 'login' | 'verification', raw: unknown) {
  const rule = adapter[action];
  if (!rule || typeof raw !== 'string' || !URL.canParse(raw)) return;
  const url = new URL(raw);
  if (url.protocol === 'https:' && url.origin === rule.origin && !url.username && !url.password &&
      url.pathname.startsWith(rule.path)) return url.href;
}
