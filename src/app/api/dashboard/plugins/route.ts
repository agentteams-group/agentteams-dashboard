import { NextRequest, NextResponse } from 'next/server';
import { readdir, access } from 'node:fs/promises';
import path from 'node:path';
import { installPluginPackage, MAX_ZIP_BYTES } from '@/lib/plugins/server-package';
import { PluginManifestError } from '@/lib/plugins/manifest';
import { getSessionFromRequest } from '@/lib/dashboard-session';
import { $t } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

/**
 * Dashboard-served plugin packages.
 *
 * `public/plugins/` holds unpacked plugin packages (plugin.json + built entry
 * code). Each sub-directory containing a `plugin.json` is exposed as an
 * installable plugin via its manifest URL.
 *
 * - GET  — discover installed server plugins.
 * - POST — upload a plugin package zip; unpack it under `public/plugins/<id>/`.
 */

async function listPlugins() {
  const pluginsDir = path.join(process.cwd(), 'public', 'plugins');
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';

  try {
    const entries = await readdir(pluginsDir, { withFileTypes: true });
    const plugins: Array<{ id: string; manifestUrl: string }> = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const manifestPath = path.join(pluginsDir, entry.name, 'plugin.json');
      try {
        await access(manifestPath);
      } catch {
        continue; // directory without a manifest is not a plugin
      }
      plugins.push({
        id: entry.name,
        manifestUrl: `${basePath}/plugins/${entry.name}/plugin.json`,
      });
    }

    return plugins;
  } catch {
    // public/plugins does not exist → nothing to discover.
    return [];
  }
}

export async function GET(request: NextRequest) {
  // SEC-08: these routes sit outside the middleware matcher (/api/dashboard/*
  // is not /api/agentteams/*), so the gate is enforced here on the Dashboard
  // session — the same identity model as every other dashboard surface.
  const session = getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return NextResponse.json({ plugins: await listPlugins() });
}

export async function POST(request: NextRequest) {
  // Plugin packages become executable frontend code for every dashboard user.
  // SEC-08: gate on the Dashboard session with admin level, replacing the
  // Higress Console cookie check (a Console session holder must not be able
  // to ship code to Dashboard users, and Matrix-authenticated Dashboard
  // admins must be able to).
  const session = getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.level < 3) {
    return NextResponse.json({ error: $t('app.api.dashboard.plugins.route.POST.9') }, { status: 403 });
  }

  const contentType = request.headers.get('content-type') || '';
  if (!contentType.includes('multipart/form-data')) {
    return NextResponse.json({ error: $t('app.api.dashboard.plugins.route.POST.1') }, { status: 415 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: $t('app.api.dashboard.plugins.route.POST.2') }, { status: 400 });
  }
  const file = form.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: $t('app.api.dashboard.plugins.route.POST.3') }, { status: 400 });
  }
  if (file.size === 0) {
    return NextResponse.json({ error: $t('app.api.dashboard.plugins.route.POST.4') }, { status: 400 });
  }
  if (file.size > MAX_ZIP_BYTES) {
    return NextResponse.json(
      { error: $t('app.api.dashboard.plugins.route.POST.5', Math.round(MAX_ZIP_BYTES / 1024 / 1024)) },
      { status: 413 }
    );
  }

  let zipBuffer: Buffer;
  try {
    zipBuffer = Buffer.from(await file.arrayBuffer());
  } catch {
    return NextResponse.json({ error: $t('app.api.dashboard.plugins.route.POST.6') }, { status: 400 });
  }

  try {
    const { manifestUrl } = await installPluginPackage(zipBuffer);
    return NextResponse.json({ manifestUrl });
  } catch (err) {
    if (err instanceof PluginManifestError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error($t('app.api.dashboard.plugins.route.POST.7'), err);
    return NextResponse.json({ error: $t('app.api.dashboard.plugins.route.POST.8') }, { status: 500 });
  }
}

