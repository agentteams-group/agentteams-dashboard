'use client';

import { NativeSelect } from '@/components/ui/native-select';
import { OverflowText } from '@/components/dashboard/overflow-text';
import { useState, useCallback, useRef, type ReactNode } from 'react';
import { AlertTriangle, ArrowLeftRight, ArrowRight, ChevronDown, ChevronRight, Clock, Gauge, Globe, Info, Key, Link2, Loader2, Monitor, Pencil, Play, Plus, Route, Save, Server, ToggleLeft, ToggleRight, Trash2, Users, Zap } from 'lucide-react';
import { SectionHeader } from '@/components/dashboard/section-header';
import { InfoTip } from '@/components/dashboard/info-tip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Combobox } from '@/components/ui/combobox';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  useAiRoutes,
  useCreateAiRoute,
  useCreateModel,
  useDeleteAiRoute,
  useDeleteModel,
  useModels,
  useUpdateAiRoute,
  useUpdateModel,
} from '@/hooks/use-agentteams-models';
import { useConsumers } from '@/hooks/use-agentteams-consumers';
import { useCreateConsumer, useDeleteConsumer, useBindConsumer } from '@/hooks/use-agentteams-mutations';
import {
  parseFallbackConfig,
  PROVIDER_BASE_URLS,
  PROVIDER_TYPES,
  modelProviderType,
  serializeProviderForm,
  serializeRouteForm,
  summarizeFallbackConfig,
  validateProviderForm,
  validateRouteForm,
  type AiRoute,
  type LlmProviderResponse,
  type ModelMappingRule,
  type ProviderForm,
  type RouteForm,
} from '@/lib/higress-api';
import { useHigressConsoleAccess } from '@/hooks/use-higress-console-access';
import { useGatewayRouteCatalog } from '@/hooks/use-gateway-route-catalog';
import { useInfrastructure } from '@/hooks/use-agentteams-infrastructure';
import type { HigressStatus } from '@/lib/agentteams-api';
import { formatErrorMessage } from '@/lib/api-error';
import { toast } from 'sonner';
import { ManagerModelSetup } from './manager-model-setup';
import { ModelProbePolicySettings } from './model-probe-policy-settings';
import { ModelProbeAllowlistPrompt } from './model-probe-allowlist-prompt';
import { MODEL_PRESET_NOTES, providerModelPresets } from '@/lib/model-catalog';
import { commonReasoningEfforts, MODEL_CAPABILITIES, readModelRequestParameters, REASONING_EFFORT_LABELS } from '@/lib/model-parameters';
import type { ModelProbeInput, ModelProbeResult } from '@/lib/model-connection-probe';
import { apiUrl } from '@/lib/api-base';
import { $t } from '@/lib/i18n';

const newProviderForm = (): ProviderForm => ({
  name: '', type: 'openai', protocol: 'openai/v1', baseUrl: PROVIDER_BASE_URLS.openai, tokens: [], modelMappings: [{ pattern: '', targetModel: '' }], pathPrefix: '/v1',
});

const newRouteForm = (providerNames: string[] = [], pathPrefix = '/v1'): RouteForm => ({
  name: '',
  pathPredicate: { matchType: 'PRE', matchValue: pathPrefix },
  // With a single provider the upstream is preselected so creating a route
  // after adding the first provider is a one-click submission.
  upstreams: providerNames.length === 1
    ? [{ provider: providerNames[0], weight: 100, modelMappings: [] }]
    : [{ provider: '', weight: 100, modelMappings: [] }],
  modelPredicates: [],
  authConfig: { enabled: true, allowedCredentialTypes: ['key-auth'] },
});

function mappingRules(value: unknown): ModelMappingRule[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  return Object.entries(value as Record<string, unknown>)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    .map(([pattern, targetModel]) => ({ pattern, targetModel }));
}

function providerToForm(provider: LlmProviderResponse): ProviderForm {
  const rawConfigs = provider.rawConfigs ?? {};
  let baseUrl = typeof rawConfigs.openaiCustomUrl === 'string' ? rawConfigs.openaiCustomUrl : '';
  // Higress separates a custom URL's port into openaiCustomServicePort.
  if (baseUrl && typeof rawConfigs.openaiCustomServicePort === 'number') {
    try {
      const url = new URL(baseUrl);
      if (!url.port) url.port = String(rawConfigs.openaiCustomServicePort);
      baseUrl = url.toString();
    } catch { /* Preserve the original value for the form to display. */ }
  }
  return {
    name: provider.name,
    type: modelProviderType(provider),
    protocol: provider.protocol === 'original' ? 'original' : 'openai/v1',
    tokens: [],
    baseUrl,
    pathPrefix: typeof rawConfigs.pathPrefix === 'string' ? rawConfigs.pathPrefix : '/v1',
    tokenFailoverConfig: provider.tokenFailoverConfig,
    modelMappings: mappingRules(rawConfigs.modelMapping),
    originalRawConfigs: rawConfigs,
  };
}

function routeToForm(route: AiRoute): RouteForm {
  return {
    name: route.name,
    pathPredicate: route.pathPredicate,
    upstreams: route.upstreams.map((upstream) => ({
      provider: upstream.provider,
      weight: upstream.weight,
      modelMappings: mappingRules(upstream.modelMapping),
    })),
    modelPredicates: route.modelPredicates ?? [],
    authConfig: route.authConfig
      ? {
          enabled: Boolean(route.authConfig.enabled),
          allowedCredentialTypes: Array.isArray(route.authConfig.allowedCredentialTypes)
            ? [...route.authConfig.allowedCredentialTypes]
            : [],
          ...(Array.isArray(route.authConfig.allowedConsumers) && route.authConfig.allowedConsumers.length > 0
            ? { allowedConsumers: [...route.authConfig.allowedConsumers] }
            : {}),
        }
      : { enabled: true, allowedCredentialTypes: ['key-auth'] },
    fallbackConfig: route.fallbackConfig,
  };
}

function FormErrors({ errors }: { errors: string[] }) {
  return errors.length > 0 ? <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{errors.map((error) => <p key={error}>{error}</p>)}</div> : null;
}

