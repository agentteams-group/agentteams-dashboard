// Configuration suggestions, not an account's available-model list. Current
// provider IDs checked against the linked official catalogs on 2026-11-14.
// Existing aliases are retained so upgrading does not discard saved values.

import type { AiRoute, LlmProviderResponse } from '@/lib/higress-api';
import { buildModelBindings, listAvailableRequestModelAliases, type AgentTeamsModelBinding } from '@/lib/model-bindings';
import { $t } from '@/lib/i18n';

export const PROVIDER_MODEL_PRESETS: Readonly<Record<string, readonly string[]>> = {
  // https://developers.openai.com/api/docs/models
  openai: ['gpt-6-astra', 'gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-6-luna', 'gpt-5.4', 'gpt-5.3-codex', 'gpt-5-mini', 'gpt-5-nano'],
  // https://platform.claude.com/docs/en/models/overview
  claude: ['claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-4-6', 'claude-sonnet-4-6', 'claude-haiku-4-5'],
  // https://www.alibabacloud.com/help/en/model-studio/qwen4-max
  qwen: ['qwen4-max', 'qwen3.8-max', 'qwen3.8-flash', 'qwen3.7-max', 'qwen3.7-plus', 'qwen3.6-flash', 'qwen3.6-plus', 'qwen3.5-plus'],
  // https://api-docs.deepseek.com/api/list-models/
  deepseek: ['deepseek-flash', 'deepseek-v4-pro', 'deepseek-chat', 'deepseek-reasoner'],
  // https://platform.kimi.com/docs/models
  moonshot: ['kimi-k3.1-pro', 'kimi-k3.1-pro-highspeed', 'kimi-k3', 'kimi-k2.5'],
  // https://docs.bigmodel.cn/cn/guide/models/text/glm-5.3
  zhipuai: ['glm-5.3', 'glm-5.2', 'glm-5'],
  // https://platform.minimax.cn/docs/guides/text-generation
  minimax: ['MiniMax-M3.1-Flash', 'MiniMax-M3', 'MiniMax-M2.7', 'MiniMax-M2.7-highspeed', 'MiniMax-M2.5'],
  // https://aistudio.google.com/docs/models
  gemini: ['gemini-4-carbon', 'gemini-4-argon', 'gemini-4-hydrogen', 'gemini-3.8-flash'],
  // https://docs.x.ai/developers/models
  grok: ['grok-4.7', 'grok-4.6'],
};

export function providerModelPresets(type: string): readonly string[] {
  if (type === 'tokenplan') return [...(PROVIDER_MODEL_PRESETS.qwen ?? []), 'glm-5.3', 'glm-5.2', 'deepseek-v4-pro'];
  return PROVIDER_MODEL_PRESETS[type === 'azure' ? 'openai' : type] ?? [];
}

// These aliases still require a matching gateway route and provider mapping.
export const BUILTIN_MODEL_ALIASES: readonly string[] = [
  ...new Set(Object.values(PROVIDER_MODEL_PRESETS).flat()),
];

const RESPONSES_TOOL_NOTE = $t('lib.model-catalog.RESPONSES_TOOL_NOTE.1');
export const MODEL_PRESET_NOTES: Readonly<Record<string, string>> = {
  get 'qwen4-max'() { return $t('lib.model-catalog.MODEL_PRESET_NOTES.1'); },
  get 'qwen4-max-preview'() { return $t('lib.model-catalog.MODEL_PRESET_NOTES.2'); },
  get 'MiniMax-M3'() { return $t('lib.model-catalog.MODEL_PRESET_NOTES.3'); },
  get 'MiniMax-M3.1-Flash'() { return $t('lib.model-catalog.MODEL_PRESET_NOTES.4'); },
  get 'deepseek-flash'() { return $t('lib.model-catalog.MODEL_PRESET_NOTES.5'); },
  get 'kimi-k2.5'() { return $t('lib.model-catalog.MODEL_PRESET_NOTES.6'); },
  'gpt-6-astra': RESPONSES_TOOL_NOTE,
  'gpt-6.1-sol': RESPONSES_TOOL_NOTE,
  'gpt-6.1-terra': RESPONSES_TOOL_NOTE,
  get 'gpt-6-luna'() { return $t('lib.model-catalog.MODEL_PRESET_NOTES.7'); },
};

export interface ModelSelectionOption {
  alias: string;
  // configured = resolvable through an existing Higress AI route + provider;
  // builtin = official built-in alias that still needs a route mapping;
  // sglang = model actually served by a reachable SGLang inference server
  // (server-side, configured via AGENTTEAMS_SGLANG_URL).
  kind: 'builtin' | 'configured' | 'sglang';
  binding?: AgentTeamsModelBinding;
  // Authorization summary of the route resolving this alias (configured
  // options only, #133). A resolvable mapping says nothing about whether a
  // given Worker Consumer may call it; this carries the visible half
  // (auth enabled / allowedConsumers) from GET /api/higress/ai-routes.
  routeAuth?: ModelRouteAuthorization;
}

