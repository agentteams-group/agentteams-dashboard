import { NextRequest, NextResponse } from 'next/server';
import { removePluginPackage } from '@/lib/plugins/server-package';
import { PluginManifestError } from '@/lib/plugins/manifest';
import { getSessionFromRequest } from '@/lib/dashboard-session';
import { $t } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

/**
 * DELETE /api/dashboard/plugins/[id]
 *
 * Removes an installed server plugin package from `public/plugins/<id>/`.
 * The dashboard plugin registry entry is dropped client-side on uninstall.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // SEC-08: Dashboard session + admin level (parity with the POST route).
  const session = getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.level < 3) {
    return NextResponse.json({ error: $t('app.api.dashboard.plugins.id.route.DELETE.3') }, { status: 403 });
  }

  const { id } = await params;
  try {
    await removePluginPackage(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof PluginManifestError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error($t('app.api.dashboard.plugins.id.route.DELETE.1'), err);
    return NextResponse.json({ error: $t('app.api.dashboard.plugins.id.route.DELETE.2') }, { status: 500 });
  }
}