function MappingEditor({ value, onChange, label, modelOptions, simple = false, onTest, canTest }: { value: ModelMappingRule[]; onChange: (_value: ModelMappingRule[]) => void; label?: string; modelOptions?: readonly string[]; simple?: boolean; onTest?: (_model: string) => void; canTest?: boolean }) {
  if (simple) return <div className="space-y-3">
    <div className="flex items-center justify-between gap-2"><Label>{$t('components.dashboard.sections.models-section.MappingEditor.1')}</Label><Button type="button" variant="outline" size="sm" onClick={() => onChange([...value, { pattern: '', targetModel: '' }])}><Plus className="mr-1 size-3" />{$t('components.dashboard.sections.models-section.MappingEditor.2')}</Button></div>
    {value.length === 0 ? <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.models-section.MappingEditor.3')}</p> : null}
    {value.map((mapping, index) => {
      const capability = MODEL_CAPABILITIES[mapping.targetModel];
      const update = (change: Partial<ModelMappingRule>) => onChange(value.map((item, itemIndex) => itemIndex === index ? { ...item, ...change } : item));
      return <div key={index} className="space-y-2 rounded-md border p-3">
        <Label htmlFor={`connection-model-${index}`}>{$t('components.dashboard.sections.models-section.MappingEditor.4')}</Label>
        <div className="flex min-w-0 items-center gap-2"><Combobox id={`connection-model-${index}`} portal ariaLabel={$t('components.dashboard.sections.models-section.MappingEditor.5')} value={mapping.targetModel} options={modelOptions ?? []} placeholder={$t('components.dashboard.sections.models-section.MappingEditor.6')} className="min-w-0 flex-1" onChange={(targetModel) => update({ targetModel, ...(!mapping.pattern || mapping.pattern === mapping.targetModel ? { pattern: targetModel } : {}) })} />{onTest ? <Button type="button" variant="outline" size="sm" aria-label={$t('components.dashboard.sections.models-section.MappingEditor.8', mapping.targetModel || $t('components.dashboard.sections.models-section.MappingEditor.7'))} disabled={!canTest || !mapping.targetModel.trim()} onClick={() => onTest(mapping.targetModel.trim())}><Play className="mr-1 size-3.5" />{$t('components.dashboard.sections.models-section.MappingEditor.9')}</Button> : null}<Button type="button" variant="ghost" size="icon" aria-label={$t('components.dashboard.sections.models-section.MappingEditor.10')} onClick={() => onChange(value.filter((_, itemIndex) => itemIndex !== index))}><Trash2 className="size-4 text-destructive" /></Button></div>
        {capability ? <div className="flex items-center gap-1"><p className="text-xs leading-5 text-muted-foreground">{$t('components.dashboard.sections.models-section.MappingEditor.12', capability.contextWindow.toLocaleString('en-US'), capability.maxOutputTokens || capability.outputLabel ? $t('components.dashboard.sections.models-section.MappingEditor.11', capability.maxOutputTokens?.toLocaleString('en-US') ?? capability.outputLabel) : '')}</p><InfoTip label={$t('components.dashboard.sections.models-section.MappingEditor.13')}>{$t('components.dashboard.sections.models-section.MappingEditor.14')}</InfoTip></div> : mapping.targetModel ? <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.models-section.MappingEditor.15')}</p> : null}
        {MODEL_PRESET_NOTES[mapping.targetModel] ? mapping.targetModel.startsWith('MiniMax-') ? <InfoTip label={$t('components.dashboard.sections.models-section.MappingEditor.16')}>{MODEL_PRESET_NOTES[mapping.targetModel]}</InfoTip> : <p className="text-xs leading-5 text-muted-foreground break-words">{MODEL_PRESET_NOTES[mapping.targetModel]}</p> : null}
        <details open={Boolean(mapping.pattern && mapping.pattern !== mapping.targetModel) || undefined}><summary className="cursor-pointer text-xs text-muted-foreground">{$t('components.dashboard.sections.models-section.MappingEditor.17')}</summary><div className="mt-2 space-y-1"><Label htmlFor={`connection-alias-${index}`}>{$t('components.dashboard.sections.models-section.MappingEditor.18')}</Label><Input id={`connection-alias-${index}`} aria-label={$t('components.dashboard.sections.models-section.MappingEditor.19')} value={mapping.pattern} placeholder={$t('components.dashboard.sections.models-section.MappingEditor.20')} onChange={(event) => update({ pattern: event.target.value })} /><p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.models-section.MappingEditor.21')}</p></div></details>
      </div>;
    })}
  </div>;
  return <div className="space-y-2">
    <div className="flex items-center justify-between">
      <div>
        <div className="flex items-center gap-1">
          <Label>{label ?? $t('components.dashboard.sections.models-section.MappingEditor.22')}</Label>
          <InfoTip label={$t('components.dashboard.sections.models-section.MappingEditor.23')}>{$t('components.dashboard.sections.models-section.MappingEditor.24')}</InfoTip>
        </div>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={() => onChange([...value, { pattern: '', targetModel: '' }])}><Plus className="mr-1 size-3" />{$t('components.dashboard.sections.models-section.MappingEditor.25')}</Button>
    </div>
    {value.length > 0 && (
      <div className="hidden grid-cols-[1fr_auto_1fr] gap-2 text-xs text-muted-foreground px-1 md:grid">
        <span>{$t('components.dashboard.sections.models-section.MappingEditor.26')}</span>
        <span className="w-6" />
        <span>{$t('components.dashboard.sections.models-section.MappingEditor.27')}</span>
      </div>
    )}
    {value.map((mapping, index) => <div key={index}><div className="flex items-center gap-2">
      <Input aria-label={$t('components.dashboard.sections.models-section.MappingEditor.28')} value={mapping.pattern} placeholder={$t('components.dashboard.sections.models-section.MappingEditor.29')} className="flex-1" onChange={(event) => onChange(value.map((item, itemIndex) => itemIndex === index ? { ...item, pattern: event.target.value } : item))} />
      <ArrowRight className="size-4 text-muted-foreground shrink-0" />
      {modelOptions ? <Combobox portal ariaLabel={$t('components.dashboard.sections.models-section.MappingEditor.30')} value={mapping.targetModel} options={modelOptions} placeholder={$t('components.dashboard.sections.models-section.MappingEditor.31')} className="flex-1" onChange={(targetModel) => onChange(value.map((item, itemIndex) => itemIndex === index ? { ...item, targetModel } : item))} /> : <Input aria-label={$t('components.dashboard.sections.models-section.MappingEditor.32')} value={mapping.targetModel} placeholder={$t('components.dashboard.sections.models-section.MappingEditor.33')} className="flex-1" onChange={(event) => onChange(value.map((item, itemIndex) => itemIndex === index ? { ...item, targetModel: event.target.value } : item))} />}
      <Button type="button" variant="ghost" size="icon" aria-label={$t('components.dashboard.sections.models-section.MappingEditor.34')} onClick={() => onChange(value.filter((_, itemIndex) => itemIndex !== index))}><Trash2 className="size-4 text-destructive" /></Button>
    </div>{modelOptions && MODEL_PRESET_NOTES[mapping.targetModel] ? <p className="mt-1 text-xs leading-5 text-muted-foreground break-words">{MODEL_PRESET_NOTES[mapping.targetModel]}</p> : null}</div>)}
  </div>;
}

async function probeModelConnection(input: ModelProbeInput): Promise<ModelProbeResult> {
  try {
    const response = await fetch(apiUrl('/api/agentteams/models/probe'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
    const result = await response.json().catch(() => null);
    return result && typeof result.success === 'boolean' && typeof result.message === 'string'
      ? result : { success: false, message: typeof result?.error === 'string' ? result.error : $t('components.dashboard.sections.models-section.probeModelConnection.1', response.status) };
  } catch {
    return { success: false, message: $t('components.dashboard.sections.models-section.probeModelConnection.2') };
  }
}

function ModelProbeStatus({ result, onRetry }: { result: ModelProbeResult | null; onRetry?: () => void | Promise<void> }) {
  return result ? <div role="status" className={'flex items-start gap-2 rounded-md border p-3 text-xs leading-5 ' + (result.success ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-400' : 'border-destructive/30 bg-destructive/5 text-destructive')}>
    {result.success ? <Zap className="mt-0.5 size-3.5 shrink-0" /> : <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />}
    {result.code === 'model_probe_host_not_allowed' && result.blockedHost && onRetry ? <ModelProbeAllowlistPrompt host={result.blockedHost} onRetry={onRetry} /> : null}
    <div className="min-w-0 break-words"><p className="font-medium">{result.success ? $t('components.dashboard.sections.models-section.ModelProbeStatus.1') : $t('components.dashboard.sections.models-section.ModelProbeStatus.2')}</p>{!result.success && <p>{$t('components.dashboard.sections.models-section.ModelProbeStatus.3', result.message)}</p>}{result.model || result.latencyMs !== undefined ? <p className="text-muted-foreground">{result.model}{result.latencyMs !== undefined ? ` · ${result.latencyMs} ms` : ''}</p> : null}</div>
  </div> : null;
}

function ConnectionTestDialog({ provider, onClose }: { provider: LlmProviderResponse; onClose: () => void }) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const models = [...new Set(mappingRules(provider.rawConfigs?.modelMapping).map((mapping) => mapping.targetModel).filter(Boolean))];
  const [model, setModel] = useState(models[0] ?? '');
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<ModelProbeResult | null>(null);
  const probeBusyRef = useRef(false);
  const handleTest = async () => { if (probeBusyRef.current) return; probeBusyRef.current = true; setTesting(true); setResult(null); try { const next = await probeModelConnection({ providerName: provider.name, model: model.trim() }); setResult(next); } finally { probeBusyRef.current = false; setTesting(false); } };
  return <Dialog open onOpenChange={(open) => !open && onClose()}><DialogContent className="max-w-[95vw] sm:max-w-md" onOpenAutoFocus={(event) => { event.preventDefault(); titleRef.current?.focus(); }}><DialogHeader><DialogTitle ref={titleRef} tabIndex={-1}>{$t('components.dashboard.sections.models-section.ConnectionTestDialog.1', provider.name)}</DialogTitle><DialogDescription>{$t('components.dashboard.sections.models-section.ConnectionTestDialog.2')}</DialogDescription></DialogHeader>
    <div className="min-w-0 space-y-3 py-2"><Label htmlFor="saved-probe-model">{$t('components.dashboard.sections.models-section.ConnectionTestDialog.3')}</Label><Combobox id="saved-probe-model" portal ariaLabel={$t('components.dashboard.sections.models-section.ConnectionTestDialog.4')} value={model} options={models} disabled={testing} placeholder={$t('components.dashboard.sections.models-section.ConnectionTestDialog.5')} onChange={(next) => { setModel(next); setResult(null); }} />
      <p className="text-xs leading-5 text-muted-foreground">{$t('components.dashboard.sections.models-section.ConnectionTestDialog.6')}</p>
      {testing ? <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" />{$t('components.dashboard.sections.models-section.ConnectionTestDialog.7')}</p> : <ModelProbeStatus result={result} onRetry={handleTest} />}
    </div><DialogFooter><Button variant="outline" onClick={onClose}>{$t('components.dashboard.sections.models-section.ConnectionTestDialog.8')}</Button><Button disabled={testing || !model.trim()} onClick={() => void handleTest()}>{testing ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : <Play className="mr-1 size-3.5" />}{testing ? $t('components.dashboard.sections.models-section.ConnectionTestDialog.9') : $t('components.dashboard.sections.models-section.ConnectionTestDialog.10')}</Button></DialogFooter>
  </DialogContent></Dialog>;
}

function ProviderDialog({ open, provider, onOpenChange }: { open: boolean; provider: LlmProviderResponse | null; onOpenChange: (_open: boolean) => void }) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const create = useCreateModel();
  const update = useUpdateModel();
  const createRoute = useCreateAiRoute();
  const updateRoute = useUpdateAiRoute();
  const { data: routes } = useAiRoutes();
  const [form, setForm] = useState<ProviderForm>(() => provider ? providerToForm(provider) : newProviderForm());
  const [tokenInput, setTokenInput] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ModelProbeResult | null>(null);
  const [lastTestModel, setLastTestModel] = useState('');
  const editing = Boolean(provider);
  const pending = create.isPending || update.isPending;
  const savedForm = provider ? providerToForm(provider) : null;
  const savedEndpointUnchanged = Boolean(savedForm && form.type === savedForm.type && form.protocol === savedForm.protocol && (form.baseUrl ?? '').trim() === (savedForm.baseUrl ?? '').trim());
  const canTest = Boolean(tokenInput.trim() || (provider?.tokenCount && savedEndpointUnchanged)) && !testing && !pending;

  // After creating a provider, wire it into an auto route so Manager/Worker
  // forms can immediately select the configured model aliases. Skipped when the
  // provider is already referenced by a route or when editing, or when no model
  // mappings are configured (empty-predicate routes would match all aliases and
  // cause binding table noise).
  const autoWireProviderRoute = (providerName: string, modelMappings: ModelMappingRule[]) => {
    const routeName = `agentteams-${providerName}`;
    const existing = (routes ?? []).find((route) => route.name === routeName && route.upstreams.length === 1 && route.upstreams[0].provider === providerName);
    if (!existing && (routes ?? []).some((route) => route.upstreams.some((upstream) => upstream.provider === providerName))) return;
    if (modelMappings.length === 0) {
      toast.info($t('components.dashboard.sections.models-section.autoWireProviderRoute.1', providerName));
      return;
    }
    const modelPredicates = modelMappings
      .map((mapping) => ({ matchType: 'EXACT' as const, matchValue: mapping.pattern.trim() }))
      .filter((predicate) => predicate.matchValue && !predicate.matchValue.includes('*') && !predicate.matchValue.startsWith('~'));
    if (existing) {
      updateRoute.mutate({ name: routeName, data: {
        ...existing,
        modelPredicates: modelPredicates.map((predicate) => ({ ...predicate, matchType: 'EQUAL' })),
        upstreams: [{ ...existing.upstreams[0], modelMapping: Object.fromEntries(modelMappings.map((mapping) => [mapping.pattern.trim(), mapping.targetModel.trim()])) }],
      } }, { onError: (error) => toast.error($t('components.dashboard.sections.models-section.autoWireProviderRoute.2', error.message)) });
      return;
    }
    createRoute.mutate(serializeRouteForm({
      name: routeName,
      pathPredicate: { matchType: 'PRE', matchValue: form.pathPrefix || '/v1' },
      upstreams: [{ provider: providerName, weight: 100, modelMappings }],
      modelPredicates,
      authConfig: { enabled: true, allowedCredentialTypes: ['key-auth'] },
    }), {
      onSuccess: () => toast.success($t('components.dashboard.sections.models-section.autoWireProviderRoute.3', routeName)),
      onError: (error) => toast.error($t('components.dashboard.sections.models-section.autoWireProviderRoute.4', error.message)),
    });
  };

  const probeBusyRef = useRef(false);
  const handleTest = async (model: string) => {
    if (probeBusyRef.current) return;
    probeBusyRef.current = true;
    setLastTestModel(model);
    setTestResult(null);
    const token = tokenInput.split(",")[0]?.trim() || "";
    setTesting(true);
    try {
      const result = await probeModelConnection(token ? { model, type: form.type, protocol: form.protocol, token, baseUrl: form.baseUrl || undefined } : { model, providerName: provider?.name });
      setTestResult(result);
    } finally {
      probeBusyRef.current = false;
      setTesting(false);
    }
  };

  const submit = () => {
    const tokens = tokenInput.split(',').map((token) => token.trim()).filter(Boolean);
    const next = { ...form, tokens: tokens.length > 0 ? tokens : form.tokens, modelMappings: form.modelMappings.filter((mapping) => mapping.pattern.trim() || mapping.targetModel.trim()).map((mapping) => ({ ...mapping, pattern: mapping.pattern.trim() || mapping.targetModel.trim() })) };
    const nextErrors = validateProviderForm(next, editing);
    if (nextErrors.length > 0) return setErrors(nextErrors);
    const onSuccess = (result: { gatewayManaged?: boolean }) => {
      onOpenChange(false);
      if (!result.gatewayManaged) autoWireProviderRoute(next.name, next.modelMappings);
    };
    if (provider) update.mutate({ name: provider.name, data: serializeProviderForm(next, true) }, { onSuccess, onError: (error) => setErrors([error.message]) });
    else {
      const payload = serializeProviderForm(next) as Parameters<typeof create.mutate>[0];
      create.mutate(payload, { onSuccess, onError: (error) => setErrors([error.message]) });
    }
  };

  const failover = form.tokenFailoverConfig ?? { enabled: false, failureThreshold: 1, successThreshold: 1, healthCheckInterval: 30, healthCheckModel: '' };
  const modelOptions = providerModelPresets(form.type);
  const modelIds = form.modelMappings.map((mapping) => mapping.targetModel.trim()).filter(Boolean);
  const parameters = form.requestParameters ?? readModelRequestParameters(form.originalRawConfigs?.customSettings, modelIds);
  const efforts = commonReasoningEfforts(modelIds);
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent
      className="max-h-[90vh] max-w-[95vw] overflow-y-auto sm:max-w-2xl"
      onOpenAutoFocus={editing ? (event) => {
        event.preventDefault();
        titleRef.current?.focus();
      } : undefined}
    >
      <DialogHeader>
        <DialogTitle ref={titleRef} tabIndex={-1}>{editing ? $t('components.dashboard.sections.models-section.ProviderDialog.1') + provider?.name : $t('components.dashboard.sections.models-section.ProviderDialog.2')}</DialogTitle>
        <DialogDescription>{$t('components.dashboard.sections.models-section.ProviderDialog.3')}</DialogDescription>
      </DialogHeader>
      <fieldset disabled={pending || testing} className="min-w-0 space-y-4 py-2">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="connection-name">{$t('components.dashboard.sections.models-section.ProviderDialog.4')}</Label>
            <Input id="connection-name" disabled={editing} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder={$t('components.dashboard.sections.models-section.ProviderDialog.5')} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="provider-type">{$t('components.dashboard.sections.models-section.ProviderDialog.6')}</Label>
            <Combobox id="provider-type" portal allowCustom={false} ariaLabel={$t('components.dashboard.sections.models-section.ProviderDialog.7')} value={PROVIDER_TYPES.find((type) => type.value === form.type)?.label ?? form.type} options={PROVIDER_TYPES.map((type) => type.label)} placeholder={$t('components.dashboard.sections.models-section.ProviderDialog.8')} onChange={(label) => {
              const type = PROVIDER_TYPES.find((item) => item.label === label);
              if (type && type.value !== form.type) {
                setForm({ ...form, type: type.value, baseUrl: PROVIDER_BASE_URLS[type.value] ?? '', protocol: 'openai/v1' });
                setTestResult(null);
              }
            }} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="connection-base-url">{$t('components.dashboard.sections.models-section.ProviderDialog.9')}</Label>
          <Input id="connection-base-url" value={form.baseUrl ?? ''} onChange={(event) => { setForm({ ...form, baseUrl: event.target.value }); setTestResult(null); }} placeholder={PROVIDER_BASE_URLS[form.type] ?? 'https://api.example.com/v1'} />
          {form.type === 'minimax' ? <p className="text-xs leading-5 text-muted-foreground break-words">{$t('components.dashboard.sections.models-section.ProviderDialog.10')}</p> : null}
          <p className="text-xs leading-5 text-muted-foreground">{$t('components.dashboard.sections.models-section.ProviderDialog.11')}</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="connection-api-key">{editing ? $t('components.dashboard.sections.models-section.ProviderDialog.12') : $t('components.dashboard.sections.models-section.ProviderDialog.49')}</Label>
          <div className="flex flex-wrap gap-2">
            <Input id="connection-api-key" type="password" autoComplete="off" value={tokenInput} onChange={(event) => { setTokenInput(event.target.value); setTestResult(null); }} className="min-w-0 flex-1" placeholder={$t('components.dashboard.sections.models-section.ProviderDialog.13')} />
          </div>
          <p className="text-xs leading-5 text-muted-foreground">{$t('components.dashboard.sections.models-section.ProviderDialog.16', editing ? $t('components.dashboard.sections.models-section.ProviderDialog.14') + (provider?.tokenCount ?? 0) + $t('components.dashboard.sections.models-section.ProviderDialog.15') : '')}</p>
        </div>
        <MappingEditor simple value={form.modelMappings} modelOptions={modelOptions} onTest={handleTest} canTest={canTest} onChange={(modelMappings) => { setForm({ ...form, modelMappings }); setTestResult(null); }} />
        {editing && !tokenInput.trim() && !savedEndpointUnchanged ? <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.models-section.ProviderDialog.17')}</p> : <p className="text-xs leading-5 text-muted-foreground">{$t('components.dashboard.sections.models-section.ProviderDialog.18')}</p>}
        {testing ? <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" />{$t('components.dashboard.sections.models-section.ProviderDialog.19')}</p> : <ModelProbeStatus result={testResult} onRetry={() => handleTest(lastTestModel)} />}
        <details className="rounded-md border p-3" open={Boolean(form.requestParameters || (Array.isArray(form.originalRawConfigs?.customSettings) && form.originalRawConfigs.customSettings.length)) || undefined}>
          <summary className="cursor-pointer text-sm font-medium">{$t('components.dashboard.sections.models-section.ProviderDialog.20')}</summary>
          <div className="mt-3 space-y-3">
            <p className="text-xs leading-5 text-muted-foreground">{$t('components.dashboard.sections.models-section.ProviderDialog.21')}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="connection-output-tokens">{$t('components.dashboard.sections.models-section.ProviderDialog.22')}</Label>
                <Input id="connection-output-tokens" type="number" min="1" step="1" disabled={form.protocol !== 'openai/v1'} value={parameters.maxTokens} placeholder={$t('components.dashboard.sections.models-section.ProviderDialog.23')} onChange={(event) => setForm({ ...form, requestParameters: { ...parameters, maxTokens: event.target.value } })} />
                <p className="text-xs leading-5 text-muted-foreground">{$t('components.dashboard.sections.models-section.ProviderDialog.24')}</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="connection-reasoning-effort">{$t('components.dashboard.sections.models-section.ProviderDialog.25')}</Label>
                <NativeSelect id="connection-reasoning-effort" className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm" disabled={form.protocol !== 'openai/v1' || (!efforts.length && !parameters.reasoningEffort)} value={parameters.reasoningEffort} onChange={(event) => setForm({ ...form, requestParameters: { ...parameters, reasoningEffort: event.target.value } })}>
                  <option value="">{$t('components.dashboard.sections.models-section.ProviderDialog.26')}</option>
                  {efforts.map((effort) => <option key={effort} value={effort}>{REASONING_EFFORT_LABELS[effort] ?? effort}</option>)}
                  {parameters.reasoningEffort && !efforts.includes(parameters.reasoningEffort) ? <option value={parameters.reasoningEffort}>{$t('components.dashboard.sections.models-section.ProviderDialog.27', parameters.reasoningEffort)}</option> : null}
                </NativeSelect>
                <p className="text-xs leading-5 text-muted-foreground">{efforts.length ? $t('components.dashboard.sections.models-section.ProviderDialog.28') : $t('components.dashboard.sections.models-section.ProviderDialog.29')}</p>
              </div>
            </div>
            <details><summary className="cursor-pointer text-xs text-muted-foreground">{$t('components.dashboard.sections.models-section.ProviderDialog.30')}</summary><div className="mt-2 space-y-1.5">
              <Label htmlFor="connection-output-field">{$t('components.dashboard.sections.models-section.ProviderDialog.31')}</Label>
              <NativeSelect id="connection-output-field" className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm" value={parameters.outputTokenParameter} disabled={form.protocol !== 'openai/v1'} onChange={(event) => setForm({ ...form, requestParameters: { ...parameters, outputTokenParameter: event.target.value as typeof parameters.outputTokenParameter } })}>
                <option value="max_tokens">{$t('components.dashboard.sections.models-section.ProviderDialog.32')}</option><option value="max_completion_tokens">{$t('components.dashboard.sections.models-section.ProviderDialog.33')}</option>
              </NativeSelect>
              <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.models-section.ProviderDialog.34')}</p>
            </div></details>
            {form.protocol !== 'openai/v1' ? <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.models-section.ProviderDialog.35')}</p> : null}
          </div>
        </details>
        <details className="rounded-md border p-3">
          <summary className="cursor-pointer text-sm font-medium">{$t('components.dashboard.sections.models-section.ProviderDialog.36')}</summary>
          <div className="mt-3 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5"><Label htmlFor="connection-protocol">{$t('components.dashboard.sections.models-section.ProviderDialog.37')}</Label><NativeSelect id="connection-protocol" className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm" value={form.protocol} onChange={(event) => { setForm({ ...form, protocol: event.target.value as ProviderForm['protocol'] }); setTestResult(null); }}><option value="openai/v1">{$t('components.dashboard.sections.models-section.ProviderDialog.38')}</option><option value="original">{$t('components.dashboard.sections.models-section.ProviderDialog.39')}</option></NativeSelect></div>
              <div className="space-y-1.5"><Label htmlFor="connection-path">{$t('components.dashboard.sections.models-section.ProviderDialog.40')}</Label><Input id="connection-path" value={form.pathPrefix || '/v1'} onChange={(event) => setForm({ ...form, pathPrefix: event.target.value })} placeholder="/v1" /></div>
            </div>
            <div className="flex items-center gap-2"><Input id="provider-failover" className="size-4" type="checkbox" checked={failover.enabled} onChange={(event) => setForm({ ...form, tokenFailoverConfig: { ...failover, enabled: event.target.checked } })} /><Label htmlFor="provider-failover">{$t('components.dashboard.sections.models-section.ProviderDialog.41')}</Label></div>
            {failover.enabled ? <div className="grid gap-3 sm:grid-cols-2">
              <div><Label htmlFor="connection-failure-threshold">{$t('components.dashboard.sections.models-section.ProviderDialog.42')}</Label><Input id="connection-failure-threshold" type="number" min="1" value={failover.failureThreshold} onChange={(event) => setForm({ ...form, tokenFailoverConfig: { ...failover, failureThreshold: Number(event.target.value) } })} /></div>
              <div><Label htmlFor="connection-success-threshold">{$t('components.dashboard.sections.models-section.ProviderDialog.43')}</Label><Input id="connection-success-threshold" type="number" min="1" value={failover.successThreshold} onChange={(event) => setForm({ ...form, tokenFailoverConfig: { ...failover, successThreshold: Number(event.target.value) } })} /></div>
              <div><Label htmlFor="connection-health-interval">{$t('components.dashboard.sections.models-section.ProviderDialog.44')}</Label><Input id="connection-health-interval" type="number" min="1" value={failover.healthCheckInterval} onChange={(event) => setForm({ ...form, tokenFailoverConfig: { ...failover, healthCheckInterval: Number(event.target.value) } })} /></div>
              <div><Label htmlFor="connection-health-model">{$t('components.dashboard.sections.models-section.ProviderDialog.45')}</Label><Input id="connection-health-model" value={failover.healthCheckModel} onChange={(event) => setForm({ ...form, tokenFailoverConfig: { ...failover, healthCheckModel: event.target.value } })} /></div>
            </div> : null}
          </div>
        </details>
        <FormErrors errors={errors} />
      </fieldset>
      <DialogFooter><Button variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>{$t('components.dashboard.sections.models-section.ProviderDialog.46')}</Button><Button disabled={pending || testing} onClick={submit}>{pending ? <Loader2 className="mr-1 size-4 animate-spin" /> : null}{editing ? $t('components.dashboard.sections.models-section.ProviderDialog.47') : $t('components.dashboard.sections.models-section.ProviderDialog.48')}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}

function RouteDialog({ open, route, providerNames, fallbackConfigWritable, onOpenChange }: { open: boolean; route: AiRoute | null; providerNames: string[]; fallbackConfigWritable: boolean; onOpenChange: (_open: boolean) => void }) {
  const create = useCreateAiRoute();
  const update = useUpdateAiRoute();
  const [form, setForm] = useState<RouteForm>(() => route ? routeToForm(route) : newRouteForm(providerNames));
  const [fallbackJson, setFallbackJson] = useState(() => route?.fallbackConfig ? JSON.stringify(route.fallbackConfig, null, 2) : '');
  const [errors, setErrors] = useState<string[]>([]);
  const editing = Boolean(route);
  const pending = create.isPending || update.isPending;
  const submit = () => {
    const parsedFallback = parseFallbackConfig(fallbackJson);
    const next = { ...form, fallbackConfig: parsedFallback.config };
    const nextErrors = [...validateRouteForm(next, providerNames), ...(parsedFallback.error ? [parsedFallback.error] : [])];
    if (nextErrors.length > 0) return setErrors(nextErrors);
    const payload = serializeRouteForm(next);
    const onSuccess = () => onOpenChange(false);
    if (route) update.mutate({ name: route.name, data: payload }, { onSuccess, onError: (error) => setErrors([error.message]) });
    else create.mutate(payload, { onSuccess, onError: (error) => setErrors([error.message]) });
  };
  const updateUpstream = (index: number, patch: Partial<RouteForm['upstreams'][number]>) => setForm({ ...form, upstreams: form.upstreams.map((upstream, upstreamIndex) => upstreamIndex === index ? { ...upstream, ...patch } : upstream) });
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[90vh] max-w-[95vw] overflow-y-auto sm:max-w-4xl"><DialogHeader><DialogTitle>{editing ? $t('components.dashboard.sections.models-section.RouteDialog.1', route?.name) : $t('components.dashboard.sections.models-section.RouteDialog.2')}</DialogTitle><DialogDescription>{$t('components.dashboard.sections.models-section.RouteDialog.3')}</DialogDescription></DialogHeader><div className="space-y-4 py-2">
    <div className="grid gap-3 md:grid-cols-3"><div><Label>{$t('components.dashboard.sections.models-section.RouteDialog.4')}</Label><Input disabled={editing || pending} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder={$t('components.dashboard.sections.models-section.RouteDialog.5')} /></div><div><Label>{$t('components.dashboard.sections.models-section.RouteDialog.6')}</Label><NativeSelect disabled={pending} className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm" value="PRE"><option value="PRE">{$t('components.dashboard.sections.models-section.RouteDialog.7')}</option></NativeSelect></div><div><Label>{$t('components.dashboard.sections.models-section.RouteDialog.8')}</Label><Input disabled={pending} value={form.pathPredicate.matchValue} onChange={(event) => setForm({ ...form, pathPredicate: { ...form.pathPredicate, matchValue: event.target.value } })} /></div></div>
    <div className="space-y-3 rounded-md border p-3"><div className="flex items-center justify-between"><div className="flex items-center gap-1"><Label>{$t('components.dashboard.sections.models-section.RouteDialog.9')}</Label><InfoTip label={$t('components.dashboard.sections.models-section.RouteDialog.10')}>{$t('components.dashboard.sections.models-section.RouteDialog.11')}</InfoTip></div><Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => setForm({ ...form, upstreams: [...form.upstreams, { provider: '', weight: 0, modelMappings: [] }] })}><Plus className="mr-1 size-3" />{$t('components.dashboard.sections.models-section.RouteDialog.12')}</Button></div>{form.upstreams.map((upstream, index) => { const selectedByOthers = new Set(form.upstreams.filter((_, upstreamIndex) => upstreamIndex !== index).map((item) => item.provider).filter(Boolean)); return <div className="space-y-2 rounded border p-3" key={index}><div className="grid gap-2 md:grid-cols-[1fr_110px_36px]"><NativeSelect aria-label={$t('components.dashboard.sections.models-section.RouteDialog.13')} disabled={pending} className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm" value={upstream.provider} onChange={(event) => updateUpstream(index, { provider: event.target.value })}><option value="">{$t('components.dashboard.sections.models-section.RouteDialog.14')}</option>{providerNames.map((name) => <option key={name} value={name} disabled={selectedByOthers.has(name)}>{name}</option>)}</NativeSelect><Input aria-label={$t('components.dashboard.sections.models-section.RouteDialog.15')} disabled={pending} type="number" min="0" max="100" value={upstream.weight} onChange={(event) => updateUpstream(index, { weight: Number(event.target.value) })} /><Button type="button" variant="ghost" size="icon" disabled={pending || form.upstreams.length === 1} aria-label={$t('components.dashboard.sections.models-section.RouteDialog.16')} onClick={() => setForm({ ...form, upstreams: form.upstreams.filter((_, upstreamIndex) => upstreamIndex !== index) })}><Trash2 className="size-4 text-destructive" /></Button></div><MappingEditor label={$t('components.dashboard.sections.models-section.RouteDialog.17')} value={upstream.modelMappings} onChange={(modelMappings) => updateUpstream(index, { modelMappings })} /></div>; })}</div>
    <div className="space-y-3 rounded-md border p-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1">
          <Label>{$t('components.dashboard.sections.models-section.RouteDialog.18')}</Label>
          <InfoTip label={$t('components.dashboard.sections.models-section.RouteDialog.19')}>
            <span className="block">{$t('components.dashboard.sections.models-section.RouteDialog.20')}</span>
            <span className="mt-1 block">{$t('components.dashboard.sections.models-section.RouteDialog.21')}</span>
            <span className="mt-1 block">{$t('components.dashboard.sections.models-section.RouteDialog.22')}</span>
          </InfoTip>
        </div>
        <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => setForm({ ...form, modelPredicates: [...form.modelPredicates, { matchType: 'EXACT', matchValue: '' }] })}><Plus className="mr-1 size-3" />{$t('components.dashboard.sections.models-section.RouteDialog.23')}</Button>
      </div>
      {form.modelPredicates.length === 0 && (
        <p className="text-xs text-muted-foreground italic">{$t('components.dashboard.sections.models-section.RouteDialog.24')}</p>
      )}
      {form.modelPredicates.map((predicate, index) => <div className="grid gap-2 md:grid-cols-[150px_1fr_36px]" key={index}><NativeSelect aria-label={$t('components.dashboard.sections.models-section.RouteDialog.25')} disabled={pending} className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm" value={predicate.matchType} onChange={(event) => setForm({ ...form, modelPredicates: form.modelPredicates.map((item, itemIndex) => itemIndex === index ? { ...item, matchType: event.target.value } : item) })}><option value="EXACT">{$t('components.dashboard.sections.models-section.RouteDialog.26')}</option><option value="PRE">{$t('components.dashboard.sections.models-section.RouteDialog.27')}</option></NativeSelect><Input aria-label={$t('components.dashboard.sections.models-section.RouteDialog.28')} disabled={pending} value={predicate.matchValue} placeholder={predicate.matchType === 'EXACT' ? $t('components.dashboard.sections.models-section.RouteDialog.29') : $t('components.dashboard.sections.models-section.RouteDialog.30')} onChange={(event) => setForm({ ...form, modelPredicates: form.modelPredicates.map((item, itemIndex) => itemIndex === index ? { ...item, matchValue: event.target.value } : item) })} /><Button type="button" variant="ghost" size="icon" disabled={pending} aria-label={$t('components.dashboard.sections.models-section.RouteDialog.31')} onClick={() => setForm({ ...form, modelPredicates: form.modelPredicates.filter((_, itemIndex) => itemIndex !== index) })}><Trash2 className="size-4 text-destructive" /></Button></div>)}</div>
    <div className="space-y-3 rounded-md border p-3"><div className="flex items-center gap-2"><Input id="route-auth" className="size-4" type="checkbox" checked={form.authConfig.enabled} disabled={pending} onChange={(event) => setForm({ ...form, authConfig: { ...form.authConfig, enabled: event.target.checked } })} /><Label htmlFor="route-auth">{$t('components.dashboard.sections.models-section.RouteDialog.32')}</Label><InfoTip label={$t('components.dashboard.sections.models-section.RouteDialog.33')}>{$t('components.dashboard.sections.models-section.RouteDialog.34')}</InfoTip></div>{form.authConfig.enabled && <div className="flex items-center gap-2"><Input id="key-auth" className="size-4" type="checkbox" checked={form.authConfig.allowedCredentialTypes.includes('key-auth')} disabled={pending} onChange={(event) => setForm({ ...form, authConfig: { ...form.authConfig, allowedCredentialTypes: event.target.checked ? ['key-auth'] : [] } })} /><Label htmlFor="key-auth">{$t('components.dashboard.sections.models-section.RouteDialog.43')}</Label></div>}
      {form.authConfig.enabled && <div className="space-y-2"><div className="flex items-center gap-1"><Label htmlFor="route-consumers">{$t('components.dashboard.sections.models-section.RouteDialog.35')}</Label><InfoTip label={$t('components.dashboard.sections.models-section.RouteDialog.36')}>{$t('components.dashboard.sections.models-section.RouteDialog.37')}</InfoTip></div><ConsumerNamesInput value={form.authConfig.allowedConsumers || []} disabled={pending} onChange={(allowedConsumers) => setForm({ ...form, authConfig: { ...form.authConfig, allowedConsumers } })} /></div>}
    </div>
    <div><Label>{$t('components.dashboard.sections.models-section.RouteDialog.38')}</Label>{fallbackConfigWritable ? <textarea disabled={pending} className="min-h-28 w-full rounded-md border border-input bg-transparent p-3 font-mono text-sm" value={fallbackJson} onChange={(event) => setFallbackJson(event.target.value)} placeholder={'{\n  "maxRetries": 2\n}'} /> : <p className="mt-2 rounded-md border border-border bg-muted/30 p-3 text-sm text-muted-foreground">{$t('components.dashboard.sections.models-section.RouteDialog.39', summarizeFallbackConfig(route?.fallbackConfig))}</p>}</div>
    <FormErrors errors={errors} />
  </div><DialogFooter><Button variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>{$t('components.dashboard.sections.models-section.RouteDialog.40')}</Button><Button disabled={pending} onClick={submit}>{pending && <Loader2 className="mr-1 size-4 animate-spin" />}{editing ? $t('components.dashboard.sections.models-section.RouteDialog.41') : $t('components.dashboard.sections.models-section.RouteDialog.42')}</Button></DialogFooter></DialogContent></Dialog>;
}

function RouteProviderSwitchDialog({ open, route, providers, onOpenChange }: { open: boolean; route: AiRoute | null; providers: LlmProviderResponse[]; onOpenChange: (_open: boolean) => void }) {
  const update = useUpdateAiRoute();
  const currentProviders = route?.upstreams.map((upstream) => upstream.provider) ?? [];
  const candidates = providers.filter((provider) => provider.tokenCount > 0 && !currentProviders.includes(provider.name));
  const [selected, setSelected] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const pending = update.isPending;

  const submit = () => {
    if (!route || !selected) return;
    // Preserve the route structure: keep every upstream (and its model
    // mapping / failover config), only shift weights so the target provider
    // takes 100% of the traffic. Adds the target as a new upstream when it is
    // not part of the route yet.
    // Reuse serializeRouteForm so that modelPredicates matchType is correctly
    // normalised to the API format (EQUAL/PRE) and upstream modelMappings are
    // serialised the same way the form editor does.
    const existing = route.upstreams.some((upstream) => upstream.provider === selected);
    const upstreams = route.upstreams.map((upstream) => ({
      ...upstream,
      weight: upstream.provider === selected ? 100 : 0,
    }));
    if (!existing) {
      upstreams.push({ provider: selected, weight: 100, modelMapping: {} });
    }
    const tempForm: RouteForm = {
      name: route.name,
      pathPredicate: route.pathPredicate,
      upstreams: upstreams.map((u) => ({
        provider: u.provider,
        weight: u.weight,
        modelMappings: mappingRules(u.modelMapping),
      })),
      modelPredicates: route.modelPredicates ?? [],
      authConfig: route.authConfig ?? { enabled: true, allowedCredentialTypes: ['key-auth'] },
      ...(route.fallbackConfig ? { fallbackConfig: route.fallbackConfig } : {}),
    };
    const payload = serializeRouteForm(tempForm);
    update.mutate({
      name: route.name,
      data: { ...payload, domains: route.domains },
    }, {
      onSuccess: () => { onOpenChange(false); setSelected(''); },
      onError: (error) => setErrors([error.message]),
    });
  };

  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-w-[95vw] sm:max-w-md"><DialogHeader><DialogTitle>{$t('components.dashboard.sections.models-section.RouteProviderSwitchDialog.1')}{route?.name}</DialogTitle></DialogHeader><div className="space-y-4 py-2">
    <div className="rounded-md border border-border/50 bg-muted/30 p-3 text-xs text-muted-foreground"><p>{$t('components.dashboard.sections.models-section.RouteProviderSwitchDialog.3', currentProviders.length > 0 ? currentProviders.join($t('components.dashboard.sections.models-section.RouteProviderSwitchDialog.2')) : '-')}</p><InfoTip label={$t('components.dashboard.sections.models-section.RouteProviderSwitchDialog.4')}>{$t('components.dashboard.sections.models-section.RouteProviderSwitchDialog.5')}</InfoTip></div>
    <div><Label>{$t('components.dashboard.sections.models-section.RouteProviderSwitchDialog.6')}</Label><NativeSelect aria-label={$t('components.dashboard.sections.models-section.RouteProviderSwitchDialog.7')} disabled={pending} className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm" value={selected} onChange={(event) => setSelected(event.target.value)}><option value="">{$t('components.dashboard.sections.models-section.RouteProviderSwitchDialog.8')}</option>{candidates.map((provider) => <option key={provider.name} value={provider.name}>{$t('components.dashboard.sections.models-section.RouteProviderSwitchDialog.9', provider.name, PROVIDER_TYPES.find((type) => type.value === provider.type)?.label || provider.type, provider.tokenCount)}</option>)}</NativeSelect>{candidates.length === 0 && <p className="mt-2 text-xs text-amber-600">{$t('components.dashboard.sections.models-section.RouteProviderSwitchDialog.10')}</p>}</div>
    <FormErrors errors={errors} />
  </div><DialogFooter><Button variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>{$t('components.dashboard.sections.models-section.RouteProviderSwitchDialog.11')}</Button><Button disabled={pending || !selected} onClick={submit}>{pending && <Loader2 className="mr-1 size-4 animate-spin" />}{$t('components.dashboard.sections.models-section.RouteProviderSwitchDialog.12')}</Button></DialogFooter></DialogContent></Dialog>;
}

export function ModelsSection() {
  const consoleAccess = useHigressConsoleAccess();
  const { data: infrastructure } = useInfrastructure();
  const providersQuery = useModels(consoleAccess.canManage);
  const routesQuery = useAiRoutes(consoleAccess.canManage);
  const deleteProvider = useDeleteModel();
  const deleteRoute = useDeleteAiRoute();
  const [providerDialog, setProviderDialog] = useState<LlmProviderResponse | null | undefined>(undefined);
  const [routeDialog, setRouteDialog] = useState<AiRoute | null | undefined>(undefined);
  const [switchRoute, setSwitchRoute] = useState<AiRoute | null>(null);
  const [activeTab, setActiveTab] = useState('providers');
  const [policyVisited, setPolicyVisited] = useState(false);
  const [testProvider, setTestProvider] = useState<LlmProviderResponse | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ type: 'provider' | 'route'; name: string } | null>(null);
  const providers = providersQuery.data ?? [];
  const routes = routesQuery.data ?? [];
  const providerNames = providers.map((provider) => provider.name);
  const providerInUse = deleteTarget?.type === 'provider' ? routes.filter((route) => route.upstreams.some((upstream) => upstream.provider === deleteTarget.name)).map((route) => route.name) : [];
  const deleting = deleteProvider.isPending || deleteRoute.isPending;
  const confirmDelete = () => {
    if (!deleteTarget) return;
    const onSuccess = () => setDeleteTarget(null);
    const onError = () => undefined;
    if (deleteTarget.type === 'provider') deleteProvider.mutate(deleteTarget.name, { onSuccess, onError });
    else deleteRoute.mutate(deleteTarget.name, { onSuccess, onError });
  };
  if (!consoleAccess.canManage) return <ModelsSessionFallback reason={consoleAccess.reason} isLoading={consoleAccess.isLoading} />;
  return <div className="space-y-4">
    <SectionHeader title={$t('components.dashboard.sections.models-section.ModelsSection.1')} meta={
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm text-muted-foreground">{$t('components.dashboard.sections.models-section.ModelsSection.2', providers.length, routes.length)}</span>
        <RuntimeStatusControl higress={infrastructure?.higress} />
      </div>
    } />
    <ManagerModelSetup />
    <Tabs value={activeTab} onValueChange={value => { setActiveTab(value); if (value === 'network') setPolicyVisited(true); }} className="gap-4">
      <TabsList aria-label={$t('components.dashboard.sections.models-section.ModelsSection.3')} className="max-w-full justify-start overflow-x-auto [&>[role=tab]]:shrink-0">
        <TabsTrigger value="providers">{$t('components.dashboard.sections.models-section.ModelsSection.4')}</TabsTrigger>
        <TabsTrigger value="routes">{$t('components.dashboard.sections.models-section.ModelsSection.5')}</TabsTrigger>
        <TabsTrigger value="access">{$t('components.dashboard.sections.models-section.ModelsSection.6')}</TabsTrigger>
        <TabsTrigger value="limits">{$t('components.dashboard.sections.models-section.ModelsSection.7')}</TabsTrigger>
        <TabsTrigger value="network">{$t('components.dashboard.sections.models-section.ModelsSection.8')}</TabsTrigger>
      </TabsList>
      <TabsContent value="providers">
    <Card className="gap-0 py-0 shadow-none"><CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b px-4 py-3"><div className="space-y-1"><CardTitle className="flex flex-wrap items-center gap-3 text-base">{$t('components.dashboard.sections.models-section.ModelsSection.9')}<span className="text-sm font-normal text-muted-foreground">{$t('components.dashboard.sections.models-section.ModelsSection.10', providers.length)}</span></CardTitle><CardDescription>{$t('components.dashboard.sections.models-section.ModelsSection.11')}</CardDescription></div><Button variant="outline" size="sm" disabled={deleting} onClick={() => setProviderDialog(null)}>{$t('components.dashboard.sections.models-section.ModelsSection.12')}</Button></CardHeader><CardContent className="space-y-4 p-4"><ResourceError error={providersQuery.error} /><ProviderTable loading={providersQuery.isLoading} providers={providers} pending={deleting} onEdit={setProviderDialog} onTest={setTestProvider} onDelete={(name) => setDeleteTarget({ type: 'provider', name })} /></CardContent></Card>
      </TabsContent>
      <TabsContent value="routes">
    <Card className="gap-0 py-0 shadow-none"><CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b px-4 py-3"><div className="space-y-1"><CardTitle className="flex items-center gap-1 text-base">{$t('components.dashboard.sections.models-section.ModelsSection.13')}<InfoTip label={$t('components.dashboard.sections.models-section.ModelsSection.14')}>{$t('components.dashboard.sections.models-section.ModelsSection.15')}</InfoTip><span className="ml-2 text-sm font-normal text-muted-foreground">{$t('components.dashboard.sections.models-section.ModelsSection.16', routes.length)}</span></CardTitle><CardDescription>{$t('components.dashboard.sections.models-section.ModelsSection.17')}</CardDescription></div><Button variant="outline" size="sm" disabled={deleting || providerNames.length === 0} onClick={() => setRouteDialog(null)}>{$t('components.dashboard.sections.models-section.ModelsSection.18')}</Button></CardHeader><CardContent className="space-y-4 p-4">{providerNames.length === 0 && <p className="text-sm text-muted-foreground">{$t('components.dashboard.sections.models-section.ModelsSection.19')}</p>}<ResourceError error={routesQuery.error} /><RouteTable loading={routesQuery.isLoading} routes={routes} pending={deleting} onEdit={setRouteDialog} onSwitch={setSwitchRoute} onDelete={(name) => setDeleteTarget({ type: 'route', name })} /></CardContent></Card>
      </TabsContent>
      <TabsContent value="access"><ConsumerSection /></TabsContent>
      <TabsContent value="network" forceMount hidden={activeTab !== 'network'}>{policyVisited && <ModelProbePolicySettings active={activeTab === 'network'} />}</TabsContent>
      <TabsContent value="limits" className="space-y-4"><RateLimitSection routes={routes} /><HigressReferencePanel /></TabsContent>
    </Tabs>
    <ProviderDialog key={`provider-${providerDialog?.name ?? 'new'}-${providerDialog !== undefined}`} open={providerDialog !== undefined} provider={providerDialog ?? null} onOpenChange={(open) => !open && setProviderDialog(undefined)} /><RouteDialog key={`route-${routeDialog?.name ?? 'new'}-${routeDialog !== undefined}`} open={routeDialog !== undefined} route={routeDialog ?? null} providerNames={providerNames} fallbackConfigWritable={routes.some((item) => item.fallbackConfigWritable)} onOpenChange={(open) => !open && setRouteDialog(undefined)} /><RouteProviderSwitchDialog key={`switch-${switchRoute?.name ?? 'none'}`} open={switchRoute !== null} route={switchRoute} providers={providers} onOpenChange={(open) => !open && setSwitchRoute(null)} />
    {testProvider ? <ConnectionTestDialog key={testProvider.name} provider={testProvider} onClose={() => setTestProvider(null)} /> : null}
    <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && !deleting && setDeleteTarget(null)}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{$t('components.dashboard.sections.models-section.ModelsSection.22', deleteTarget?.type === 'provider' ? $t('components.dashboard.sections.models-section.ModelsSection.20') : $t('components.dashboard.sections.models-section.ModelsSection.21'))}</AlertDialogTitle><AlertDialogDescription>{deleteTarget?.type === 'provider' && providerInUse.length > 0 ? $t('components.dashboard.sections.models-section.ModelsSection.24', providerInUse.join($t('components.dashboard.sections.models-section.ModelsSection.23'))) : $t('components.dashboard.sections.models-section.ModelsSection.25', deleteTarget?.name ?? '')}</AlertDialogDescription>{(deleteProvider.isError || deleteRoute.isError) && <p className="text-sm text-destructive">{(deleteProvider.error ?? deleteRoute.error)?.message}</p>}</AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={deleting}>{$t('components.dashboard.sections.models-section.ModelsSection.26')}</AlertDialogCancel><AlertDialogAction disabled={deleting} onClick={confirmDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">{deleting && <Loader2 className="mr-1 inline size-4 animate-spin" />}{$t('components.dashboard.sections.models-section.ModelsSection.27')}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </div>;
}

// Fallback view when the Console session is unavailable: keeps the reason note + appends a read-only model gateway route catalog
// (Controller #1242, token auth, readable by L1) — fixes the real pain "Console session keeps expiring → the whole model
// surface is unusable": even if the Console session is down, L1 can still see configured routes/
// model connections/authorized consumers (editing still needs a valid Console session). Old Controller 404 → hidden;
// L2 403 → permission notice.
function ModelsSessionFallback({ reason, isLoading }: { reason?: string; isLoading: boolean }) {
  const catalog = useGatewayRouteCatalog();
  return <div className="space-y-4">
    <SectionHeader title={$t('components.dashboard.sections.models-section.ModelsSessionFallback.1')} description={$t('components.dashboard.sections.models-section.ModelsSessionFallback.2')} />
    <div className="rounded-lg border border-border/50 bg-muted/30 p-4 text-sm text-muted-foreground">{isLoading ? $t('components.dashboard.sections.models-section.ModelsSessionFallback.3') : (reason || $t('components.dashboard.sections.models-section.ModelsSessionFallback.4'))}</div>
    {catalog.off ? null : catalog.noAccess ? (
      <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-amber-600">{$t('components.dashboard.sections.models-section.ModelsSessionFallback.5')}</div>
    ) : (
      <Card className="glass-card"><CardHeader><CardTitle className="text-base">{$t('components.dashboard.sections.models-section.ModelsSessionFallback.6')}</CardTitle><CardDescription>{$t('components.dashboard.sections.models-section.ModelsSessionFallback.7')}</CardDescription></CardHeader><CardContent>{catalog.loading ? <p className="text-sm text-muted-foreground"><Loader2 className="mr-2 inline size-4 animate-spin" />{$t('components.dashboard.sections.models-section.ModelsSessionFallback.8')}</p> : catalog.routes.length === 0 ? <p className="text-sm text-muted-foreground">{$t('components.dashboard.sections.models-section.ModelsSessionFallback.9')}</p> : <Table className="min-w-[800px] table-fixed"><TableHeader><TableRow><TableHead>{$t('components.dashboard.sections.models-section.ModelsSessionFallback.10')}</TableHead><TableHead>{$t('components.dashboard.sections.models-section.ModelsSessionFallback.11')}</TableHead><TableHead>{$t('components.dashboard.sections.models-section.ModelsSessionFallback.12')}</TableHead></TableRow></TableHeader><TableBody>{catalog.routes.map((route) => <TableRow key={route.name}><TableCell className="font-mono text-xs"><OverflowText text={route.name} /></TableCell><TableCell><OverflowText text={(route.upstreams ?? []).map((upstream) => `${upstream.provider}${typeof upstream.weight === 'number' ? ` (${upstream.weight}%)` : ''}`).join($t('components.dashboard.sections.models-section.ModelsSessionFallback.13'))} className="text-xs" /></TableCell><TableCell><OverflowText text={(route.allowedConsumers ?? []).join($t('components.dashboard.sections.models-section.ModelsSessionFallback.14'))} className="text-xs" /></TableCell></TableRow>)}</TableBody></Table>}</CardContent></Card>
    )}
  </div>;
}

function ResourceError({ error }: { error: Error | null }) { return error ? <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{$t('components.dashboard.sections.models-section.ResourceError.1', error.message)}</p> : null; }

function ProviderTable({ loading, providers, pending, onEdit, onTest, onDelete }: { loading: boolean; providers: LlmProviderResponse[]; pending: boolean; onEdit: (_provider: LlmProviderResponse) => void; onTest: (_provider: LlmProviderResponse) => void; onDelete: (_name: string) => void }) { return <Table className="min-w-[800px] table-fixed"><TableHeader><TableRow><TableHead>{$t('components.dashboard.sections.models-section.ProviderTable.1')}</TableHead><TableHead>{$t('components.dashboard.sections.models-section.ProviderTable.2')}</TableHead><TableHead>{$t('components.dashboard.sections.models-section.ProviderTable.3')}</TableHead><TableHead>{$t('components.dashboard.sections.models-section.ProviderTable.4')}</TableHead><TableHead className="text-right">{$t('components.dashboard.sections.models-section.ProviderTable.5')}</TableHead></TableRow></TableHeader><TableBody>{loading ? <LoadingRow /> : providers.length === 0 ? <EmptyRow icon={<Server className="mx-auto mb-2 size-8 text-muted-foreground/50" />} text={$t('components.dashboard.sections.models-section.ProviderTable.6')} /> : providers.map((provider) => <TableRow key={provider.name}><TableCell className="font-medium"><div className="flex items-center gap-2"><Server className="size-3.5 shrink-0 text-muted-foreground" /><OverflowText text={provider.name} /></div></TableCell><TableCell><Badge variant="outline" className="text-xs">{PROVIDER_TYPES.find((type) => type.value === modelProviderType(provider))?.label || provider.type}</Badge></TableCell><TableCell className="font-mono text-xs text-muted-foreground">{provider.protocol || 'openai/v1'}</TableCell><TableCell><span className="flex items-center gap-1 text-xs"><Key className="size-3 text-muted-foreground" />{$t('components.dashboard.sections.models-section.ProviderTable.7', provider.tokenCount)}</span></TableCell><TableCell className="text-right"><Button variant="outline" size="sm" className="mr-1" title={$t('components.dashboard.sections.models-section.ProviderTable.8')} aria-label={$t('components.dashboard.sections.models-section.ProviderTable.9', provider.name)} disabled={pending || provider.tokenCount === 0} onClick={() => onTest(provider)}><Play className="mr-1 size-3.5" />{$t('components.dashboard.sections.models-section.ProviderTable.10')}</Button><Button variant="ghost" size="icon" title={$t('components.dashboard.sections.models-section.ProviderTable.11')} aria-label={$t('components.dashboard.sections.models-section.ProviderTable.12', provider.name)} disabled={pending} onClick={() => onEdit(provider)}><Pencil className="size-4" /></Button><Button variant="ghost" size="icon" title={$t('components.dashboard.sections.models-section.ProviderTable.13')} aria-label={$t('components.dashboard.sections.models-section.ProviderTable.14', provider.name)} disabled={pending} onClick={() => onDelete(provider.name)}><Trash2 className="size-4 text-destructive" /></Button></TableCell></TableRow>)}</TableBody></Table>; }

function RouteTable({ loading, routes, pending, onEdit, onSwitch, onDelete }: { loading: boolean; routes: AiRoute[]; pending: boolean; onEdit: (_route: AiRoute) => void; onSwitch: (_route: AiRoute) => void; onDelete: (_name: string) => void }) { return <Table className="min-w-[800px] table-fixed"><TableHeader><TableRow><TableHead>{$t('components.dashboard.sections.models-section.RouteTable.1')}</TableHead><TableHead>{$t('components.dashboard.sections.models-section.RouteTable.2')}</TableHead><TableHead>{$t('components.dashboard.sections.models-section.RouteTable.3')}</TableHead><TableHead>{$t('components.dashboard.sections.models-section.RouteTable.4')}</TableHead><TableHead className="text-right">{$t('components.dashboard.sections.models-section.RouteTable.5')}</TableHead></TableRow></TableHeader><TableBody>{loading ? <LoadingRow /> : routes.length === 0 ? <EmptyRow icon={<Route className="mx-auto mb-2 size-8 text-muted-foreground/50" />} text={$t('components.dashboard.sections.models-section.RouteTable.6')} /> : routes.map((route) => <TableRow key={route.name}><TableCell className="font-medium"><div className="flex items-center gap-2"><Route className="size-3.5 shrink-0 text-muted-foreground" /><OverflowText text={route.name} /></div></TableCell><TableCell className="font-mono text-xs text-muted-foreground"><OverflowText text={route.pathPredicate.matchValue} /></TableCell><TableCell><OverflowText text={route.upstreams.map((upstream) => `${upstream.provider} (${upstream.weight}%)`).join($t('components.dashboard.sections.models-section.RouteTable.7'))} className="text-xs" /></TableCell><TableCell>{route.authConfig?.enabled ? <div className="flex min-w-0 items-center gap-1"><Badge variant="outline" className="text-xs">{$t('components.dashboard.sections.models-section.RouteTable.8')}</Badge><OverflowText text={(route.authConfig?.allowedConsumers ?? []).join($t('components.dashboard.sections.models-section.RouteTable.9'))} className="text-xs" />{(route.authConfig?.allowedConsumers ?? []).length === 0 && <span className="text-xs text-muted-foreground">{$t('components.dashboard.sections.models-section.RouteTable.10')}</span>}</div> : <span className="text-xs text-muted-foreground">{$t('components.dashboard.sections.models-section.RouteTable.11')}</span>}</TableCell><TableCell className="text-right"><Button variant="ghost" size="icon" title={$t('components.dashboard.sections.models-section.RouteTable.12')} aria-label={$t('components.dashboard.sections.models-section.RouteTable.13', route.name)} disabled={pending} onClick={() => onSwitch(route)}><ArrowLeftRight className="size-4 text-muted-foreground" /></Button><Button variant="ghost" size="icon" title={$t('components.dashboard.sections.models-section.RouteTable.14')} aria-label={$t('components.dashboard.sections.models-section.RouteTable.15', route.name)} disabled={pending} onClick={() => onEdit(route)}><Pencil className="size-4" /></Button><Button variant="ghost" size="icon" title={$t('components.dashboard.sections.models-section.RouteTable.16')} aria-label={$t('components.dashboard.sections.models-section.RouteTable.17', route.name)} disabled={pending} onClick={() => onDelete(route.name)}><Trash2 className="size-4 text-destructive" /></Button></TableCell></TableRow>)}</TableBody></Table>; }

function LoadingRow() { return <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground"><Loader2 className="mr-2 inline size-4 animate-spin" />{$t('components.dashboard.sections.models-section.LoadingRow.1')}</TableCell></TableRow>; }
function EmptyRow({ icon, text }: { icon: ReactNode; text: string }) { return <TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">{icon}{text}</TableCell></TableRow>; }

// ============ Higress Reference Panel ============

function HigressReferencePanel() {
  const [open, setOpen] = useState(false);
  return <div className="rounded-lg border border-border/50 bg-muted/30 overflow-hidden">
    <button className="w-full flex items-center gap-2 px-4 py-2 text-xs text-muted-foreground hover:bg-muted/50 transition-colors" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
      <Info className="size-3.5 shrink-0" />
      <span>{$t('components.dashboard.sections.models-section.HigressReferencePanel.1')}</span>
      {open ? <ChevronDown className="size-3.5 ml-auto" /> : <ChevronRight className="size-3.5 ml-auto" />}
    </button>
    {open && <div className="px-4 pb-3 text-xs text-muted-foreground space-y-2">
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="space-y-1">
          <p className="font-medium text-foreground">{$t('components.dashboard.sections.models-section.HigressReferencePanel.2')}</p>
          <p>• <code className="font-mono">POST /v1/chat/completions</code>{$t('components.dashboard.sections.models-section.HigressReferencePanel.3')}</p>
          <p>• <code className="font-mono">POST /v1/embeddings</code>{$t('components.dashboard.sections.models-section.HigressReferencePanel.4')}</p>
          <p>• <code className="font-mono">GET /v1/models</code>{$t('components.dashboard.sections.models-section.HigressReferencePanel.5')}</p>
          <p>• <code className="font-mono">POST /mcp-servers/{'{name}'}/mcp</code>{$t('components.dashboard.sections.models-section.HigressReferencePanel.6')}</p>
        </div>
        <div className="space-y-1">
          <p className="font-medium text-foreground">{$t('components.dashboard.sections.models-section.HigressReferencePanel.7')}</p>
          <p>{$t('components.dashboard.sections.models-section.HigressReferencePanel.8')}<code className="font-mono">GatewayKey</code></p>
          <p>{$t('components.dashboard.sections.models-section.HigressReferencePanel.9')}<code className="font-mono">authConfig.allowedConsumers</code></p>
          <p>{$t('components.dashboard.sections.models-section.HigressReferencePanel.10')}</p>
          <p>{$t('components.dashboard.sections.models-section.HigressReferencePanel.11')}<code className="font-mono">AGENTTEAMS_ADMIN_USER</code>{$t('components.dashboard.sections.models-section.HigressReferencePanel.12')}</p>
        </div>
      </div>
      <p>{$t('components.dashboard.sections.models-section.HigressReferencePanel.13')}<code className="font-mono">POST /v1/chat/completions</code>{$t('components.dashboard.sections.models-section.HigressReferencePanel.14')}</p>
      <p>{$t('components.dashboard.sections.models-section.HigressReferencePanel.15')}<code className="font-mono">aigw-local.agentteams.io:8080</code>{$t('components.dashboard.sections.models-section.HigressReferencePanel.16')}<code className="font-mono">:18080</code>{$t('components.dashboard.sections.models-section.HigressReferencePanel.17')}<code className="font-mono">agentteams-controller:8001</code>{$t('components.dashboard.sections.models-section.HigressReferencePanel.18')}<code className="font-mono">:18001</code>{$t('components.dashboard.sections.models-section.HigressReferencePanel.19')}</p>
    </div>}
  </div>;
}

// ============ Consumer Management ============

function ConsumerSection() {
  const {
    data: consumers,
    isLoading: consumersLoading,
    error: consumersError,
    listUnsupported: consumerListUnsupported,
  } = useConsumers();
  const createConsumer = useCreateConsumer();
  const deleteConsumer = useDeleteConsumer();
  const bindConsumer = useBindConsumer();
  const [showAdd, setShowAdd] = useState(false);
  const [consumerName, setConsumerName] = useState('');
  const [consumerKey, setConsumerKey] = useState('');
  const [consumerPendingDeletion, setConsumerPendingDeletion] = useState<string | null>(null);
  const [createdKey, setCreatedKey] = useState<{ name: string; key: string } | null>(null);

  const copyCreatedKey = useCallback(async () => {
    if (!createdKey) return;
    try {
      await navigator.clipboard.writeText(createdKey.key);
      toast.success($t('components.dashboard.sections.models-section.ConsumerSection.1'));
    } catch {
      toast.error($t('components.dashboard.sections.models-section.ConsumerSection.2'));
    }
  }, [createdKey]);

  const handleCreate = useCallback(async () => {
    if (!consumerName.trim()) return;
    try {
      const created = await createConsumer.mutateAsync({
        name: consumerName.trim(),
        credential_key: consumerKey.trim() || undefined,
      });
      if (created?.api_key) {
        // The full key lives in memory only and is shown until dismissed;
        // it is never written to localStorage or the notification store.
        setCreatedKey({ name: consumerName.trim(), key: created.api_key });
        toast.success($t('components.dashboard.sections.models-section.ConsumerSection.3', consumerName));
      } else {
        toast.success($t('components.dashboard.sections.models-section.ConsumerSection.4', consumerName));
      }
      setConsumerName('');
      setConsumerKey('');
      setShowAdd(false);
      try {
        await bindConsumer.mutateAsync(consumerName.trim());
        toast.success($t('components.dashboard.sections.models-section.ConsumerSection.5', consumerName));
      } catch (bindErr) {
        toast.error(bindErr instanceof Error ? $t('components.dashboard.sections.models-section.ConsumerSection.6', bindErr.message) : $t('components.dashboard.sections.models-section.ConsumerSection.7'));
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : $t('components.dashboard.sections.models-section.ConsumerSection.8'));
    }
  }, [consumerName, consumerKey, createConsumer, bindConsumer]);

  const handleBind = useCallback(async (name: string) => {
    try {
      await bindConsumer.mutateAsync(name);
      toast.success($t('components.dashboard.sections.models-section.ConsumerSection.9', name));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : $t('components.dashboard.sections.models-section.ConsumerSection.10'));
    }
  }, [bindConsumer]);

  const handleDelete = useCallback(async () => {
    if (!consumerPendingDeletion) return;
    try {
      await deleteConsumer.mutateAsync(consumerPendingDeletion);
      toast.success($t('components.dashboard.sections.models-section.ConsumerSection.11'));
      setConsumerPendingDeletion(null);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : $t('components.dashboard.sections.models-section.ConsumerSection.12'));
    }
  }, [consumerPendingDeletion, deleteConsumer]);

  return <div className="space-y-3"><div className="flex items-center justify-between"><h3 className="text-sm font-semibold flex items-center gap-2"><Users className="size-4 text-violet-500" />{$t('components.dashboard.sections.models-section.ConsumerSection.13')}</h3><Button variant="outline" size="sm" onClick={() => setShowAdd((v) => !v)}><Plus className="mr-1 size-3.5" />{$t('components.dashboard.sections.models-section.ConsumerSection.14')}</Button></div>
    {createdKey && <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" /><div className="flex-1 text-xs"><p className="font-medium">{$t('components.dashboard.sections.models-section.ConsumerSection.15', createdKey.name)}</p><p className="mt-1 break-all font-mono text-sm">{createdKey.key}</p><p className="mt-1 text-muted-foreground">{$t('components.dashboard.sections.models-section.ConsumerSection.16')}</p></div><div className="flex shrink-0 gap-2"><Button variant="outline" size="sm" aria-label={$t('components.dashboard.sections.models-section.ConsumerSection.17')} onClick={copyCreatedKey}>{$t('components.dashboard.sections.models-section.ConsumerSection.18')}</Button><Button variant="ghost" size="sm" onClick={() => setCreatedKey(null)}>{$t('components.dashboard.sections.models-section.ConsumerSection.19')}</Button></div></div>}
    {showAdd && <div className="flex items-end gap-2 p-3 border border-border rounded-lg bg-card/50"><div className="flex-1"><Label className="text-xs">{$t('components.dashboard.sections.models-section.ConsumerSection.20')}</Label><Input value={consumerName} onChange={(e) => setConsumerName(e.target.value)} placeholder="consumer-name" className="h-8 text-sm" /></div><div className="flex-1"><Label className="text-xs">{$t('components.dashboard.sections.models-section.ConsumerSection.21')}</Label><Input value={consumerKey} onChange={(e) => setConsumerKey(e.target.value)} placeholder={$t('components.dashboard.sections.models-section.ConsumerSection.22')} type="password" className="h-8 text-sm" /></div><Button size="sm" onClick={handleCreate} disabled={!consumerName.trim() || createConsumer.isPending}>{createConsumer.isPending ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : $t('components.dashboard.sections.models-section.ConsumerSection.23')}</Button><Button variant="ghost" size="sm" onClick={() => setShowAdd(false)}>{$t('components.dashboard.sections.models-section.ConsumerSection.24')}</Button></div>}
    {consumerListUnsupported && <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-muted-foreground"><AlertTriangle className="size-4 text-amber-500 shrink-0 mt-0.5" /><p>{$t('components.dashboard.sections.models-section.ConsumerSection.25')}</p></div>}
    {consumersError && <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive"><AlertTriangle className="size-4 shrink-0 mt-0.5" /><p>{$t('components.dashboard.sections.models-section.ConsumerSection.26', formatErrorMessage(consumersError))}</p></div>}
    <Table className="min-w-[800px] table-fixed"><TableHeader><TableRow><TableHead>{$t('components.dashboard.sections.models-section.ConsumerSection.27')}</TableHead><TableHead>{$t('components.dashboard.sections.models-section.ConsumerSection.28')}</TableHead><TableHead className="text-right">{$t('components.dashboard.sections.models-section.ConsumerSection.29')}</TableHead></TableRow></TableHeader><TableBody>{consumersLoading ? <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground"><Loader2 className="mr-2 inline size-4 animate-spin" />{$t('components.dashboard.sections.models-section.ConsumerSection.30')}</TableCell></TableRow> : !consumersLoading && consumers?.length === 0 ? <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground">{$t('components.dashboard.sections.models-section.ConsumerSection.31')}</TableCell></TableRow> : consumers?.map((consumer) => <TableRow key={consumer.name}><TableCell className="font-medium"><div className="flex items-center gap-2"><Key className="size-3.5 shrink-0 text-muted-foreground" /><OverflowText text={consumer.name} /></div></TableCell><TableCell>{consumer.status && <Badge variant="outline" className="text-xs">{consumer.status}</Badge>}</TableCell><TableCell className="text-right"><Button variant="ghost" size="sm" title={$t('components.dashboard.sections.models-section.ConsumerSection.32')} aria-label={$t('components.dashboard.sections.models-section.ConsumerSection.33', consumer.name)} onClick={() => handleBind(consumer.name)} disabled={bindConsumer.isPending || deleteConsumer.isPending}><Link2 className="size-4 text-muted-foreground" /></Button><Button variant="ghost" size="sm" aria-label={$t('components.dashboard.sections.models-section.ConsumerSection.34', consumer.name)} onClick={() => setConsumerPendingDeletion(consumer.name)} disabled={bindConsumer.isPending || deleteConsumer.isPending}><Trash2 className="size-4 text-destructive" /></Button></TableCell></TableRow>)}</TableBody></Table>
    <AlertDialog open={Boolean(consumerPendingDeletion)} onOpenChange={(open) => !open && !deleteConsumer.isPending && setConsumerPendingDeletion(null)}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{$t('components.dashboard.sections.models-section.ConsumerSection.35')}</AlertDialogTitle><AlertDialogDescription>{$t('components.dashboard.sections.models-section.ConsumerSection.36', consumerPendingDeletion ?? '')}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={deleteConsumer.isPending}>{$t('components.dashboard.sections.models-section.ConsumerSection.37')}</AlertDialogCancel><AlertDialogAction disabled={deleteConsumer.isPending} onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">{deleteConsumer.isPending && <Loader2 className="mr-1 inline size-4 animate-spin" />}{$t('components.dashboard.sections.models-section.ConsumerSection.38')}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </div>;
}

// ============ Runtime Model Access Status ============

function RuntimeStatusControl({ higress }: { higress: HigressStatus | undefined }) {
  const gateway = higress?.gateway;
  const console_ = higress?.console;
  if (!higress) return null;

  const modeLabel = higress.mode === 'external' ? $t('components.dashboard.sections.models-section.RuntimeStatusControl.1') : $t('components.dashboard.sections.models-section.RuntimeStatusControl.2');
  const gatewayLabel = gateway?.configured
    ? gateway.endpoint
    : $t('components.dashboard.sections.models-section.RuntimeStatusControl.3');
  const consoleLabel = console_?.configured
    ? console_.endpoint
    : $t('components.dashboard.sections.models-section.RuntimeStatusControl.4');

  const summary = higress.mode === 'external'
    ? gateway?.state === 'reachable'
      ? $t('components.dashboard.sections.models-section.RuntimeStatusControl.5', gatewayLabel)
      : $t('components.dashboard.sections.models-section.RuntimeStatusControl.6')
    : gateway?.state === 'reachable'
      ? $t('components.dashboard.sections.models-section.RuntimeStatusControl.7', gatewayLabel)
      : $t('components.dashboard.sections.models-section.RuntimeStatusControl.8');

  return <Popover>
    <Tooltip>
      <TooltipTrigger asChild>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" className="h-7 rounded-full px-2.5 text-xs" aria-label={$t('components.dashboard.sections.models-section.RuntimeStatusControl.9')}>
            <Zap className={`size-3.5 ${higress.healthy ? 'text-emerald-500' : 'text-amber-500'}`} aria-hidden="true" />
            {modeLabel}
          </Button>
        </PopoverTrigger>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs break-words">{summary}</TooltipContent>
    </Tooltip>
    <PopoverContent align="start" aria-label={$t('components.dashboard.sections.models-section.RuntimeStatusControl.10')} className="grid w-[min(30rem,calc(100vw_-_2rem))] gap-3 text-xs">
      <div className="space-y-1">
        <p className="font-medium">{$t('components.dashboard.sections.models-section.RuntimeStatusControl.11')}</p>
        <p className="break-words text-muted-foreground">{summary}</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="space-y-1">
          <p className="font-medium flex items-center gap-1.5"><Globe className="size-3.5 text-cyan-500" />{$t('components.dashboard.sections.models-section.RuntimeStatusControl.12')}</p>
          <p className="font-mono text-xs text-muted-foreground break-all">{gatewayLabel}</p>
          <div className="flex items-center gap-1.5">
            {gateway?.state === 'reachable' && <Monitor className="size-3 text-emerald-500" />}
            {gateway?.state === 'unreachable' && <AlertTriangle className="size-3 text-amber-500" />}
            {gateway?.state === 'unconfigured' && <Globe className="size-3 text-muted-foreground" />}
            <span className="text-xs text-muted-foreground capitalize">{gateway?.state}</span>
            {gateway?.httpStatus !== undefined && <span className="text-xs text-muted-foreground/70">HTTP {gateway.httpStatus}</span>}
          </div>
          {gateway?.error && <p className="text-xs text-destructive">{gateway.error}</p>}
        </div>
        <div className="space-y-1">
          <p className="font-medium flex items-center gap-1.5"><Server className="size-3.5 text-violet-500" />{$t('components.dashboard.sections.models-section.RuntimeStatusControl.13')}</p>
          <p className="font-mono text-xs text-muted-foreground break-all">{consoleLabel}</p>
          <div className="flex items-center gap-1.5">
            {console_?.state === 'reachable' && <Monitor className="size-3 text-emerald-500" />}
            {console_?.state === 'unreachable' && <AlertTriangle className="size-3 text-amber-500" />}
            {console_?.state === 'unconfigured' && <Server className="size-3 text-muted-foreground" />}
            <span className="text-xs text-muted-foreground capitalize">{console_?.state}</span>
            {console_?.httpStatus !== undefined && <span className="text-xs text-muted-foreground/70">HTTP {console_.httpStatus}</span>}
          </div>
          {console_?.error && <p className="text-xs text-destructive">{console_.error}</p>}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.models-section.RuntimeStatusControl.14')}</p>
    </PopoverContent>
  </Popover>;
}

// ============ Rate Limit Plugin Configuration ============

interface RateLimitConfig {
  routeName: string;
  enabled: boolean;
  rps: number;
  rpm: number;
  burst: number;
  perConsumer: boolean;
}

const DEFAULT_RATE_LIMIT: RateLimitConfig = {
  routeName: '',
  enabled: true,
  rps: 10,
  rpm: 600,
  burst: 20,
  perConsumer: true,
};

function RateLimitSection({ routes }: { routes: Array<{ name: string }> | undefined }) {
  const [configs, setConfigs] = useState<RateLimitConfig[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [newConfig, setNewConfig] = useState<RateLimitConfig>({ ...DEFAULT_RATE_LIMIT });

  const handleAdd = useCallback(() => {
    if (!newConfig.routeName) return;
    setConfigs((prev) => [...prev, { ...newConfig }]);
    setNewConfig({ ...DEFAULT_RATE_LIMIT });
    setShowAdd(false);
  }, [newConfig]);

  const handleRemove = useCallback((idx: number) => {
    setConfigs((prev) => prev.filter((_, i) => i !== idx));
  }, []);

  const handleToggle = useCallback((idx: number) => {
    setConfigs((prev) => prev.map((c, i) => (i === idx ? { ...c, enabled: !c.enabled } : c)));
  }, []);

  const handleUpdateField = useCallback(
    <K extends keyof RateLimitConfig>(idx: number, field: K, value: RateLimitConfig[K]) => {
      setConfigs((prev) => prev.map((c, i) => (i === idx ? { ...c, [field]: value } : c)));
    },
    []
  );

  const handleExportConfig = useCallback(() => {
    const pluginConfigs = configs.filter((c) => c.enabled).map((c) => ({
      routeName: c.routeName,
      pluginName: 'wasm-rate-limit',
      config: {
        rule_name: `rate-limit-${c.routeName}`,
        limit_by_header: c.perConsumer ? 'x-consumer-name' : undefined,
        rate: c.rps > 0 ? `${c.rps}` : undefined,
        rpm: c.rpm > 0 ? `${c.rpm}` : undefined,
        burst: c.burst > 0 ? `${c.burst}` : undefined,
        show_limit_quota_header: true,
      },
    }));
    const blob = new Blob([JSON.stringify(pluginConfigs, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'higress-rate-limit-config.json';
    a.click();
    URL.revokeObjectURL(url);
  }, [configs]);

  return <div className="space-y-3">
    <div className="flex items-center justify-between"><h3 className="text-sm font-semibold flex items-center gap-2"><Gauge className="size-4 text-amber-500" />{$t('components.dashboard.sections.models-section.RateLimitSection.1')}</h3><div className="flex items-center gap-2">{configs.length > 0 && <Button variant="outline" size="sm" className="h-7 text-xs" onClick={handleExportConfig}><Save className="mr-1 size-3" />{$t('components.dashboard.sections.models-section.RateLimitSection.2')}</Button>}<Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setShowAdd((v) => !v)}><Plus className="mr-1 size-3" />{$t('components.dashboard.sections.models-section.RateLimitSection.3')}</Button></div></div>
    {showAdd && <div className="border border-border rounded-lg p-4 space-y-3 bg-card/50"><div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"><div><label className="text-xs text-muted-foreground">{$t('components.dashboard.sections.models-section.RateLimitSection.4')}</label><NativeSelect className="flex h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm" value={newConfig.routeName} onChange={(e) => setNewConfig({ ...newConfig, routeName: e.target.value })}><option value="">{$t('components.dashboard.sections.models-section.RateLimitSection.5')}</option>{routes?.map((r) => <option key={r.name} value={r.name}>{r.name}</option>)}</NativeSelect></div><div><label className="text-xs text-muted-foreground">{$t('components.dashboard.sections.models-section.RateLimitSection.6')}</label><input type="number" className="flex h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm" value={newConfig.rps} onChange={(e) => setNewConfig({ ...newConfig, rps: parseInt(e.target.value) || 0 })} min={0} /></div><div><label className="text-xs text-muted-foreground">{$t('components.dashboard.sections.models-section.RateLimitSection.7')}</label><input type="number" className="flex h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm" value={newConfig.rpm} onChange={(e) => setNewConfig({ ...newConfig, rpm: parseInt(e.target.value) || 0 })} min={0} /></div><div><label className="text-xs text-muted-foreground">{$t('components.dashboard.sections.models-section.RateLimitSection.8')}</label><input type="number" className="flex h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm" value={newConfig.burst} onChange={(e) => setNewConfig({ ...newConfig, burst: parseInt(e.target.value) || 0 })} min={0} /></div></div><div className="flex items-center gap-3"><label className="flex items-center gap-2 text-xs cursor-pointer"><input type="checkbox" checked={newConfig.perConsumer} onChange={(e) => setNewConfig({ ...newConfig, perConsumer: e.target.checked })} className="rounded" />{$t('components.dashboard.sections.models-section.RateLimitSection.9')}</label></div><div className="flex items-center gap-2"><Button size="sm" onClick={handleAdd} disabled={!newConfig.routeName}>{$t('components.dashboard.sections.models-section.RateLimitSection.10')}</Button><Button variant="ghost" size="sm" onClick={() => setShowAdd(false)}>{$t('components.dashboard.sections.models-section.RateLimitSection.11')}</Button></div></div>}
    {configs.length === 0 && !showAdd && <p className="text-xs text-muted-foreground text-center py-4">{$t('components.dashboard.sections.models-section.RateLimitSection.12')}</p>}
    {configs.map((config, idx) => <div key={`${config.routeName}-${idx}`} className={`flex items-center gap-3 p-3 rounded-lg border ${config.enabled ? 'border-border bg-card/50' : 'border-border/50 bg-muted/20 opacity-60'}`}><button type="button" onClick={() => handleToggle(idx)} role="switch" aria-checked={config.enabled} aria-label={$t('components.dashboard.sections.models-section.RateLimitSection.13', config.routeName)}>{config.enabled ? <ToggleRight className="size-5 text-emerald-500" aria-hidden="true" /> : <ToggleLeft className="size-5 text-gray-400" aria-hidden="true" />}</button><div className="flex-1 min-w-0"><div className="flex items-center gap-2"><Route className="size-3.5 text-muted-foreground" /><span className="text-xs font-medium">{config.routeName}</span>{config.perConsumer && <Badge variant="secondary" className="text-xs">{$t('components.dashboard.sections.models-section.RateLimitSection.14')}</Badge>}</div><div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground">{config.rps > 0 && <span className="flex items-center gap-1"><Zap className="size-3" />{config.rps} req/s</span>}{config.rpm > 0 && <span className="flex items-center gap-1"><Clock className="size-3" />{config.rpm} req/min</span>}{config.burst > 0 && <span>{$t('components.dashboard.sections.models-section.RateLimitSection.15', config.burst)}</span>}</div></div><input type="number" className="w-16 h-7 rounded border border-input bg-transparent px-1.5 text-xs text-center" value={config.rps} onChange={(e) => handleUpdateField(idx, 'rps', parseInt(e.target.value) || 0)} title="RPS" /><span className="text-xs text-muted-foreground">req/s</span><Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => handleRemove(idx)}><Trash2 className="size-3.5 text-destructive" /></Button></div>)}
    {configs.length > 0 && <div className="border border-border/50 rounded-lg p-3 bg-muted/20"><div className="flex items-start gap-2"><AlertTriangle className="size-4 text-amber-500 shrink-0 mt-0.5" /><div className="text-xs text-muted-foreground space-y-0.5"><p>{$t('components.dashboard.sections.models-section.RateLimitSection.16')}</p><p>{$t('components.dashboard.sections.models-section.RateLimitSection.17')}<code>wasm-rate-limit</code>{$t('components.dashboard.sections.models-section.RateLimitSection.18')}</p></div></div></div>}
  </div>;
}

function ConsumerNamesInput({ value, disabled, onChange }: { value: string[]; disabled: boolean; onChange: (_names: string[]) => void }) {
  const [text, setText] = useState(value.join(', '));
  return <Input id="route-consumers" value={text} disabled={disabled} placeholder="worker-alice, manager" onChange={(event) => {
    setText(event.target.value);
    onChange([...new Set(event.target.value.split(',').map((name) => name.trim()).filter(Boolean))]);
  }} />;
}
