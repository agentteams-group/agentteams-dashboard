import { NextRequest, NextResponse } from 'next/server';
import type { Client } from 'minio';
import { createMinioClient, getMinioBucket } from '@/lib/minio-client';
import { isValidNameSegment } from '@/lib/skill-package';
import { getNacosConfig } from '@/lib/skill-center-config';
import {
  SkillEntry,
  SKILLS_BUCKET,
  SKILLS_METADATA_PREFIX,
  GLOBAL_SKILLS_PREFIX,
  CUSTOM_SKILL_MARKER,
} from '@/lib/skill-center-types';
import { saveSkillMetadata } from '@/lib/skill-center-storage';
import { zipSync, unzipSync } from 'fflate';
import { fetchNacosSkillZip, cacheSkillContent } from '@/lib/nacos-fetcher';
import type { NacosZipResult } from '@/lib/nacos-fetcher';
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

async function listSkillFiles(client: Client, skillName: string, bucket = SKILLS_BUCKET, prefix = `${skillName}/`): Promise<string[]> {
  // Recursive listing is required: skills ship nested resources like
  // `scripts/**` and `references/**` that must be preserved when the package
  // is re-zipped for Worker distribution. The previous non-recursive mode
  // silently dropped everything under sub-directories.
  const stream = client.listObjects(bucket, prefix, true);

  const files: string[] = [];
  for await (const obj of stream) {
    if (typeof obj.name !== 'string') continue;
    if (!obj.name.startsWith(prefix)) continue;
    const relative = obj.name.slice(prefix.length);
    if (!relative) continue;
    // Skip directory placeholder objects some backends emit.
    if (relative.endsWith('/')) continue;
    if (relative === CUSTOM_SKILL_MARKER) continue;
    files.push(relative);
  }

  return files.sort();
}

/**
 * Returns true when cached files appear to be from a monorepo (multiple
 * SKILL.md at the archive root, e.g. `<dir>/SKILL.md`). Nested SKILL.md
 * files (e.g. `references/inner/SKILL.md`) are NOT counted: those are
 * legitimate single-skill packages that ship documentation or examples.
 */
function isMonorepoCache(fileNames: string[]): boolean {
  // Archive root SKILL.md or top-level `<dir>/SKILL.md` patterns.
  const rootSkillMds = fileNames.filter(
    (f) => f === 'SKILL.md' || /^[^\/]+\/SKILL\.md$/.test(f),
  );
  return rootSkillMds.length > 1;
}

async function readObject(client: Client, skillName: string, relativePath: string, bucket = SKILLS_BUCKET, prefix = `${skillName}/`): Promise<Buffer> {
  const key = `${prefix}${relativePath}`;
  const stream = await client.getObject(bucket, key);
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve, reject) => {
    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
    stream.on('end', () => resolve());
    stream.on('error', reject);
  });
  return Buffer.concat(chunks);
}

function serveZip(name: string, zipBytes: Uint8Array): NextResponse {
  const buf = Buffer.from(zipBytes);
  return new NextResponse(buf, {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${name}.zip"`,
      'Content-Length': String(buf.length),
    },
  });
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.skills.name.download.route.GET.1') }, { status: 400 });
  }

  const bucket = getMinioBucket();
  if (!bucket) {
    return NextResponse.json({ error: $t('app.api.agentteams.skills.name.download.route.GET.2') }, { status: 503 });
  }

  try {
    const client = createMinioClient();
    const metadata = await getSkillMetadata(client, name);
    if (!metadata) {
      const prefix = `${GLOBAL_SKILLS_PREFIX}${name}/`;
      const files = await listSkillFiles(client, name, bucket, prefix);
      if (!files.includes('SKILL.md')) {
        return NextResponse.json({ error: $t('app.api.agentteams.skills.name.download.route.GET.3') }, { status: 404 });
      }
      const entries: Record<string, Uint8Array> = {};
      for (const file of files) {
        entries[file] = new Uint8Array(await readObject(client, name, file, bucket, prefix));
      }
      return serveZip(name, zipSync(entries));
    }

    if (metadata.source === 'nacos') {
      const fileNames = await listSkillFiles(client, name);

      // Transition: previously the whole monorepo was cached under this
      // skill's key. Detect that and re-extract from Nacos.
      if (fileNames.length > 0 && !isMonorepoCache(fileNames)) {
        const entries: Record<string, Uint8Array> = {};
        for (const fileName of fileNames) {
          const data = await readObject(client, name, fileName);
          entries[fileName] = new Uint8Array(data);
        }
        return serveZip(name, zipSync(entries));
      }

      // Cache is empty or is a stale monorepo — fetch from Nacos.
      const config = await getNacosConfig();
      if (!config) {
        return NextResponse.json({ error: $t('app.api.agentteams.skills.name.download.route.GET.4') }, { status: 400 });
      }

      let nacosResult: NacosZipResult;
      try {
        nacosResult = await fetchNacosSkillZip(name, config);
      } catch (nacosErr) {
        return NextResponse.json({
          error: nacosErr instanceof Error ? nacosErr.message : $t('app.api.agentteams.skills.name.download.route.GET.5'),
        }, { status: 502 });
      }

      try {
        const entries = unzipSync(nacosResult.zipBytes);
        const files = Object.entries(entries).map(([relativePath, data]) => ({
          relativePath,
          data: data as Uint8Array,
        }));

        if (files.length > 0) {
          await cacheSkillContent(client, name, files);
        }
      } catch {
        // non-zip content, skip caching
      }

      // Update metadata name if the SKILL.md resolved a different name.
      if (nacosResult.resolvedName && nacosResult.resolvedName !== metadata.name) {
        metadata.name = nacosResult.resolvedName;
        await saveSkillMetadata(client, metadata);
      }

      return serveZip(nacosResult.resolvedName || name, nacosResult.zipBytes);
    }

    const fileNames = await listSkillFiles(client, name);
    if (fileNames.length === 0) {
      return NextResponse.json({ error: $t('app.api.agentteams.skills.name.download.route.GET.6') }, { status: 404 });
    }

    const entries: Record<string, Uint8Array> = {};
    for (const fileName of fileNames) {
      const data = await readObject(client, name, fileName);
      entries[fileName] = new Uint8Array(data);
    }

    return serveZip(name, zipSync(entries));
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : $t('app.api.agentteams.skills.name.download.route.GET.7');
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
