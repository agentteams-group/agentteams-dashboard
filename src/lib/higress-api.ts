// Higress Console API Client — AI Provider & Route Management
// All requests go through Next.js API proxy routes to Higress Console
//
// Data-plane context (see the Higress gateway API reference): the ai-proxy
// plugin only matches `/v1/chat/completions` and `/v1/embeddings`. `GET
// /v1/models` is NOT a full OpenAI models-list endpoint in Higress — it is
// only useful as an auth/connectivity probe (401/403 = bad key or not in
// allowedConsumers, 404 = not an ai-proxy route). Embeddings
// (`POST /v1/embeddings`) power memorySearch when configured. MCP servers are
// exposed on the gateway at `/mcp-servers/{name}/mcp` (Streamable HTTP) and
// are authorized per consumer via `consumerAuthInfo`; both MCP and LLM calls
// authenticate with the per-identity consumer `GatewayKey` (key-auth Bearer),
// scoped by `authConfig.allowedConsumers` on the AI route.

import { apiUrl } from '@/lib/api-base';
import { serializeModelRequestParameters, validateModelRequestParameters } from './model-parameters';
import { $t } from '@/lib/i18n';


export interface FallbackConfig {
  enabled?: boolean;
  maxRetries?: number;
  retryOn?: string[];
  retryStatusCodes?: number[];
  fallbacks?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

// ============ Types ============

export interface LlmProvider {
  name: string;
  type: string;           // openai, claude, qwen, deepseek, gemini, ollama, ...
  protocol?: string;      // 'openai/v1' | 'original'
  tokens: string[];       // API keys (multiple for rotation)
  tokenFailoverConfig?: {
    enabled: boolean;
    failureThreshold: number;
    successThreshold: number;
    healthCheckInterval: number;
    healthCheckModel: string;
  };
  rawConfigs?: Record<string, unknown>;
}

export interface LlmProviderResponse {
  gatewayManaged?: boolean;
  name: string;
  type: string;
  protocol?: string;
  tokenCount: number;     // masked: only show count, not actual keys
  tokenFailoverConfig?: LlmProvider['tokenFailoverConfig'];
  rawConfigs?: Record<string, unknown>;
}

export interface AiRouteAuthConfig {
  enabled: boolean;
  allowedCredentialTypes: string[];
  // AgentTeams Controller owns this list and the Dashboard preserves it on edits.
  allowedConsumers?: string[];
}

export interface CreateLlmProviderRequest {
  name: string;
  type: string;
  protocol?: string;
  tokens: string[];
  tokenFailoverConfig?: LlmProvider['tokenFailoverConfig'];
  rawConfigs?: Record<string, unknown>;
}

export interface UpdateLlmProviderRequest {
  type?: string;
  protocol?: string;
  tokens?: string[];
  tokenFailoverConfig?: LlmProvider['tokenFailoverConfig'];
  rawConfigs?: Record<string, unknown>;
}

export interface AiRoute {
  name: string;
  domains?: string[];
  pathPredicate: { matchType: string; matchValue: string };
  upstreams: {
    provider: string;
    weight: number;
    modelMapping?: Record<string, string>;
  }[];
  modelPredicates?: { matchType: string; matchValue: string }[];
  authConfig?: AiRouteAuthConfig;
  fallbackConfig?: Record<string, unknown>;
  fallbackConfigWritable?: boolean;
  cors?: Record<string, unknown>;
  headerControl?: Record<string, unknown>;
}

export interface CreateAiRouteRequest {
  name: string;
  domains?: string[];
  pathPredicate: { matchType: string; matchValue: string };
  upstreams: {
    provider: string;
    weight: number;
    modelMapping?: Record<string, string>;
  }[];
  modelPredicates?: { matchType: string; matchValue: string }[];
  authConfig?: AiRouteAuthConfig;
  fallbackConfig?: Record<string, unknown>;
}

export interface ModelMappingRule {
  pattern: string;
  targetModel: string;
}

export interface ProviderForm {
  name: string;
  type: string;
  protocol: 'openai/v1' | 'original';
  tokens: string[];
  baseUrl?: string;
  pathPrefix?: string;
  tokenFailoverConfig?: LlmProvider['tokenFailoverConfig'];
  modelMappings: ModelMappingRule[];
  originalRawConfigs?: Record<string, unknown>;
  requestParameters?: import('./model-parameters').ModelRequestParameters;
}

export interface RouteUpstreamForm {
  provider: string;
  weight: number;
  modelMappings: ModelMappingRule[];
}

export interface RouteForm {
  name: string;
  pathPredicate: AiRoute['pathPredicate'];
  upstreams: RouteUpstreamForm[];
  modelPredicates: NonNullable<AiRoute['modelPredicates']>;
  authConfig: AiRouteAuthConfig;
  fallbackConfig?: Record<string, unknown>;
}

export function parseFallbackConfig(value: string): { config?: FallbackConfig; error?: string } {
  if (!value.trim()) return { config: {} };
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') {
      return { error: $t('lib.higress-api.parseFallbackConfig.1') };
    }
    const config = parsed as FallbackConfig;
    const errors = validateFallbackConfig(config);
    return errors.length > 0 ? { error: errors[0] } : { config };
  } catch {
    return { error: $t('lib.higress-api.parseFallbackConfig.2') };
  }
}

