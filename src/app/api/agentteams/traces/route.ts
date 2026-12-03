import { NextRequest, NextResponse } from 'next/server';
import { TracingError } from '@/lib/tracing-error';
import { controllerObservabilityConfig, observabilityController } from '@/lib/observability-controller';
import { readServerIdentity } from '@/lib/server-auth';
import { getTraceScope } from '@/lib/tracing-access';
import { $t } from '@/lib/i18n';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const identity = readServerIdentity(request);
  if (!identity) return NextResponse.json({ error: $t('app.api.agentteams.traces.route.GET.1') }, { status: 401 });
  try {
    const scope = await getTraceScope(request);
    const config = await controllerObservabilityConfig(request);
    if (request.nextUrl.searchParams.get('options') === 'resources') return NextResponse.json({
      ...scope, backend: config.backend ?? "langfuse", canConfigure: identity.level === 3,
      tracingConfigured: Boolean(config.collectorEndpoint && (config.backend === 'agentloop' ? config.agentloop?.project : config.langfuseUrl)),
      tracingEnabled: config.enabled === true,
    });
    if (config.backend === 'agentloop') {
      const { listTraces } = await import('@/lib/agentloop-server');
      return NextResponse.json(await listTraces(request.nextUrl.searchParams, scope, config));
    }
    const query = new URLSearchParams(request.nextUrl.searchParams); query.delete('controllerUrl');
    return observabilityController(request, `/api/v1/traces?${query}`);
  } catch (error) {
    return NextResponse.json({ error: error instanceof TracingError ? error.message : $t('app.api.agentteams.traces.route.GET.2') },
      { status: error instanceof TracingError ? error.status : 502 });
  }
}
