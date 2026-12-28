// Only trusted adapters may define authorization destinations. Neither a chat
// message nor a secure-input payload can add a provider or redirect origin.
export type NativeSelection = { nativeModel?: string; nativeEffort?: string };
export type NativeModel = { id: string; name: string; efforts: string[] };
export const effortLabels: Record<string, string> = { low: '低', medium: '中', high: '高', xhigh: '极高', max: '最高（max）', ultra: '超高（ultra）', persistent: '持续（persistent）' };
const commonEfforts = ['low', 'medium', 'high', 'xhigh'];

export interface Subscription {
  // A service can have several runtimes with distinct login flows.
  service: typeof subscriptionServices[number]['id'];
  // When a gateway and subscription share a Harness, only the login adapter changes.
  gatewayRuntime?: string;
  presets: NativeModel[];
  runtime: string;
  deviceLogin?: boolean;
  linkLogin?: boolean;
  accountDefaultsOnly?: boolean;
  browserLogin?: boolean;
  title: string;
  account: string;
  manager?: string;
  worker?: string;
  login: { origin: string; path: string };
  verification?: { origin: string; path: string };
  regionNotice?: string;
}

function browserWorker(runtime: string, gatewayRuntime: string, name: string): Subscription {
  return {
    service: 'chatgpt', gatewayRuntime, runtime, worker: runtime + '-worker', title: name + ' · ChatGPT', account: 'ChatGPT', browserLogin: true,
    presets: [{ id: 'gpt-6.3-astra', name: 'gpt-6.3-astra', efforts: [] }],
    login: { origin: 'https://auth.openai.com', path: '/api/accounts/authorize' },
  };
}

export const subscriptions: readonly Subscription[] = [browserWorker('qwenpaw-chatgpt', 'qwenpaw', 'QwenPaw'),
  browserWorker('deepseek-harness-chatgpt', 'deepseek-harness', 'DeepSeek Harness'), {
  service: 'qoder', runtime: 'qoder', worker: 'qoder-subscription-worker', title: 'Qoder', account: 'Qoder',
  linkLogin: true, accountDefaultsOnly: true, presets: [{ id: 'auto', name: 'Auto', efforts: [] }],
  login: { origin: 'https://qoder.com', path: '/device/selectAccounts' },
}, {
  service: 'antigravity', runtime: 'antigravity',
  title: 'Google Antigravity',
  account: 'Google',
  presets: [
    { id: 'gemini-4-neon', name: 'Gemini Neon', efforts: commonEfforts },
    { id: 'gemini-4-carbon', name: 'Gemini Carbon', efforts: ['low', 'medium', 'high'] },
    { id: 'gemini-helium', name: 'Gemini Helium', efforts: commonEfforts },
    { id: 'gemini-4-hydrogen', name: 'Gemini Hydrogen', efforts: commonEfforts },
  ],
  manager: 'antigravity-manager',
  worker: 'antigravity-worker',
  login: { origin: 'https://accounts.google.com', path: '/o/oauth2/' },
  verification: { origin: 'https://accounts.google.com', path: '/v3/signin/' },
  regionNotice: 'Google 提示当前地区无法使用 Antigravity，请检查 Google 服务条款中的国家/地区版本。',
}, {
  service: 'chatgpt', gatewayRuntime: 'codex', runtime: 'codex-chatgpt',
  title: 'ChatGPT',
  account: 'ChatGPT',
  // Suggestions from the pinned CLI. A signed-in member's catalog takes precedence.
  presets: ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6-astra', 'gpt-6.1-sol', 'gpt-6.1-terra',
    'gpt-6-sol', 'gpt-6-luna', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-5.5']
    .map(id => ({ id, name: id, efforts: [
      ...commonEfforts,
      ...(id === 'gpt-5.5' ? [] : ['max']),
      ...(id === 'gpt-5.5' || id.endsWith('-luna') ? [] : ['ultra']),
      ...(id === 'gpt-6.3-astra' ? ['persistent'] : []),
    ] })),
  manager: 'chatgpt-manager',
  worker: 'chatgpt-worker',
  deviceLogin: true,
  login: { origin: 'https://auth.openai.com', path: '/codex/device' },
}];