export function validateFallbackConfig(config: FallbackConfig): string[] {
  const errors: string[] = [];
  if (config.enabled !== undefined && typeof config.enabled !== 'boolean') {
    errors.push($t('lib.higress-api.validateFallbackConfig.1'));
  }
  if (config.maxRetries !== undefined && (!Number.isInteger(config.maxRetries) || config.maxRetries < 0)) {
    errors.push($t('lib.higress-api.validateFallbackConfig.2'));
  }
  if (config.retryOn !== undefined && (!Array.isArray(config.retryOn) || config.retryOn.some((item) => typeof item !== 'string'))) {
    errors.push($t('lib.higress-api.validateFallbackConfig.3'));
  }
  if (config.retryStatusCodes !== undefined && (!Array.isArray(config.retryStatusCodes) || config.retryStatusCodes.some((item) => !Number.isInteger(item)))) {
    errors.push($t('lib.higress-api.validateFallbackConfig.4'));
  }
  if (config.fallbacks !== undefined && (!Array.isArray(config.fallbacks) || config.fallbacks.some((item) => !item || typeof item !== 'object' || Array.isArray(item)))) {
    errors.push($t('lib.higress-api.validateFallbackConfig.5'));
  }
  return errors;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function validateProviderPayload(value: unknown, isUpdate = false): string[] {
  if (!isRecord(value)) return [$t('lib.higress-api.validateProviderPayload.1')];

  const errors: string[] = [];
  if (!isUpdate && (typeof value.name !== 'string' || !value.name.trim())) errors.push($t('lib.higress-api.validateProviderPayload.2'));
  if (!isUpdate && (typeof value.type !== 'string' || !value.type.trim())) errors.push($t('lib.higress-api.validateProviderPayload.3'));
  if (value.type !== undefined && (typeof value.type !== 'string' || !value.type.trim())) errors.push($t('lib.higress-api.validateProviderPayload.4'));
  if (value.protocol !== undefined && value.protocol !== 'openai/v1' && value.protocol !== 'original') errors.push($t('lib.higress-api.validateProviderPayload.5'));
  if (value.tokens !== undefined && (!Array.isArray(value.tokens) || value.tokens.some((token) => typeof token !== 'string' || !token.trim()))) errors.push($t('lib.higress-api.validateProviderPayload.6'));
  if (!isUpdate && (!Array.isArray(value.tokens) || value.tokens.length === 0)) errors.push($t('lib.higress-api.validateProviderPayload.7'));

  if (value.tokenFailoverConfig !== undefined) {
    const config = value.tokenFailoverConfig;
    if (!isRecord(config) || typeof config.enabled !== 'boolean') {
      errors.push($t('lib.higress-api.validateProviderPayload.8'));
    } else if (config.enabled) {
      for (const field of ['failureThreshold', 'successThreshold', 'healthCheckInterval'] as const) {
        if (!Number.isInteger(config[field]) || (config[field] as number) < 1) errors.push($t('lib.higress-api.validateProviderPayload.9', field));
      }
      if (typeof config.healthCheckModel !== 'string' || !config.healthCheckModel.trim()) errors.push($t('lib.higress-api.validateProviderPayload.10'));
    }
  }
  if (value.rawConfigs !== undefined && !isRecord(value.rawConfigs)) errors.push($t('lib.higress-api.validateProviderPayload.11'));
  return errors;
}

export function validateAiRoutePayload(value: unknown, isUpdate = false): string[] {
  if (!isRecord(value)) return [$t('lib.higress-api.validateAiRoutePayload.1')];

  const errors: string[] = [];
  if (!isUpdate && (typeof value.name !== 'string' || !value.name.trim())) errors.push($t('lib.higress-api.validateAiRoutePayload.2'));
  if (!isUpdate && !isRecord(value.pathPredicate)) errors.push($t('lib.higress-api.validateAiRoutePayload.3'));
  if (value.pathPredicate !== undefined && (!isRecord(value.pathPredicate) || typeof value.pathPredicate.matchType !== 'string' || value.pathPredicate.matchType !== 'PRE' || typeof value.pathPredicate.matchValue !== 'string' || !value.pathPredicate.matchValue.trim())) errors.push($t('lib.higress-api.validateAiRoutePayload.4'));
  if (value.modelPredicates !== undefined && (!Array.isArray(value.modelPredicates) || value.modelPredicates.some((predicate) => !isRecord(predicate) || typeof predicate.matchType !== 'string' || !['EQUAL', 'PRE'].includes(predicate.matchType) || typeof predicate.matchValue !== 'string' || !predicate.matchValue.trim()))) errors.push($t('lib.higress-api.validateAiRoutePayload.5'));

  if (!isUpdate && !Array.isArray(value.upstreams)) errors.push($t('lib.higress-api.validateAiRoutePayload.6'));
  if (value.upstreams !== undefined) {
    if (!Array.isArray(value.upstreams) || value.upstreams.length === 0) {
      errors.push($t('lib.higress-api.validateAiRoutePayload.7'));
    } else {
      let totalWeight = 0;
      for (const upstream of value.upstreams) {
        if (!isRecord(upstream) || typeof upstream.provider !== 'string' || !upstream.provider.trim() || !Number.isInteger(upstream.weight) || (upstream.weight as number) < 0 || (upstream.weight as number) > 100) {
          errors.push($t('lib.higress-api.validateAiRoutePayload.8'));
          continue;
        }
        totalWeight += upstream.weight as number;
        if (upstream.modelMapping !== undefined && !isRecord(upstream.modelMapping)) errors.push($t('lib.higress-api.validateAiRoutePayload.9'));
      }
      if (value.upstreams.length > 1 && totalWeight !== 100) errors.push($t('lib.higress-api.validateAiRoutePayload.10'));
    }
  }

  if (value.authConfig !== undefined) {
    const auth = value.authConfig;
    if (!isRecord(auth) || typeof auth.enabled !== 'boolean' || !Array.isArray(auth.allowedCredentialTypes) || auth.allowedCredentialTypes.some((type) => typeof type !== 'string') || (auth.allowedConsumers !== undefined && (!Array.isArray(auth.allowedConsumers) || auth.allowedConsumers.some((consumer) => typeof consumer !== 'string')))) {
      errors.push($t('lib.higress-api.validateAiRoutePayload.11'));
    } else if (auth.enabled && auth.allowedCredentialTypes.length === 0) {
      errors.push($t('lib.higress-api.validateAiRoutePayload.12'));
    }
  }
  if (value.fallbackConfig !== undefined && (!isRecord(value.fallbackConfig) || validateFallbackConfig(value.fallbackConfig as FallbackConfig).length > 0)) errors.push(...(isRecord(value.fallbackConfig) ? validateFallbackConfig(value.fallbackConfig as FallbackConfig) : [$t('lib.higress-api.validateAiRoutePayload.13')]));
  return errors;
}

export function summarizeFallbackConfig(config: FallbackConfig | undefined): string {
  if (!config || Object.keys(config).length === 0) return $t('lib.higress-api.summarizeFallbackConfig.1');
  const parts: string[] = [];
  if (config.enabled === false) parts.push($t('lib.higress-api.summarizeFallbackConfig.2'));
  if (config.maxRetries !== undefined) parts.push($t('lib.higress-api.summarizeFallbackConfig.3', config.maxRetries));
  if (config.fallbacks?.length) parts.push($t('lib.higress-api.summarizeFallbackConfig.4', config.fallbacks.length));
  return parts.length > 0 ? parts.join($t('lib.higress-api.summarizeFallbackConfig.5')) : $t('lib.higress-api.summarizeFallbackConfig.6');
}

export function validateModelMappings(rules: ModelMappingRule[]): string[] {
  const errors: string[] = [];
  const exactPatterns = new Set<string>();
  for (const rule of rules) {
    const pattern = rule.pattern.trim();
    if (!pattern) errors.push($t('lib.higress-api.validateModelMappings.1'));
    if (!rule.targetModel.trim()) errors.push($t('lib.higress-api.validateModelMappings.2'));
    if (pattern && !pattern.includes('*') && !pattern.startsWith('~')) {
      if (exactPatterns.has(pattern)) errors.push($t('lib.higress-api.validateModelMappings.3', pattern));
      exactPatterns.add(pattern);
    }
  }
  return errors;
}

export function serializeModelMappings(rules: ModelMappingRule[]): Record<string, string> {
  return Object.fromEntries(
    rules
      .map((rule) => [rule.pattern.trim(), rule.targetModel.trim()] as const)
      .filter(([pattern, targetModel]) => pattern && targetModel)
  );
}

export function validateProviderForm(form: ProviderForm, isUpdate = false): string[] {
  const errors = validateModelMappings(form.modelMappings);
  if (!isUpdate && !form.name.trim()) errors.push($t('lib.higress-api.validateProviderForm.1'));
  if (!form.type.trim()) errors.push($t('lib.higress-api.validateProviderForm.2'));
  if (['custom', 'tokenplan'].includes(form.type) && !form.baseUrl?.trim()) errors.push($t('lib.higress-api.validateProviderForm.3'));
  if (form.baseUrl?.trim() && form.protocol === 'original' && form.type !== 'openai') errors.push($t('lib.higress-api.validateProviderForm.4'));
  if (form.requestParameters) errors.push(...validateModelRequestParameters(form.requestParameters, form.modelMappings.map((mapping) => mapping.targetModel.trim()).filter(Boolean), form.protocol));
  if (form.baseUrl?.trim()) {
    try {
      const url = new URL(form.baseUrl.trim());
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) errors.push($t('lib.higress-api.validateProviderForm.5'));
    } catch { errors.push($t('lib.higress-api.validateProviderForm.6')); }
  }
  if (!isUpdate && form.tokens.filter(Boolean).length === 0) errors.push($t('lib.higress-api.validateProviderForm.7'));
  const failover = form.tokenFailoverConfig;
  if (failover?.enabled) {
    if (failover.failureThreshold < 1) errors.push($t('lib.higress-api.validateProviderForm.8'));
    if (failover.successThreshold < 1) errors.push($t('lib.higress-api.validateProviderForm.9'));
    if (failover.healthCheckInterval < 1) errors.push($t('lib.higress-api.validateProviderForm.10'));
    if (!failover.healthCheckModel.trim()) errors.push($t('lib.higress-api.validateProviderForm.11'));
  }
  return errors;
}

