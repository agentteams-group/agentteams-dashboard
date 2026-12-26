// Only runtimes explicitly registered here use a member-scoped subscription.
// The Controller independently validates the resource, runtime and adapter.
export const subscriptions = [{
  runtime: 'antigravity',
  title: 'Google Antigravity',
  account: 'Google',
  manager: 'antigravity-manager',
  worker: 'antigravity-worker',
}] as const;

export function memberSubscription(runtime?: string | null) {
  return subscriptions.find(item => item.runtime === runtime);
}

export function subscriptionProvider(provider?: string) {
  return subscriptions.find(item => item.manager === provider || item.worker === provider);
}
