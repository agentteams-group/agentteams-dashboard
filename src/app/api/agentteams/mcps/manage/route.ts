import { NextRequest, NextResponse } from 'next/server';
import { requireHigressConsoleAccess } from '@/app/api/higress/access';
import { isRecord } from '@/app/api/higress/helpers';
import { authorizeManagedMcp, deleteManagedMcp, importMcpOpenApi, McpManagementError, mcpCapabilities, saveManagedMcp, verifyManagedMcp } from '@/lib/server/mcp-management';
import type { McpManagedInput } from '@/lib/mcp-management';
import { callControllerAsset } from '@/app/api/higress/controller-helper';
import { $t } from '@/lib/i18n';

export async function GET(request: NextRequest) {
  const denied = await requireHigressConsoleAccess(request);
  if (denied) return denied;
  try {
    const managed = await callControllerAsset(request, 'mcps');
    if (managed) return NextResponse.json(managed.body, { status: managed.response.status });
    return NextResponse.json(await mcpCapabilities(request));
  }
  catch (error) { return failure(error); }
}

export async function POST(request: NextRequest) {
  const denied = await requireHigressConsoleAccess(request);
  if (denied) return denied;
  try {
    const body: unknown = await request.json().catch(() => null);
    if (!isRecord(body)) throw new McpManagementError($t('app.api.agentteams.mcps.manage.route.POST.1'));
    const managed = await callControllerAsset(request, 'mcps', body);
    if (managed) return NextResponse.json(managed.body, { status: managed.response.status });
    if (body.action === 'save') return NextResponse.json(await saveManagedMcp(request, body.input as McpManagedInput));
    if (body.action === 'import') return NextResponse.json(await importMcpOpenApi(request, body.content as string));
    if (typeof body.name !== 'string') throw new McpManagementError($t('app.api.agentteams.mcps.manage.route.POST.2'));
    if (body.action === 'verify') return NextResponse.json(await verifyManagedMcp(body.name));
    if (body.action === 'call') {
      if (typeof body.tool !== 'string' || !isRecord(body.arguments)) throw new McpManagementError($t('app.api.agentteams.mcps.manage.route.POST.3'));
      return NextResponse.json(await verifyManagedMcp(body.name, body.tool, body.arguments));
    }
    if (body.action === 'authorize') return NextResponse.json(await authorizeManagedMcp(request, body.name, body.workers as string[]));
    if (body.action === 'delete') return NextResponse.json(await deleteManagedMcp(request, body.name));
    throw new McpManagementError($t('app.api.agentteams.mcps.manage.route.POST.4'));
  } catch (error) { return failure(error); }
}

function failure(error: unknown) {
  // Gateway responses can echo configured credentials. Only our bounded,
  // operator-facing errors cross the BFF boundary.
  return NextResponse.json({ error: error instanceof McpManagementError ? error.message : $t('app.api.agentteams.mcps.manage.route.failure.1') }, { status: error instanceof McpManagementError ? error.status : 502 });
}
