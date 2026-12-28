import { expect, it } from 'vitest';
import { adapterKey, connectionOptions, harnessRuntime, selectHarness, memberSubscription, subscriptionLink, subscriptionProvider } from './native-subscriptions';

it('keeps gateway Codex separate and accepts only the exact OpenAI device page', () => {
  const adapter = memberSubscription('codex-chatgpt')!;
  expect(subscriptionProvider('chatgpt-worker')).toBe(adapter);
  expect(subscriptionProvider('chatgpt-manager')).toBe(adapter);
  const page = 'https://auth.openai.com/codex/device';
  expect(subscriptionLink(adapter, 'login', page)).toBe(page);
  for (const value of [page + '?redirect=bad', page + '/other', 'https://auth.openai.com.invalid/codex/device']) {
    expect(subscriptionLink(adapter, 'login', value)).toBeUndefined();
  }
});

it('only exposes compatible, explicitly registered resource kinds', () => {
  const agy = memberSubscription('antigravity');
  expect(agy).toBeDefined();
  expect(subscriptionProvider('antigravity-manager')).toBe(agy);
  expect(subscriptionProvider('antigravity-worker')).toBe(agy);
  for (const unknown of ['antigravity-other', 'codex', 'codex-manager', 'constructor', '', undefined]) {
    expect(memberSubscription(unknown)).toBeUndefined();
    expect(subscriptionProvider(unknown)).toBeUndefined();
  }
});

it('keeps login and verification links scoped to their own service and action', () => {
  const agy = memberSubscription('antigravity')!;
  const other = { ...agy, login: { origin: 'https://login.example.org', path: '/authorize/' }, verification: undefined };
  const login = 'https://login.example.org/authorize/start';
  expect(subscriptionLink(other, 'login', login)).toBe(login);
  expect(subscriptionLink(agy, 'login', login)).toBeUndefined();
  expect(subscriptionLink(other, 'verification', login)).toBeUndefined();
  for (const value of ['http://login.example.org/authorize/start', 'https://login.example.org@evil.org/authorize/start',
    'https://user@login.example.org/authorize/start', 'https://login.example.org/authorize/../other',
    'https://accounts.google.com/o/oauth2/auth', null]) {
    expect(subscriptionLink(other, 'login', value)).toBeUndefined();
  }
});

it.each(['qwenpaw-chatgpt', 'deepseek-harness-chatgpt'])('binds %s to a Worker browser grant', runtime => {
  const adapter = memberSubscription(runtime)!;
  expect(subscriptionProvider(runtime + '-worker')).toBe(adapter);
  expect(adapter.manager).toBeUndefined();
  const page = 'https://auth.openai.com/api/accounts/authorize?state=' + 'a'.repeat(43) + '&code_challenge_method=S256';
  expect(subscriptionLink(adapter, 'login', page)).toBe(page);
  for (const bad of [page.replace('S256', 'plain'), page.replace('authorize', 'authorize/other'),
    page.replace('openai.com', 'openai.com.example.org'), page + '#other', 'https://auth.openai.com/codex/device']) {
    expect(subscriptionLink(adapter, 'login', bad)).toBeUndefined();
  }
});

it('accepts only the official Qoder device link for a subscription Worker', () => {
  const adapter = memberSubscription('qoder')!;
  expect(subscriptionProvider('qoder-subscription-worker')).toBe(adapter);
  expect(subscriptionProvider('qoder-subscription-manager')).toBeUndefined();
  expect(memberSubscription('qoder-subscription')).toBeUndefined();
  const url = 'https://qoder.com/device/selectAccounts?challenge=a&challenge_method=S256&nonce=c&machine_id=d&client_id=e';
  expect(subscriptionLink(adapter, 'login', url)).toBe(url);
  for (const bad of [url + '#other', url + '&redirect_uri=x', url + '&nonce=d',
    url.replace('nonce=c', 'nonce='), url.replace('qoder.com', 'qoder.com.invalid'), url.replace('Accounts', 'Accounts/sub')]) {
    expect(subscriptionLink(adapter, 'login', bad)).toBeUndefined();
  }
});

it('keeps compatible Harnesses on the selected account without duplicating services', () => {
  for (const runtime of ['codex', 'deepseek-harness', 'qwenpaw']) {
    const options = connectionOptions('worker', runtime);
    expect(options.map(a => a.title)).toEqual(['ChatGPT', 'Qoder', 'Google AI']);
    const adapter = adapterKey(runtime, 'chatgpt');
    expect(options[0].runtime).toBe(adapter);
    expect(harnessRuntime(adapter)).toBe(runtime);
    expect(selectHarness('worker', 'codex-chatgpt', runtime)).toBe(adapter);
  }
  expect(connectionOptions('manager', 'qwenpaw').map(a => a.runtime)).toEqual(['codex-chatgpt', 'antigravity']);
  expect(selectHarness('worker', 'codex-chatgpt', 'hermes')).toBe('hermes');
  expect(adapterKey('antigravity', 'google-ai')).toBe('antigravity');
  expect(() => adapterKey('hermes', 'chatgpt')).toThrow();
});