export const subscriptionServices = [
  { id: 'chatgpt', title: 'ChatGPT', defaultRuntime: 'codex-chatgpt' },
  { id: 'qoder', title: 'Qoder', defaultRuntime: 'qoder' },
  { id: 'antigravity', title: 'Google Antigravity', defaultRuntime: 'antigravity' },
] as const;

export function memberSubscription(runtime?: string | null) {
  return subscriptions.find(item => item.runtime === runtime);
}

export function harnessRuntime(runtime: string) {
  return memberSubscription(runtime)?.gatewayRuntime ?? runtime;
}

// The forms use a private adapter key for the matching login flow. Only
// Harness and account service cross the member API boundary.
export function adapterKey(runtime: string, subscription?: string) {
  if (runtime === 'qoder-subscription') return 'qoder';
  if (!subscription) return runtime;
  const adapter = subscriptions.find(a => a.service === subscription && harnessRuntime(a.runtime) === runtime);
  if (!adapter) throw new Error('当前版本不支持此运行时和订阅服务组合');
  return adapter.runtime;
}

export function withAdapter<T extends { runtime: string; subscription?: string }>(member: T): T {
  if (!member) return member;
  const { subscription, ...rest } = member;
  return { ...rest, runtime: adapterKey(member.runtime, subscription) } as T;
}

export function connectionFields<T extends { runtime?: string }>(data: T, updating = false) {
  if (!data.runtime) return data;
  const service = memberSubscription(data.runtime)?.service;
  return { ...data, runtime: harnessRuntime(data.runtime), subscription: service ?? (updating ? '' : undefined) };
}

type MemberKind = 'worker' | 'manager';

// Keep a compatible Harness when choosing a service and vice versa. Preserve
// the exact adapter on a no-op, including existing subscription bindings.
export function connectionOptions(kind: MemberKind, runtime = '') {
  const harness = harnessRuntime(runtime);
  return subscriptionServices.flatMap(service => {
    const adapters = subscriptions.filter(a => a.service === service.id && a[kind]);
    const adapter = adapters.find(a => harnessRuntime(a.runtime) === harness)
      ?? adapters.find(a => a.runtime === service.defaultRuntime);
    return adapter ? [{ title: service.title, runtime: adapter.runtime }] : [];
  });
}

export function selectHarness(kind: MemberKind, current: string, harness: string) {
  const subscription = memberSubscription(current);
  if (!subscription) return harness;
  return subscriptions.find(a => a[kind] && a.service === subscription.service &&
    harnessRuntime(a.runtime) === harness)?.runtime ?? harness;
}

export function subscriptionProvider(provider?: string) {
  return provider ? subscriptions.find(item => item.manager === provider || item.worker === provider) : undefined;
}

export function subscriptionLink(adapter: Subscription, action: 'login' | 'verification', raw: unknown) {
  const rule = adapter[action];
  if (!rule || typeof raw !== 'string' || !URL.canParse(raw)) return;
  if (adapter.deviceLogin && raw !== rule.origin + rule.path) return;
  const url = new URL(raw);
  if (adapter.linkLogin) {
    const fields = ['challenge', 'challenge_method', 'nonce', 'machine_id', 'client_id'];
    if (url.pathname !== rule.path || url.hash || raw.length > 4096 ||
      url.searchParams.get('challenge_method') !== 'S256' || url.searchParams.size !== fields.length || fields.some(key => !url.searchParams.get(key))) return;
  }
  if (adapter.browserLogin && (url.pathname !== rule.path || url.hash ||
      !/^[A-Za-z0-9_-]{32,96}$/.test(url.searchParams.get('state') || '') ||
      url.searchParams.get('code_challenge_method') !== 'S256')) return;
  if (url.protocol === 'https:' && url.origin === rule.origin && !url.username && !url.password &&
      url.pathname.startsWith(rule.path)) return url.href;
}

export function selectionLabel(member: NativeSelection & { runtime?: string }) {
  const model = memberSubscription(member.runtime)?.presets.find(m => m.id === member.nativeModel);
  return [model?.name || member.nativeModel || '跟随账号默认模型',
    member.nativeEffort && ('思考强度 ' + (effortLabels[member.nativeEffort] || member.nativeEffort))].filter(Boolean).join(' · ');
}
