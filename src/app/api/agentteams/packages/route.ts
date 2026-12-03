import { NextRequest, NextResponse } from 'next/server';
import { createMinioClient, getMinioBucket } from '@/lib/minio-client';
import {
  parseSkillPackage,
  skillObjectKey,
  SKILL_PACKAGE_MAX_BYTES,
} from '@/lib/skill-package';
import { GLOBAL_SKILLS_PREFIX, CUSTOM_SKILL_MARKER } from '@/lib/skill-center-types';
import { enforceLevelOnlyRbac } from '@/lib/server-auth';
import { $t } from '@/lib/i18n';

export async function POST(request: NextRequest) {
  // Global skill package publishing is limited to L3 sessions (same resource and action as the skills POST upload gate).
  const denied = await enforceLevelOnlyRbac(request, 'create', 'skill', 'upload');
  if (denied) return denied;
  const contentType = request.headers.get('content-type') || '';
  if (!contentType.includes('multipart/form-data')) {
    return NextResponse.json(
      { error: $t('app.api.agentteams.packages.route.POST.1') },
      { status: 400 }
    );
  }

  const client = createMinioClient();
  const bucket = getMinioBucket();
  if (!bucket) {
    return NextResponse.json({ error: $t('app.api.agentteams.packages.route.POST.2') }, { status: 503 });
  }

  try {
    const form = await request.formData();
    const file = form.get('file') as File | null;
    if (!file || !file.name) {
      return NextResponse.json({ error: $t('app.api.agentteams.packages.route.POST.3') }, { status: 400 });
    }
    if (!file.name.toLowerCase().endsWith('.zip')) {
      return NextResponse.json({ error: $t('app.api.agentteams.packages.route.POST.4') }, { status: 400 });
    }
    if (file.size > SKILL_PACKAGE_MAX_BYTES) {
      return NextResponse.json({ error: $t('app.api.agentteams.packages.route.POST.5') }, { status: 400 });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());

    let parsed;
    try {
      parsed = parseSkillPackage(bytes);
    } catch (err) {
      const message = err instanceof Error ? err.message : $t('app.api.agentteams.packages.route.POST.6');
      return NextResponse.json({ error: message }, { status: 400 });
    }

    for (const f of parsed.files) {
      const key = skillObjectKey('global', parsed.skillName, f.relativePath);
      await client.putObject(bucket, key, Buffer.from(f.data), f.data.byteLength, {
        'Content-Type': 'application/octet-stream',
      });
    }

    // Write the custom marker so the skills catalog can tag this upload as
    // source='custom' rather than treating it as a built-in skill.
    const markerKey = `${GLOBAL_SKILLS_PREFIX}${parsed.skillName}/${CUSTOM_SKILL_MARKER}`;
    await client.putObject(bucket, markerKey, Buffer.alloc(0), 0);

    return NextResponse.json({
      success: true,
      skillName: parsed.skillName,
      description: parsed.description,
      filesCount: parsed.files.length,
      packageUri: `global:${parsed.skillName}`,
      note: $t('app.api.agentteams.packages.route.POST.7'),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : $t('app.api.agentteams.packages.route.POST.8');
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
