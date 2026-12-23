// Connection suggestions only. Keep saved mappings, route aliases and manual input independent.
import type { AiRoute, LlmProviderResponse } from '@/lib/higress-api';
import { buildModelBindings, listAvailableRequestModelAliases, type AgentTeamsModelBinding } from '@/lib/model-bindings';

type Releases = ReadonlyArray<readonly [id: string, released: string]>;

// Beijing catalog dates. Prioritize current Qwen models, then recent third-party releases.
// https://help.aliyun.com/zh/model-studio/newly-released-models
const BAILIAN_MODEL_PRESETS = [
  ['qwen4-max', '2026-11-16'],
  ['qwen4-35b-a3b', '2026-12-04'],
  ['qwen3.8-max', '2026-08-02'],
  ['qwen3.8-flash', '2026-08-26'],
  ['qwen3.7-max', '2026-05-21'],
  ['qwen3.7-plus', '2026-06-01'],
  ['vanchin/deepseek-v4.1-flash-1214', '2026-12-16'],
  ['deepseek-v4.1-flash-1214', '2026-12-15'],
  ['antdigital/ling-3.2-air', '2026-12-10'],
  ['glm-5.4', '2026-12-04'],
  ['MiniMax/MiniMax-M4', '2026-12-04'],
  ['stepfun/step-5', '2026-12-01'],
  ['kimi-k3.1-pro-prime', '2026-11-19'],
  ['kimi-k3.1-pro', '2026-11-04'],
  ['MiniMax/MiniMax-M3.1-Flash', '2026-10-21'],
  ['xiaomi/mimo-v2.6-pro-ultraspeed', '2026-10-19'],
  ['deepseek-v4.1-flash', '2026-09-13'],
  ['deepseek-v4-pro-0813', '2026-08-14'],
  ['deepseek-v4-pro', '2026-04-24'],
  ['qwen3.6-flash', '2026-04-16'],
  ['qwen3.6-plus', '2026-04-01'],
  ['qwen3.5-plus', '2026-02-15'],
  ['kimi-k2.5', '2026-01-30'],
] as const;

// Review date: 2026-12-23. Dates refer to the model ID, not later alias updates.
// Keep the display order explicit for each channel; never infer IDs from family names.
const RELEASES: Readonly<Record<string, Releases>> = {
  qwen: BAILIAN_MODEL_PRESETS,
  // https://help.aliyun.com/zh/model-studio/token-plan-product-updates
  // Use the underlying model date when the plan does not publish a separate launch date.
  tokenplan: [
    ['qwen4-max', '2026-11-16'], ['qwen4-35b-a3b', '2026-12-17'],
    ['qwen3.8-max', '2026-08-02'], ['qwen3.8-flash', '2026-08-26'],
    ['qwen3.7-max', '2026-05-21'], ['qwen3.7-plus', '2026-06-01'],
    ['deepseek-v4.1-flash-1214', '2026-12-15'], ['kimi-k3.1-pro', '2026-12-08'],
    ['glm-5.4', '2026-12-04'], ['deepseek-v4.1-flash', '2026-10-19'],
    ['deepseek-v4.1-flash-1017', '2026-10-17'], ['glm-5.3', '2026-08-19'],
    ['deepseek-v4-pro-0813', '2026-08-14'], ['deepseek-v4-flash-0731', '2026-08-01'],
    ['glm-5.2', '2026-06-16'], ['deepseek-v4-pro', '2026-04-24'], ['qwen3.6-flash', '2026-04-16'],
  ],
  // https://developers.openai.com/api/docs/changelog
  openai: [
    ['gpt-6.3-astra', '2026-12-11'], ['gpt-6.2-astra', '2026-11-17'], ['gpt-6.2-sol', '2026-11-17'],
    ['gpt-6.1-terra', '2026-10-26'], ['gpt-6.1-sol', '2026-09-29'],
    ['gpt-6-luna', '2026-09-22'], ['gpt-6-sol', '2026-09-22'], ['gpt-6-astra', '2026-09-03'],
    ['gpt-5.4', '2026-03-05'], ['gpt-5.3-codex', '2026-02-05'],
  ],
  // https://platform.claude.com/docs/en/release-notes/overview
  claude: [
    ['claude-opus-5-6', '2026-12-21'], ['claude-sonnet-5-6', '2026-12-21'],
    ['claude-fable-5-2', '2026-11-09'], ['claude-haiku-5-5', '2026-10-07'],
    ['claude-sonnet-5-5', '2026-09-28'], ['claude-opus-5-5', '2026-09-22'],
    ['claude-opus-4-8', '2026-05-28'], ['claude-sonnet-4-6', '2026-02-17'], ['claude-opus-4-6', '2026-02-05'],
  ],
  // https://api-docs.deepseek.com/updates/
  deepseek: [['deepseek-flash', '2026-09-10'], ['deepseek-v4-pro', '2026-04-24']],
  // https://platform.kimi.com/docs/changelog
  moonshot: [
    ['kimi-k3.1-pro', '2026-10-24'],
    ['kimi-k3.1-pro-highspeed', '2026-10-24'], ['kimi-k3', '2026-07-16'],
  ],
  // https://docs.bigmodel.cn/cn/update/new-releases
  zhipuai: [
    ['glm-5.4', '2026-12-02'], ['glm-5.3-flash', '2026-08-26'], ['glm-5.3', '2026-08-19'],
    ['glm-5.2', '2026-06-16'], ['glm-5', '2026-02-12'],
  ],
  // https://platform.minimax.cn/docs/release-notes/models
  minimax: [
    ['MiniMax-M4', '2026-12-03'], ['MiniMax-M4-Highspeed', '2026-12-03'],
    ['MiniMax-M3.1-Flash', '2026-10-19'], ['MiniMax-M3', '2026-06-01'],
    ['MiniMax-M2.7', '2026-03-18'], ['MiniMax-M2.7-highspeed', '2026-03-18'], ['MiniMax-M2.5', '2026-02-12'],
  ],
  // https://ai.google.dev/gemini-api/docs/changelog
  gemini: [
    ['gemini-helium', '2026-12-18'], ['gemini-4-neon', '2026-11-18'], ['gemini-4-hydrogen', '2026-11-12'],
    ['gemini-4-carbon', '2026-11-10'], ['gemini-3.8-flash', '2026-09-02'],
  ],
  // https://docs.x.ai/developers/release-notes
  grok: [['grok-4.7', '2026-09-21'], ['grok-4.6', '2026-08-12']],
};