/** Authorization state of the Higress route resolving a model alias (#133). */
export interface ModelRouteAuthorization {
  enabled: boolean;
  allowedConsumers: string[];
}

/**
 * Human-readable authorization summary for a resolving route (#133). Returns
 * null when the route could not be resolved (nothing to describe).
 */
export function describeRouteAuthorization(auth: ModelRouteAuthorization | undefined): string | null {
  if (!auth) return null;
  if (!auth.enabled) return $t('lib.model-catalog.describeRouteAuthorization.1');
  if (auth.allowedConsumers.length === 0) return $t('lib.model-catalog.describeRouteAuthorization.2');
  return $t('lib.model-catalog.describeRouteAuthorization.4', auth.allowedConsumers.join($t('lib.model-catalog.describeRouteAuthorization.3')));
}

/** provider / model candidate catalog (selector and free input share the same derived result). */
export interface ModelCandidateCatalog {
  /** Gateway provider names (deduplicated, sorted). */
  providers: string[];
  /** Request model aliases (deduplicated, sorted). */
  models: string[];
  /** provider → aliases hosted by that provider (for choosing provider first, then filtering models). */
  modelsByProvider: Record<string, string[]>;
  /** alias → provider (reverse lookup after choosing a model, auto-fills provider). */
  providerByModel: Record<string, string>;
}

/**
 * Derive the (provider, model) candidate catalog from model options.
 *
 * Only collect binding.providerName: aliases without a route mapping (built-in templates / SGLang)
 * belong to no provider and stay in models for free input and model name selection.
 */
export function buildModelCandidateCatalog(
  options: readonly ModelSelectionOption[],
): ModelCandidateCatalog {
  const providers = new Set<string>();
  const models = new Set<string>();
  const modelsByProvider: Record<string, string[]> = {};
  const providerByModel: Record<string, string> = {};
  for (const option of options) {
    const alias = option.alias.trim();
    if (!alias) continue;
    models.add(alias);
    const provider = (option.binding?.providerName ?? '').trim();
    if (!provider) continue;
    providers.add(provider);
    const bucket = (modelsByProvider[provider] ??= []);
    if (!bucket.includes(alias)) bucket.push(alias);
    if (!providerByModel[alias]) providerByModel[alias] = provider;
  }
  for (const bucket of Object.values(modelsByProvider)) bucket.sort((a, b) => a.localeCompare(b));
  return {
    providers: [...providers].sort((a, b) => a.localeCompare(b)),
    models: [...models].sort((a, b) => a.localeCompare(b)),
    modelsByProvider,
    providerByModel,
  };
}

/**
 * Model candidates under the current provider: mapping hit → that provider's aliases; no mapping
 * (empty provider / no configured route) → all candidates, so free input is not harmed.
 */
export function modelOptionsForProvider(
  catalog: ModelCandidateCatalog,
  provider: string,
): string[] {
  const key = provider.trim();
  const mapped = key ? catalog.modelsByProvider[key] : undefined;
  return mapped && mapped.length > 0 ? mapped : catalog.models;
}

export function buildModelSelectionOptions(
  routes: AiRoute[],
  providers: LlmProviderResponse[],
  sglangModels: readonly string[] = [],
): ModelSelectionOption[] {
  // Resolve presets through existing passthrough routes as well as explicit aliases.
  const aliases = [...new Set([
    ...BUILTIN_MODEL_ALIASES,
    ...listAvailableRequestModelAliases(routes, providers).map(binding => binding.requestModelAlias),
  ])];
  const providerNames = new Set(providers.map(provider => provider.name));
  const available = buildModelBindings(aliases, routes, providers).filter(binding =>
    binding.available || (binding.passthrough && providerNames.has(binding.providerName)),
  );
  const configuredAliases = new Set(available.map((binding) => binding.requestModelAlias));
  const routesByName = new Map(routes.map((route) => [route.name, route]));
  const aliasLayer: ModelSelectionOption[] = [
    ...available.map((binding) => {
      const route = binding.routeName ? routesByName.get(binding.routeName) : undefined;
      return {
        alias: binding.requestModelAlias,
        kind: binding.available ? 'configured' as const : 'builtin' as const,
        binding,
        routeAuth: route
          ? {
              enabled: route.authConfig?.enabled ?? false,
              allowedConsumers: route.authConfig?.allowedConsumers ?? [],
            }
          : undefined,
      };
    }),
    ...BUILTIN_MODEL_ALIASES
      .filter((alias) => !configuredAliases.has(alias))
      .map((alias) => ({ alias, kind: 'builtin' as const })),
  ];
  // SGLang serving layer: models actually served by the local inference
  // server. On name collision the alias layer (configured + builtin) wins —
  // a routed alias carries binding truth that a bare SGLang id cannot.
  const aliasNames = new Set(aliasLayer.map((option) => option.alias));
  const sglangLayer: ModelSelectionOption[] = [...new Set(sglangModels)]
    .filter((alias) => alias.length > 0 && !aliasNames.has(alias))
    .map((alias) => ({ alias, kind: 'sglang' as const }));
  return [...aliasLayer, ...sglangLayer].sort((left, right) => left.alias.localeCompare(right.alias));
}