export function serializeProviderForm(form: ProviderForm, isUpdate = false): CreateLlmProviderRequest | UpdateLlmProviderRequest {
  // Higress's native MiniMax adapter targets the legacy chatcompletion_v2 API.
  // M3 uses MiniMax's current OpenAI-compatible endpoint instead.
  const minimaxCompat = form.type === 'minimax' && form.protocol === 'openai/v1' &&
    (Boolean(form.baseUrl?.trim()) || form.modelMappings.some((mapping) => /^MiniMax-M3(?:\.|$)/.test(mapping.targetModel.trim())));
  const baseUrl = form.baseUrl?.trim() || (minimaxCompat ? MINIMAX_BASE_URL : '');
  const rawConfigs: Record<string, unknown> = {
    ...form.originalRawConfigs,
    ...(baseUrl ? { openaiCustomUrl: baseUrl } : {}),
    ...(form.pathPrefix && form.pathPrefix !== '/v1' ? { pathPrefix: form.pathPrefix } : {}),
    ...(form.modelMappings.length > 0 ? { modelMapping: serializeModelMappings(form.modelMappings) } : {}),
  };
  // The Console includes its derived identity/protocol fields in rawConfigs.
  // The outer provider owns these values; never replay stale ones on edits.
  for (const key of ['apiTokens', 'id', 'type', 'protocol']) delete rawConfigs[key];
  // Preserve unrelated provider options while allowing controlled fields to be
  // cleared. In particular, retaining an old modelMapping would resurrect a
  // model the user just removed from the connection.
  if (form.originalRawConfigs) {
    if (!baseUrl) delete rawConfigs.openaiCustomUrl;
    delete rawConfigs.openaiCustomServicePort;
    if (!form.pathPrefix || form.pathPrefix === '/v1') delete rawConfigs.pathPrefix;
    rawConfigs.modelMapping = serializeModelMappings(form.modelMappings);
  }
  if (form.requestParameters) rawConfigs.customSettings = serializeModelRequestParameters(rawConfigs.customSettings, form.requestParameters);
  const common = {
    type: minimaxCompat || form.type === 'custom' || form.type === 'tokenplan' || (Boolean(baseUrl) && form.protocol === 'openai/v1') ? 'openai' : form.type.trim(),
    protocol: form.protocol,
    ...(form.tokens.filter(Boolean).length > 0 ? { tokens: form.tokens.map((token) => token.trim()).filter(Boolean) } : {}),
    ...(form.tokenFailoverConfig ? { tokenFailoverConfig: form.tokenFailoverConfig } : {}),
    ...(Object.keys(rawConfigs).length > 0 ? { rawConfigs } : {}),
  };
  return isUpdate ? common : { ...common, name: form.name.trim(), tokens: common.tokens ?? [] };
}

