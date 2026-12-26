import { expect, it } from 'vitest';
import { memberSubscription, subscriptionProvider } from './native-subscriptions';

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
