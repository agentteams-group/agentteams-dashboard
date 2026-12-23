import { describe, expect, it } from 'vitest';
import {
  BUILTIN_MODEL_ALIASES,
  buildModelCandidateCatalog,
  buildModelSelectionOptions,
  describeRouteAuthorization,
  modelOptionsForProvider,
  providerModelPresets,
  MODEL_PRESET_NOTES,
} from './model-catalog';

const providers = [{ name: 'openai', type: 'openai', protocol: 'openai/v1', tokenCount: 1 }];
const routes = [{
  name: 'team-chat',
  pathPredicate: { matchType: 'PRE', matchValue: '/v1/chat/completions' },
  upstreams: [{ provider: 'openai', weight: 100, modelMapping: { 'team-chat': 'gpt-4.1' } }],
  modelPredicates: [{ matchType: 'EXACT', matchValue: 'team-chat' }],
  authConfig: { enabled: true, allowedCredentialTypes: ['key-auth'] },
  fallbackConfigWritable: true,
}];

describe('model-catalog', () => {
  it('keeps existing aliases while including current provider models', () => {
    expect(BUILTIN_MODEL_ALIASES).toContain('deepseek-chat');
    expect(BUILTIN_MODEL_ALIASES).toContain('claude-sonnet-4-6');
    expect(BUILTIN_MODEL_ALIASES).toContain('qwen3.5-plus');
    expect(BUILTIN_MODEL_ALIASES).toContain('MiniMax-M3');
    expect(BUILTIN_MODEL_ALIASES).toContain('MiniMax-M3.1-Flash');
    expect(new Set(BUILTIN_MODEL_ALIASES).size).toBe(BUILTIN_MODEL_ALIASES.length);
  });

  it.each([
    ['openai', 'gpt-6.3-astra'], ['azure', 'gpt-6.3-astra'], ['claude', 'claude-opus-5-6'],
    ['qwen', 'qwen4-max'], ['tokenplan', 'qwen4-max'], ['deepseek', 'deepseek-flash'],
    ['moonshot', 'kimi-k3.1-pro'], ['minimax', 'MiniMax-M4'], ['zhipuai', 'glm-5.4'],
    ['gemini', 'gemini-helium'], ['grok', 'grok-4.7'],
  ])('orders and expires the %s suggestions without duplicating IDs', (provider, first) => {
    const ids = providerModelPresets(provider, new Date('2026-12-23T00:00:00Z'));
    expect(ids[0]).toBe(first);
    expect(new Set(ids).size).toBe(ids.length);
    expect(providerModelPresets(provider, new Date('2027-12-24T00:00:00Z'))).toEqual([]);
  });

  it('keeps expired and retired aliases out of new provider suggestions', () => {
    const now = new Date('2026-12-23T00:00:00Z');
    for (const [provider, id] of [['openai', 'gpt-5-mini'], ['claude', 'claude-haiku-4-5'],
      ['moonshot', 'kimi-k2.5'], ['gemini', 'gemini-4-argon'], ['deepseek', 'deepseek-chat']]) {
      expect(providerModelPresets(provider, now)).not.toContain(id);
      expect(BUILTIN_MODEL_ALIASES).toContain(id);
    }
    expect(providerModelPresets('qwen', now)).toContain('kimi-k2.5');
  });

  it('filters Bailian suggestions by one calendar year in Beijing, including the cutoff day', () => {
    const at = (time: string) => providerModelPresets('qwen', new Date(time));
    expect(at('2027-08-02T15:59:59Z')).toContain('qwen3.8-max');
    expect(at('2027-08-02T16:00:00Z')).not.toContain('qwen3.8-max');
    expect(at('2026-11-30T12:00:00Z')).not.toContain('qwen4-35b-a3b');
    expect(at('2027-12-17T00:00:00Z')).toEqual([]);
  });

  it.each([
    ['minimax', 'MiniMax-M3.1-Flash'],
    ['qwen', 'qwen4-max'],
    ['tokenplan', 'qwen4-max'],
    ['deepseek', 'deepseek-flash'],
    ['moonshot', 'kimi-k3.1-pro'],
    ['zhipuai', 'glm-5.3'],
    ['openai', 'gpt-6.1-sol'],
    ['claude', 'claude-fable-5-2'],
    ['gemini', 'gemini-4-carbon'],
    ['grok', 'grok-4.7'],
  ])('offers current models for %s without mixing provider families', (provider, model) => {
    expect(providerModelPresets(provider, new Date('2026-12-23T00:00:00Z'))).toContain(model);
    expect(BUILTIN_MODEL_ALIASES).toContain(model);
    if (provider !== 'minimax') expect(providerModelPresets(provider)).not.toContain('MiniMax-M3');
  });

  it('preserves manual entry for unknown providers and describes channel constraints', () => {
    expect(providerModelPresets('custom')).toEqual([]);
    expect(providerModelPresets('azure')).toEqual(providerModelPresets('openai'));
    expect(MODEL_PRESET_NOTES['qwen4-max']).toContain('Token Plan');
    expect(MODEL_PRESET_NOTES['qwen4-max-preview']).toContain('按正式版计费');
    expect(MODEL_PRESET_NOTES['gpt-6.1-sol']).toContain('Responses');
  });

  it('does not suggest the retired preview but keeps an existing mapping selectable', () => {
    expect(providerModelPresets('qwen')).not.toContain('qwen4-max-preview');
    expect(providerModelPresets('tokenplan')).not.toContain('qwen4-max-preview');
    expect(BUILTIN_MODEL_ALIASES).not.toContain('qwen4-max-preview');
    const legacyRoute = {
      ...routes[0],
      upstreams: [{ provider: 'openai', weight: 100, modelMapping: { 'team-chat': 'qwen4-max-preview' } }],
    };
    const legacy = buildModelSelectionOptions([legacyRoute], providers).find(option => option.alias === 'team-chat');
    expect(legacy?.kind).toBe('configured');
    expect(legacy?.binding?.targetModel).toBe('qwen4-max-preview');
  });

  it('keeps a passthrough connection selectable without an explicit alias mapping', () => {
    const options = buildModelSelectionOptions([{
      ...routes[0], name: 'default-ai-route', modelPredicates: [],
      upstreams: [{ provider: 'qwen', weight: 100, modelMapping: {} }],
    }], [{ name: 'qwen', type: 'qwen', tokenCount: 1 }]);
    const catalog = buildModelCandidateCatalog(options);
    expect(catalog.providers).toContain('qwen');
    expect(catalog.modelsByProvider.qwen).toContain('qwen3.8-max');
    expect(options.find(option => option.alias === 'qwen3.8-max')?.binding).toMatchObject({
      providerName: 'qwen', available: false, passthrough: true,
    });
  });

  it('combines configured aliases with builtin aliases', () => {
    const options = buildModelSelectionOptions(routes, providers);

    const configured = options.find((option) => option.alias === 'team-chat');
    expect(configured?.kind).toBe('configured');
    expect(configured?.binding?.providerName).toBe('openai');

    const builtin = options.find((option) => option.alias === 'deepseek-chat');
    expect(builtin?.kind).toBe('builtin');

    const duplicates = options.length !== new Set(options.map((option) => option.alias)).size;
    expect(duplicates).toBe(false);
  });

  it('adds a SGLang serving layer without disturbing the alias layer', () => {
    const options = buildModelSelectionOptions(routes, providers, [
      'qwen3.6-27b-fp8',
      'local-llama-70b',
    ]);

    expect(options.find((option) => option.alias === 'qwen3.6-27b-fp8')?.kind).toBe('sglang');
    expect(options.find((option) => option.alias === 'local-llama-70b')?.kind).toBe('sglang');
    // Alias layer untouched.
    expect(options.find((option) => option.alias === 'team-chat')?.kind).toBe('configured');
    expect(options.find((option) => option.alias === 'deepseek-chat')?.kind).toBe('builtin');
  });

  it('keeps the alias layer on SGLang name collision (configured and builtin win)', () => {
    const options = buildModelSelectionOptions(routes, providers, [
      'team-chat', // collides with a configured alias
      'deepseek-chat', // collides with a builtin alias
      'qwen3.6-27b-fp8',
    ]);

    expect(options.filter((option) => option.alias === 'team-chat')).toHaveLength(1);
    expect(options.find((option) => option.alias === 'team-chat')?.kind).toBe('configured');
    expect(options.find((option) => option.alias === 'deepseek-chat')?.kind).toBe('builtin');
    expect(options.find((option) => option.alias === 'qwen3.6-27b-fp8')?.kind).toBe('sglang');
  });

  it('dedupes and filters empty SGLang ids', () => {
    const options = buildModelSelectionOptions([], [], ['dup-model', 'dup-model', '', 'solo-model']);

    expect(options.filter((option) => option.alias === 'dup-model')).toHaveLength(1);
    expect(options.find((option) => option.alias === 'solo-model')?.kind).toBe('sglang');
    expect(options.some((option) => option.alias === '')).toBe(false);
  });
});

