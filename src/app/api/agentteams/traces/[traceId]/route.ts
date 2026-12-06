import { NextRequest, NextResponse } from 'next/server';
import { TracingError } from '@/lib/tracing-error';
import { controllerObservabilityConfig, observabilityController } from '@/lib/observability-controller';
import { readServerIdentity } from '@/lib/server-auth';
import { getTraceScope } from '@/lib/tracing-access';
import { $t } from '@/lib/i18n';

export const runtime = 'nodejs';

export async function GET(request: NextRequest, context: { params: Promise<{ traceId: string }> }) {
  const identity = readServerIdentity(request);
  if (!identity) return NextResponse.json({ error: $t('app.api.agentteams.traces.traceId.route.GET.1') }, { status: 401 });
  try {
    const scope = await getTraceScope(request);
    const { traceId } = await context.params;
    const config = await controllerObservabilityConfig(request);
    if (config.backend !== 'agentloop') {
      const query = new URLSearchParams();
      for (const key of ['view', 'page', 'span_id', 'as_of', 'infrastructure']) {
        const value = request.nextUrl.searchParams.get(key);
        if (value) query.set(key, value);
      }
      return observabilityController(request, `/api/v1/traces/${encodeURIComponent(traceId)}${query.size ? `?${query}` : ''}`);
    }
    const { getTrace } = await import('@/lib/agentloop-server');
    const result = await getTrace(traceId, scope, config);
    return NextResponse.json({ ...result, backendUrl: identity.level >= 3 ? result.backendUrl : null, langfuseUrl: identity.level >= 3 ? result.langfuseUrl : null });
  } catch (error) {
    return NextResponse.json({ error: error instanceof TracingError ? error.status === 404 ? $t('app.api.agentteams.traces.traceId.route.GET.2') : error.message : $t('app.api.agentteams.traces.traceId.route.GET.3') },
      { status: error instanceof TracingError ? error.status : 502 });
  }
}