export function validateRouteForm(form: RouteForm, providerNames: string[]): string[] {
  const errors: string[] = [];
  if (!form.name.trim()) errors.push($t('lib.higress-api.validateRouteForm.1'));
  if (!form.pathPredicate.matchValue.trim()) errors.push($t('lib.higress-api.validateRouteForm.2'));
  if (form.upstreams.length === 0) errors.push($t('lib.higress-api.validateRouteForm.3'));
  if (form.upstreams.length > 1 && form.upstreams.reduce((sum, upstream) => sum + upstream.weight, 0) !== 100) {
    errors.push($t('lib.higress-api.validateRouteForm.4'));
  }
  const seenProviders = new Set<string>();
  const duplicateProviders = new Set<string>();
  for (const upstream of form.upstreams) {
    if (!upstream.provider) continue;
    if (seenProviders.has(upstream.provider)) duplicateProviders.add(upstream.provider);
    seenProviders.add(upstream.provider);
  }
  for (const duplicate of duplicateProviders) errors.push($t('lib.higress-api.validateRouteForm.5', duplicate));
  for (const upstream of form.upstreams) {
    if (!providerNames.includes(upstream.provider)) errors.push($t('lib.higress-api.validateRouteForm.6', upstream.provider));
    errors.push(...validateModelMappings(upstream.modelMappings));
  }
  for (const predicate of form.modelPredicates) {
    if (!predicate.matchValue.trim()) errors.push($t('lib.higress-api.validateRouteForm.7'));
  }
  if (form.authConfig.enabled && form.authConfig.allowedCredentialTypes.length === 0) {
    errors.push($t('lib.higress-api.validateRouteForm.8'));
  }
  return errors;
}

