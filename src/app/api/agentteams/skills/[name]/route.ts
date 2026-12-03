import { NextRequest, NextResponse } from 'next/server';
import type { Client } from 'minio';
import { createMinioClient, getMinioBucket } from '@/lib/minio-client';
import { isValidNameSegment } from '@/lib/skill-package';
import {
  SkillEntry,
  SKILLS_BUCKET,
  SKILLS_METADATA_PREFIX,
} from '@/lib/skill-center-types';
import { enforceLevelOnlyRbac } from '@/lib/server-auth';
import { $t } from '@/lib/i18n';

async function getSkillMetadata(client: Client, skillName: string): Promise<SkillEntry | null> {
  const key = `${SKILLS_METADATA_PREFIX}${skillName}.json`;
  try {
    const stream = await client.getObject(SKILLS_BUCKET, key);
    const data = await new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('end', () => resolve(Buffer.concat(chunks)));
      stream.on('error', reject);
    });
    return JSON.parse(data.toString('utf-8')) as SkillEntry;
  } catch {
    return null;
  }
}

async function listSkillFiles(client: Client, skillName: string): Promise<string[]> {
  const prefix = `${skillName}/`;
  const files: string[] = [];
  const stream = client.listObjects(SKILLS_BUCKET, prefix, false);

  for await (const obj of stream) {
    if (!obj.name) continue;
    files.push(obj.name.replace(prefix, ''));
  }

  return files.sort();
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.skills.name.route.GET.1') }, { status: 400 });
  }

  const bucket = getMinioBucket();
  if (!bucket) {
    return NextResponse.json({ error: $t('app.api.agentteams.skills.name.route.GET.2') }, { status: 503 });
  }

  try {
    const client = createMinioClient();
    const metadata = await getSkillMetadata(client, name);
    if (!metadata) {
      return NextResponse.json({ error: $t('app.api.agentteams.skills.name.route.GET.3') }, { status: 404 });
    }

    const files = await listSkillFiles(client, name);

    return NextResponse.json({ skill: metadata, files });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : $t('app.api.agentteams.skills.name.route.GET.4');
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.skills.name.route.PUT.1') }, { status: 400 });
  }

  const bucket = getMinioBucket();
  if (!bucket) {
    return NextResponse.json({ error: $t('app.api.agentteams.skills.name.route.PUT.2') }, { status: 503 });
  }

  const denied = await enforceLevelOnlyRbac(request, 'update', 'skill', name);
  if (denied) return denied;

  let body: { description?: string; version?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: $t('app.api.agentteams.skills.name.route.PUT.3') }, { status: 400 });
  }

  try {
    const client = createMinioClient();
    const metadata = await getSkillMetadata(client, name);
    if (!metadata) {
      return NextResponse.json({ error: $t('app.api.agentteams.skills.name.route.PUT.4') }, { status: 404 });
    }

    // Nacos skills cannot be edited
    if (metadata.source === 'nacos') {
      return NextResponse.json({ error: $t('app.api.agentteams.skills.name.route.PUT.5') }, { status: 403 });
    }

    const updated: SkillEntry = {
      ...metadata,
      // Use `!== undefined` (not `??`) so that an empty string submitted
      // explicitly through the edit dialog is preserved — only an absent
      // field falls back to the existing value. Otherwise a user clearing
      // the description input would wipe the original description.
      description:
        body.description !== undefined ? body.description : metadata.description,
      version: body.version !== undefined ? body.version : metadata.version,
      updatedAt: new Date().toISOString(),
    };

    const key = `${SKILLS_METADATA_PREFIX}${name}.json`;
    const data = Buffer.from(JSON.stringify(updated, null, 2));
    await client.putObject(SKILLS_BUCKET, key, data, data.length, {
      'Content-Type': 'application/json',
    });

    return NextResponse.json({ success: true, ...updated });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : $t('app.api.agentteams.skills.name.route.PUT.6');
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.skills.name.route.DELETE.1') }, { status: 400 });
  }

  const bucket = getMinioBucket();
  if (!bucket) {
    return NextResponse.json({ error: $t('app.api.agentteams.skills.name.route.DELETE.2') }, { status: 503 });
  }

  const denied = await enforceLevelOnlyRbac(request, 'delete', 'skill', name);
  if (denied) return denied;

  try {
    const client = createMinioClient();
    const metadata = await getSkillMetadata(client, name);
    if (!metadata) {
      return NextResponse.json({ error: $t('app.api.agentteams.skills.name.route.DELETE.3') }, { status: 404 });
    }

    // Nacos skills cannot be deleted
    if (metadata.source === 'nacos') {
      return NextResponse.json({ error: $t('app.api.agentteams.skills.name.route.DELETE.4') }, { status: 403 });
    }

    // Delete metadata
    const metadataKey = `${SKILLS_METADATA_PREFIX}${name}.json`;
    await client.removeObject(SKILLS_BUCKET, metadataKey);

    // Delete all skill files
    const prefix = `${name}/`;
    const stream = client.listObjects(SKILLS_BUCKET, prefix, false);
    for await (const obj of stream) {
      if (obj.name) {
        await client.removeObject(SKILLS_BUCKET, obj.name);
      }
    }

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : $t('app.api.agentteams.skills.name.route.DELETE.5');
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