describe('model-catalog route authorization (#133)', () => {
  it('carries the resolving route auth summary onto configured options', () => {
    const options = buildModelSelectionOptions(
      [{ ...routes[0], authConfig: { enabled: true, allowedCredentialTypes: ['key-auth'], allowedConsumers: ['worker-alpha', 'manager'] } }],
      providers,
    );

    const option = options.find((item) => item.alias === 'team-chat');
    expect(option?.routeAuth).toEqual({ enabled: true, allowedConsumers: ['worker-alpha', 'manager'] });
  });

  it('marks auth-disabled routes as unrestricted', () => {
    const options = buildModelSelectionOptions(
      [{ ...routes[0], authConfig: { enabled: false, allowedCredentialTypes: [] } }],
      providers,
    );

    expect(options.find((item) => item.alias === 'team-chat')?.routeAuth).toEqual({
      enabled: false,
      allowedConsumers: [],
    });
  });

  it('leaves routeAuth undefined for builtin and sglang options', () => {
    const options = buildModelSelectionOptions(routes, providers, ['qwen-local']);

    expect(options.find((item) => item.alias === 'deepseek-chat')?.routeAuth).toBeUndefined();
    expect(options.find((item) => item.alias === 'qwen-local')?.routeAuth).toBeUndefined();
  });
});