// Higress SDK enum RoutePredicateTypeEnum uses EQUAL/PRE/REGULAR names.
// The swagger @Schema doc ("EXACT","PRE","REGEX") is misleading: those are
// annotation prefixes, not the wire values. So we map the UI's "EXACT"
// (exact match) to EQUAL on the wire, and the UI never emits REGEX/REGULAR.
// The AI route API also REQUIRES pathPredicate.matchType === "PRE"
// (AiRoute.validate throws "pathPredicate must be of type PRE." otherwise)
// and AiModelPredicate rejects REGULAR entirely.
function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function unescapeRegex(value: string): string {
  return value.replace(/\\([.*+?^${}()|[\]\\])/g, '$1');
}

export function normalizeMatchTypeForApi(
  matchType: string,
  matchValue: string,
): { matchType: string; matchValue: string } {
  if (matchType === 'EXACT') {
    return { matchType: 'EQUAL', matchValue };
  }
  return { matchType, matchValue };
}

export function restoreMatchTypeFromApi(
  matchType: string,
  matchValue: string,
): { matchType: string; matchValue: string } {
  if (matchType === 'EQUAL') {
    return { matchType: 'EXACT', matchValue };
  }
  // Legacy data written as an anchored REGEX (^...$) is still rendered as EXACT.
  if (
    matchType === 'REGEX' &&
    matchValue.length >= 2 &&
    matchValue.startsWith('^') &&
    matchValue.endsWith('$')
  ) {
    const unescaped = unescapeRegex(matchValue.slice(1, -1));
    if (`^${escapeRegex(unescaped)}$` === matchValue) {
      return { matchType: 'EXACT', matchValue: unescaped };
    }
  }
  return { matchType, matchValue };
}

