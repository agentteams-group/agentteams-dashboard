import { NextRequest, NextResponse } from 'next/server';
import { validateModelProbeBaseUrl } from '@/lib/model-probe-url';
import { buildModelProbe, evaluateModelProbe, redactProbeError, type ModelProbeInput } from '@/lib/model-connection-probe';
import { requireHigressConsoleAccess } from '../../../higress/access';
import { callHigressConsole } from '../../../higress/proxy-helper';
import { getSessionCookie, isRecord, unwrapData } from '../../../higress/helpers';
import { callControllerAsset } from '../../../higress/controller-helper';
import { $t } from '@/lib/i18n';

export async function POST(request: NextRequest) {
  const denied = await requireHigressConsoleAccess(request);
  if (denied) return denied;
  const value: unknown = await request.json().catch(() => null);
  if (!isRecord(value) || typeof value.model !== 'string' || !value.model.trim() ||
      ['type', 'protocol', 'token', 'baseUrl', 'providerName'].some((key) => value[key] !== undefined && typeof value[key] !== 'string')) {
    return NextResponse.json({ success: false, message: $t('app.api.agentteams.models.probe.route.POST.1') }, { status: 400 });
  }
  const input = value as unknown as ModelProbeInput;
  // Controller owns the probe's network policy. The legacy direct path below
  // validates its actual target against the Dashboard's policy instead.
  const managed = await callControllerAsset(request, 'models', { action: 'probe', input: value });
  if (managed) {
    if (isRecord(managed.body) && (managed.body.code === 'model_probe_host_not_allowed' || managed.body.error === 'model probe endpoint is outside the configured network allowlist')) {
      return NextResponse.json({ success: false, code: 'model_probe_host_not_allowed', blockedHost: typeof managed.body.host === 'string' ? managed.body.host : undefined, model: input.model.trim(), message: $t('app.api.agentteams.models.probe.route.POST.2') }, { status: managed.response.status });
    }
    return NextResponse.json(managed.body, { status: managed.response.status });
  }
  const model = input.model.trim();
  const secrets: string[] = [];
  let target;
  try {
    let config = { ...input, model };
    if (input.providerName) {
      if (/[\/\\?#]/.test(input.providerName) || ['.', '..'].includes(input.providerName)) {
        return NextResponse.json({ success: false, message: $t('app.api.agentteams.models.probe.route.POST.3') }, { status: 400 });
      }
      // Read secrets only server-side, under the authenticated Console session.
      // Browser endpoint/type overrides MUST NOT accompany a stored credential.
      const saved = await callHigressConsole('/v1/ai/providers/' + encodeURIComponent(input.providerName), { cookie: getSessionCookie(request) });
      if (!saved.response.ok) return NextResponse.json({
        success: false, message: $t('app.api.agentteams.models.probe.route.POST.4'),
      }, { status: saved.response.status === 401 || saved.response.status === 403 ? 403 : 502 });
      const provider = unwrapData(saved.body);
      if (!isRecord(provider)) return NextResponse.json({ success: false, message: $t('app.api.agentteams.models.probe.route.POST.5') }, { status: 404 });
      const raw = isRecord(provider.rawConfigs) ? provider.rawConfigs : {};
      const tokens = Array.isArray(provider.tokens) ? provider.tokens : Array.isArray(raw.apiTokens) ? raw.apiTokens : [];
      secrets.push(...tokens.filter((token): token is string => typeof token === 'string' && Boolean(token.trim())).map((token) => token.trim()));
      let baseUrl = typeof raw.openaiCustomUrl === 'string' ? raw.openaiCustomUrl : undefined;
      if (baseUrl && typeof raw.openaiCustomServicePort === 'number') {
        const url = new URL(baseUrl);
        if (!url.port) url.port = String(raw.openaiCustomServicePort);
        baseUrl = url.toString();
      }
      config = { model, type: typeof provider.type === 'string' ? provider.type : 'openai',
        protocol: provider.protocol === 'original' ? 'original' : 'openai/v1',
        baseUrl, token: secrets[0] };
    } else if (config.token?.trim()) secrets.push(config.token.trim());
    if (!config.token?.trim()) return NextResponse.json({ success: false, message: $t('app.api.agentteams.models.probe.route.POST.6') }, { status: 400 });
    target = buildModelProbe({ ...config, token: config.token.trim() });
    const url = validateModelProbeBaseUrl(target.baseUrl);
    if (url.username || url.password || url.search || url.hash) throw new Error($t('app.api.agentteams.models.probe.route.POST.7'));
  } catch (err) {
    return NextResponse.json({ success: false, message: redactProbeError(err instanceof Error ? err.message : $t('app.api.agentteams.models.probe.route.POST.8'), secrets) }, { status: 400 });
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    const response = await fetch(target.url, {
      method: 'POST', headers: target.headers, body: JSON.stringify(target.body),
      signal: controller.signal, redirect: 'error', cache: 'no-store',
    });
    const text = await response.text();
    let data: unknown;
    try { data = JSON.parse(text); } catch {
      return NextResponse.json({ success: false, model, latencyMs: Date.now() - startedAt,
        message: response.status < 200 || response.status >= 300 ? evaluateModelProbe(response.status, null, secrets).message : $t('app.api.agentteams.models.probe.route.POST.9') + response.status + $t('app.api.agentteams.models.probe.route.POST.10') });
    }
    return NextResponse.json({ ...evaluateModelProbe(response.status, data, secrets), model, latencyMs: Date.now() - startedAt });
  } catch (err) {
    const cause = isRecord(err) && isRecord(err.cause) ? err.cause : err;
    const code = isRecord(cause) && typeof cause.code === 'string' ? cause.code : '';
    const transportMessage = {
      SELF_SIGNED_CERT_IN_CHAIN: $t('app.api.agentteams.models.probe.route.POST.11'),
      DEPTH_ZERO_SELF_SIGNED_CERT: $t('app.api.agentteams.models.probe.route.POST.12'),
      UNABLE_TO_VERIFY_LEAF_SIGNATURE: $t('app.api.agentteams.models.probe.route.POST.13'),
      UNABLE_TO_GET_ISSUER_CERT_LOCALLY: $t('app.api.agentteams.models.probe.route.POST.14'),
      CERT_HAS_EXPIRED: $t('app.api.agentteams.models.probe.route.POST.15'),
      ERR_TLS_CERT_ALTNAME_INVALID: $t('app.api.agentteams.models.probe.route.POST.16'),
      ENOTFOUND: $t('app.api.agentteams.models.probe.route.POST.17'),
      EAI_AGAIN: $t('app.api.agentteams.models.probe.route.POST.18'),
      ECONNREFUSED: $t('app.api.agentteams.models.probe.route.POST.19'),
      ETIMEDOUT: $t('app.api.agentteams.models.probe.route.POST.20'),
      UND_ERR_CONNECT_TIMEOUT: $t('app.api.agentteams.models.probe.route.POST.21'),
    }[code];
    const message = controller.signal.aborted || (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError'))
      ? $t('app.api.agentteams.models.probe.route.POST.22')
      : transportMessage ? $t('app.api.agentteams.models.probe.route.POST.23', transportMessage, code)
      : $t('app.api.agentteams.models.probe.route.POST.24') + redactProbeError(err instanceof Error ? err.message : $t('app.api.agentteams.models.probe.route.POST.25'), secrets);
    return NextResponse.json({ success: false, model, message, latencyMs: Date.now() - startedAt });
  } finally {
    clearTimeout(timer);
  }
}