describe('describeRouteAuthorization', () => {
  it('returns null when the route is unknown', () => {
    expect(describeRouteAuthorization(undefined)).toBeNull();
  });

  it('describes unrestricted, unbounded and bounded auth in order', () => {
    expect(describeRouteAuthorization({ enabled: false, allowedConsumers: [] }))
      .toBe('路由未启用认证（无 Consumer 限制）');
    expect(describeRouteAuthorization({ enabled: true, allowedConsumers: [] }))
      .toBe('已启用认证，未限定 Consumer');
    expect(describeRouteAuthorization({ enabled: true, allowedConsumers: ['worker-a', 'worker-b'] }))
      .toBe('授权 Consumer：worker-a、worker-b');
  });
});

describe('buildModelCandidateCatalog（provider / model 候选）', () => {
  const options = [
    {
      alias: 'team-chat',
      kind: 'configured' as const,
      binding: {
        requestModelAlias: 'team-chat',
        routeName: 'chat',
        providerName: 'openai',
        targetModel: 'gpt-4.1',
        available: true,
      },
    },
    {
      alias: 'deep-chat',
      kind: 'configured' as const,
      binding: {
        requestModelAlias: 'deep-chat',
        routeName: 'chat',
        providerName: 'deepseek',
        targetModel: 'deepseek-chat',
        available: true,
      },
    },
    { alias: 'qwen3.5-plus', kind: 'builtin' as const },
    { alias: 'qwen-local', kind: 'sglang' as const },
  ];

  it('provider 来自 binding 且去重排序；无绑定 alias 不计入 provider', () => {
    const catalog = buildModelCandidateCatalog(options);

    expect(catalog.providers).toEqual(['deepseek', 'openai']);
    expect(catalog.models).toEqual(['deep-chat', 'qwen-local', 'qwen3.5-plus', 'team-chat']);
  });

  it('按 provider 分桶并给出 alias → provider 反查', () => {
    const catalog = buildModelCandidateCatalog(options);

    expect(catalog.modelsByProvider).toEqual({ openai: ['team-chat'], deepseek: ['deep-chat'] });
    expect(catalog.providerByModel['team-chat']).toBe('openai');
    expect(catalog.providerByModel['qwen-local']).toBeUndefined();
  });

  it('过滤模型候选：命中映射收窄，无映射回退全部', () => {
    const catalog = buildModelCandidateCatalog(options);

    expect(modelOptionsForProvider(catalog, 'openai')).toEqual(['team-chat']);
    // 未配置映射的 provider / 空 provider → 全部候选（不误伤自由输入）。
    expect(modelOptionsForProvider(catalog, 'unknown')).toEqual(catalog.models);
    expect(modelOptionsForProvider(catalog, '')).toEqual(catalog.models);
  });
});