export function serializeRouteForm(form: RouteForm): CreateAiRouteRequest {
  // pathPredicate is always PRE on the wire: Higress AI routes reject every
  // other match type with "pathPredicate must be of type PRE."
  const pathPredicate = { matchType: 'PRE' as const, matchValue: form.pathPredicate.matchValue.trim() };
  return {
    name: form.name.trim(),
    pathPredicate,
    upstreams: form.upstreams.map((upstream) => ({
      provider: upstream.provider,
      weight: upstream.weight,
      modelMapping: serializeModelMappings(upstream.modelMappings),
    })),
    modelPredicates: form.modelPredicates.map((predicate) =>
      normalizeMatchTypeForApi(predicate.matchType, predicate.matchValue),
    ),
    authConfig: {
      enabled: form.authConfig.enabled,
      allowedCredentialTypes: [...form.authConfig.allowedCredentialTypes],
      ...(form.authConfig.allowedConsumers ? { allowedConsumers: [...form.authConfig.allowedConsumers] } : {}),
    },
    ...(form.fallbackConfig ? { fallbackConfig: form.fallbackConfig } : {}),
  };
}

// Supported provider types with display labels
export const PROVIDER_TYPES = [
  { value: 'qwen', get label() { return $t('lib.higress-api.PROVIDER_TYPES.1'); } },
  { value: 'deepseek', label: 'DeepSeek' },
  { value: 'moonshot', get label() { return $t('lib.higress-api.PROVIDER_TYPES.2'); } },
  { value: 'minimax', label: 'MiniMax' },
  { value: 'zhipuai', get label() { return $t('lib.higress-api.PROVIDER_TYPES.3'); } },
  { value: 'openai', label: 'OpenAI' },
  { value: 'azure', label: 'Azure OpenAI' },
  { value: 'claude', label: 'Anthropic Claude' },
  { value: 'tokenplan', get label() { return $t('lib.higress-api.PROVIDER_TYPES.4'); } },
  { value: 'gemini', label: 'Google Gemini' },
  { value: 'groq', label: 'Groq' },
  { value: 'grok', label: 'Grok (xAI)' },
  { value: 'openrouter', label: 'OpenRouter' },
  { value: 'ollama', get label() { return $t('lib.higress-api.PROVIDER_TYPES.5'); } },
  { value: 'vllm', label: 'vLLM' },
  { value: 'baichuan', get label() { return $t('lib.higress-api.PROVIDER_TYPES.6'); } },
  { value: 'yi', get label() { return $t('lib.higress-api.PROVIDER_TYPES.7'); } },
  { value: 'baidu', get label() { return $t('lib.higress-api.PROVIDER_TYPES.8'); } },
  { value: 'hunyuan', get label() { return $t('lib.higress-api.PROVIDER_TYPES.9'); } },
  { value: 'stepfun', get label() { return $t('lib.higress-api.PROVIDER_TYPES.10'); } },
  { value: 'spark', get label() { return $t('lib.higress-api.PROVIDER_TYPES.11'); } },
  { value: 'mistral', label: 'Mistral AI' },
  { value: 'cohere', label: 'Cohere' },
  { value: 'doubao', get label() { return $t('lib.higress-api.PROVIDER_TYPES.12'); } },
  { value: 'together-ai', label: 'Together AI' },
  { value: 'github', label: 'GitHub Models' },
  { value: 'bedrock', label: 'AWS Bedrock' },
  { value: 'vertex', label: 'Google Vertex AI' },
  { value: 'cloudflare', label: 'Cloudflare Workers AI' },
  { value: 'coze', label: 'Coze' },
  { value: 'custom', get label() { return $t('lib.higress-api.PROVIDER_TYPES.13'); } },
] as const;

// Provider types that need a custom base URL
export const MINIMAX_BASE_URL = 'https://api.minimax.cn/v1';

export const PROVIDER_BASE_URLS: Readonly<Record<string, string>> = {
  openai: 'https://api.openai.com/v1',
  qwen: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  tokenplan: 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
  deepseek: 'https://api.deepseek.com/v1',
  moonshot: 'https://api.moonshot.cn/v1',
  zhipuai: 'https://open.bigmodel.cn/api/paas/v4',
  minimax: MINIMAX_BASE_URL,
  openrouter: 'https://openrouter.ai/api/v1',
  groq: 'https://api.groq.com/openai/v1',
  grok: 'https://api.x.ai/v1',
  ollama: 'http://localhost:11434/v1',
  vllm: 'http://localhost:8000/v1',
};

