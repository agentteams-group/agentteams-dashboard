import { agentteamsApi } from '@/lib/agentteams-api';
import { probeHarnessModel } from '@/lib/probe-harness-model';
import { higressApi, serializeProviderForm, serializeRouteForm } from '@/lib/higress-api';
import { $t } from '@/lib/i18n';

export async function configureManagerModel(
  manager: string,
  input: { model: string; baseUrl?: string; apiKey?: string },
  onProgress: (_message: string) => void,
) {
  const model = input.model.trim();
  if (!model) throw new Error($t('lib.configure-manager-model.configureManagerModel.1'));
  if (input.baseUrl) {
    const name = `onboarding-${manager}`;
    const [providers, routes] = await Promise.all([higressApi.listProviders(), higressApi.listRoutes()]);
    const provider = serializeProviderForm({
      name, type: 'openai', protocol: 'openai/v1', baseUrl: input.baseUrl.trim(),
      tokens: [input.apiKey?.trim() ?? ''], modelMappings: [{ pattern: model, targetModel: model }], pathPrefix: '/v1',
    });
    onProgress($t('lib.configure-manager-model.configureManagerModel.2'));
    if (providers.some((item) => item.name === name)) await higressApi.updateProvider(name, provider);
    else await higressApi.createProvider({ ...provider, name, type: 'openai', tokens: [input.apiKey?.trim() ?? ''] });
    const existing = routes.find((item) => item.name === name);
    const route = serializeRouteForm({
      name, pathPredicate: { matchType: 'PRE', matchValue: '/v1' },
      upstreams: [{ provider: name, weight: 100, modelMappings: [{ pattern: model, targetModel: model }] }],
      modelPredicates: [{ matchType: 'EXACT', matchValue: model }],
      authConfig: { enabled: true, allowedCredentialTypes: ['key-auth'], allowedConsumers: [...new Set([...(existing?.authConfig?.allowedConsumers ?? []), 'manager'])] },
    });
    if (existing) await higressApi.updateRoute(name, route);
    else await higressApi.createRoute(route);
  }
  await agentteamsApi.updateManagerModel(manager, model);
  await agentteamsApi.bindConsumer('manager');
  onProgress($t('lib.configure-manager-model.configureManagerModel.3'));
  // Newly bound gateway credentials propagate asynchronously on first boot.
  const deadline = Date.now() + 90_000;
  for (;;) {
    const result = await probeHarnessModel('managers', manager, onProgress);
    if (result.success) return;
    const message = result.message || $t('lib.configure-manager-model.configureManagerModel.4');
    if (Date.now() >= deadline || !(['authentication', 'model_or_endpoint', 'upstream_unavailable'].includes(result.reason || '') || /HTTP (401|403|404|503)|credentials unavailable/.test(message))) throw new Error(message);
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
}
