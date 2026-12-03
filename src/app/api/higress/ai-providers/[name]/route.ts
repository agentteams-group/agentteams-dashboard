import { callControllerGateway } from '../../controller-helper';
// PUT/DELETE /api/higress/ai-providers/[name] — Single AI Provider operations via Controller
import { NextRequest, NextResponse } from 'next/server';
import { higressErrorResponse, higressProxyErrorResponse } from '../../proxy-helper';
import { requireHigressConsoleAccess } from '../../access';
import { validateProviderPayload } from '@/lib/higress-api';
import { isRecord, unwrapData, maskProvider } from '../../helpers';
import { $t } from '@/lib/i18n';

// PUT — Update a provider
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  try {
    const rejected = await requireHigressConsoleAccess(request);
    if (rejected) return rejected;

    const body: unknown = await request.json().catch(() => null);
    const provider = isRecord(body) ? { ...body, name } : body;
    const validationErrors = validateProviderPayload(provider, true);
    if (validationErrors.length > 0) return NextResponse.json({ success: false, error: validationErrors[0] }, { status: 400 });

    const { response, body: resBody } = await callControllerGateway(request,
      `/v1/ai/providers/${encodeURIComponent(name)}`,
      { method: 'PUT', body: provider as Record<string, unknown> }
    );

    if (!response.ok) {
      return higressErrorResponse(response, resBody);
    }

    return NextResponse.json(maskProvider(unwrapData(resBody) ?? provider));
  } catch (err: unknown) {
    return higressProxyErrorResponse(err, $t('app.api.higress.ai-providers.name.route.PUT.1'));
  }
}

// DELETE — Delete a provider
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  try {
    const rejected = await requireHigressConsoleAccess(request);
    if (rejected) return rejected;

    const { response, body } = await callControllerGateway(request,
      `/v1/ai/providers/${encodeURIComponent(name)}`,
      { method: 'DELETE' }
    );

    if (!response.ok) {
      return higressErrorResponse(response, body);
    }

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    return higressProxyErrorResponse(err, $t('app.api.higress.ai-providers.name.route.DELETE.1'));
  }
}
