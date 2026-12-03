import { callControllerGateway } from '../controller-helper';
// GET/POST /api/higress/ai-proxies — List / Create AI Providers via Controller
import { NextRequest, NextResponse } from 'next/server';
import { higressErrorResponse, higressProxyErrorResponse } from '../proxy-helper';
import { requireHigressConsoleAccess } from '../access';
import { validateProviderPayload } from '@/lib/higress-api';
import { isRecord, unwrapData, maskProvider } from '../helpers';
import { $t } from '@/lib/i18n';

function getProviders(body: unknown): Array<Record<string, unknown>> {
  const data = unwrapData(body);
  if (Array.isArray(data)) return data.filter(isRecord);
  if (isRecord(data) && Array.isArray(data.providers)) return data.providers.filter(isRecord);
  return [];
}

// GET — List all LLM providers
export async function GET(request: NextRequest) {
  try {
    const rejected = await requireHigressConsoleAccess(request);
    if (rejected) return rejected;

    const { response, body } = await callControllerGateway(request, '/v1/ai/providers', {
      method: 'GET',
    });

    if (!response.ok) {
      return higressErrorResponse(response, body);
    }

    // Mask API keys: only expose count, not actual tokens
    const masked = getProviders(body).map(maskProvider);

    return NextResponse.json({ providers: masked });
  } catch (err: unknown) {
    return higressProxyErrorResponse(err, $t('app.api.higress.ai-providers.route.GET.1'));
  }
}

// POST — Create a new LLM provider
export async function POST(request: NextRequest) {
  try {
    const rejected = await requireHigressConsoleAccess(request);
    if (rejected) return rejected;

    const body: unknown = await request.json().catch(() => null);
    const validationErrors = validateProviderPayload(body);
    if (validationErrors.length > 0) return NextResponse.json({ success: false, error: validationErrors[0] }, { status: 400 });

    const { response, body: resBody } = await callControllerGateway(request, '/v1/ai/providers', {
      method: 'POST',
      body: body as Record<string, unknown>,
    });

    if (!response.ok) {
      return higressErrorResponse(response, resBody);
    }

    // Higress Console returns the created provider in its standard { data } envelope.
    // Some deployed versions return an empty body, so retain the validated request shape.
    return NextResponse.json(maskProvider(unwrapData(resBody) ?? body), { status: 201 });
  } catch (err: unknown) {
    return higressProxyErrorResponse(err, $t('app.api.higress.ai-providers.route.POST.1'));
  }
}