export function providerModelPresets(type: string, now = new Date()): readonly string[] {
  const provider = type === 'azure' ? 'openai' : type;
  if (!Object.hasOwn(RELEASES, provider)) return [];
  const beijing = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const today = beijing.toISOString().slice(0, 10);
  // Clamp the day to the last day of the target month (e.g. Feb 29 -> Feb 28).
  const cutoff = new Date(Date.UTC(beijing.getUTCFullYear() - 1, beijing.getUTCMonth() + 1, 0));
  cutoff.setUTCDate(Math.min(beijing.getUTCDate(), cutoff.getUTCDate()));
  const start = cutoff.toISOString().slice(0, 10);
  return RELEASES[provider].filter(([, date]) => date >= start && date <= today).map(([id]) => id);
}

// Preserve older aliases for configured routes without suggesting them on new connections.
export const BUILTIN_MODEL_ALIASES: readonly string[] = [
  ...new Set([
    ...Object.entries(RELEASES).filter(([type]) => type !== 'tokenplan' && type !== 'qwen')
      .flatMap(([, models]) => models.map(([id]) => id)),
    ...BAILIAN_MODEL_PRESETS.map(([id]) => id).filter(id => id.startsWith('qwen')),
    'gpt-5-mini', 'gpt-5-nano', 'claude-haiku-4-5', 'deepseek-chat', 'deepseek-reasoner', 'kimi-k2.5', 'gemini-4-argon',
  ]),
];

const RESPONSES_TOOL_NOTE = '该型号的工具调用需使用 Responses API；Chat Completions 配置不能视为已完成 Agent 工具调用适配。';
export const MODEL_PRESET_NOTES: Readonly<Record<string, string>> = {
  'qwen4-max': '千问 4 正式版。百炼按地域选择接入地址；Token Plan 请使用套餐专用 API Key 和套餐接入地址。输出上限：非思考 131,072 Token，思考 262,144 Token；思考档位：low、high、xhigh。',
  'qwen4-max-preview': '旧版 Token Plan 模型 ID，已结束预览。已有请求会转到 qwen4-max 并按正式版计费，新增连接请选择 qwen4-max。',
  'MiniMax-M3': 'MiniMax M3 支持 OpenAI 兼容接口。中国站与国际站分别使用 api.minimax.cn/v1、api.minimax.io/v1，请按 API Key 所属站点配置接入地址。',
  'MiniMax-M3.1-Flash': 'MiniMax M3.1 Flash 支持 OpenAI 兼容接口，始终开启思考。中国站与国际站分别使用 api.minimax.cn/v1、api.minimax.io/v1，请按 API Key 所属站点配置接入地址。',
  'deepseek-flash': 'DeepSeek 官方 API 的 V4.1 Flash ID 为 deepseek-flash；百炼等渠道的模型 ID 可能不同，请按实际接入渠道填写。',
  'kimi-k2.5': 'Kimi 官方平台已下线该型号；已有配置仍保留，新增配置请选 Kimi K3 / K3.1。',
  'gpt-6.3-astra': RESPONSES_TOOL_NOTE,
  'gpt-6.2-astra': RESPONSES_TOOL_NOTE,
  'gpt-6.2-sol': RESPONSES_TOOL_NOTE,
  'gpt-6-astra': RESPONSES_TOOL_NOTE,
  'gpt-6.1-sol': RESPONSES_TOOL_NOTE,
  'gpt-6.1-terra': RESPONSES_TOOL_NOTE,
  'gpt-6-luna': '启用思考的工具调用需使用 Responses API；Chat Completions 工具调用仅支持 reasoning_effort=none。',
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
  if (!auth.enabled) return '路由未启用认证（无 Consumer 限制）';
  if (auth.allowedConsumers.length === 0) return '已启用认证，未限定 Consumer';
  return `授权 Consumer：${auth.allowedConsumers.join('、')}`;
}

/** provider / model 候选目录（选择器与自由输入共用同一份派生结果）。 */
export interface ModelCandidateCatalog {
  /** 网关 provider 名（去重排序）。 */
  providers: string[];
  /** 请求模型 alias（去重排序）。 */
  models: string[];
  /** provider → 该 provider 承载的 alias（供先选 provider 再筛模型）。 */
  modelsByProvider: Record<string, string[]>;
  /** alias → provider（选模型后反查，自动补 provider）。 */
  providerByModel: Record<string, string>;
}

/**
 * 从模型选择项派生 (provider, model) 候选目录。
 *
 * 只收 binding.providerName —— 没有路由映射的 alias（内置模板 / SGLang）
 * 不归属任何 provider，仍留在 models 里供自由输入与模型名选择。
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
 * 当前 provider 下的模型候选：命中映射 → 该 provider 的 alias；无映射
 * （空 provider / 未配置路由）→ 全部候选，不误伤自由输入场景。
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