export function modelProviderType(provider: LlmProviderResponse): string {
  const baseUrl = provider.rawConfigs?.openaiCustomUrl;
  if (provider.type === 'openai' && typeof baseUrl === 'string') {
    try {
      const host = new URL(baseUrl).hostname;
      if (['api.minimax.cn', 'api.minimax.io'].includes(host)) return 'minimax';
      if (host === 'token-plan.cn-beijing.maas.aliyuncs.com') return 'tokenplan';
      for (const type of ['qwen', 'deepseek', 'moonshot', 'zhipuai', 'openrouter', 'groq', 'grok']) {
        if (host === new URL(PROVIDER_BASE_URLS[type]).hostname) return type;
      }
      if (host !== new URL(PROVIDER_BASE_URLS.openai).hostname && provider.protocol !== 'original') return 'custom';
    } catch { /* Retain the declared type for unrecognized custom URLs. */ }
  }
  return provider.type;
}

export const PROVIDERS_NEED_BASE_URL = new Set([
  'openai', 'ollama', 'vllm', 'openrouter', 'minimax',
]);

// ============ Client ============

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(apiUrl(path), {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(data.error || $t('lib.higress-api.request.1', res.status));
  }
  return res.json();
}

export const higressApi = {
  // ---- AI Providers ----
  listProviders: (): Promise<LlmProviderResponse[]> =>
    request<{ providers: LlmProviderResponse[] }>('/api/higress/ai-providers')
      .then((r) => r.providers ?? []),

  getProvider: (name: string): Promise<LlmProviderResponse> =>
    request<LlmProviderResponse>(`/api/higress/ai-providers/${encodeURIComponent(name)}`),

  createProvider: (data: CreateLlmProviderRequest): Promise<LlmProviderResponse> =>
    request<LlmProviderResponse>('/api/higress/ai-providers', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateProvider: (name: string, data: UpdateLlmProviderRequest): Promise<LlmProviderResponse> =>
    request<LlmProviderResponse>(`/api/higress/ai-providers/${encodeURIComponent(name)}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  deleteProvider: (name: string): Promise<void> =>
    request<{ success: boolean }>(`/api/higress/ai-providers/${encodeURIComponent(name)}`, {
      method: 'DELETE',
    }).then(() => undefined),

  // ---- AI Routes ----
  listRoutes: (): Promise<AiRoute[]> =>
    request<{ routes: AiRoute[]; fallbackConfigWritable?: boolean }>('/api/higress/ai-routes')
      .then((r) => (r.routes ?? []).map((route) => ({
        ...route,
        pathPredicate: {
          ...route.pathPredicate,
          ...restoreMatchTypeFromApi(route.pathPredicate.matchType, route.pathPredicate.matchValue),
        },
        modelPredicates: (route.modelPredicates ?? []).map((predicate) => ({
          ...predicate,
          ...restoreMatchTypeFromApi(predicate.matchType, predicate.matchValue),
        })),
        fallbackConfigWritable: r.fallbackConfigWritable === true,
      }))),

  getRoute: (name: string): Promise<AiRoute> =>
    request<AiRoute>(`/api/higress/ai-routes/${encodeURIComponent(name)}`).then((route) => ({
      ...route,
      pathPredicate: {
        ...route.pathPredicate,
        ...restoreMatchTypeFromApi(route.pathPredicate.matchType, route.pathPredicate.matchValue),
      },
      modelPredicates: (route.modelPredicates ?? []).map((predicate) => ({
        ...predicate,
        ...restoreMatchTypeFromApi(predicate.matchType, predicate.matchValue),
      })),
    })),

  createRoute: (data: CreateAiRouteRequest): Promise<AiRoute> =>
    request<AiRoute>('/api/higress/ai-routes', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateRoute: (name: string, data: Partial<CreateAiRouteRequest>): Promise<AiRoute> =>
    request<AiRoute>(`/api/higress/ai-routes/${encodeURIComponent(name)}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  deleteRoute: (name: string): Promise<void> =>
    request<{ success: boolean }>(`/api/higress/ai-routes/${encodeURIComponent(name)}`, {
      method: 'DELETE',
    }).then(() => undefined),
};
