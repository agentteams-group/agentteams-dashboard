import { NextRequest, NextResponse } from 'next/server';
import type { Client } from 'minio';
import { createMinioClient, getMinioBucket } from '@/lib/minio-client';
import { getNacosConfig } from '@/lib/skill-center-config';
import { isValidNameSegment } from '@/lib/skill-package';
import {
  SkillEntry,
  SKILLS_BUCKET,
  SKILLS_METADATA_PREFIX,
} from '@/lib/skill-center-types';
import { zipSync } from 'fflate';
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

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.skills.nacos.name.download.route.GET.1') }, { status: 400 });
  }

  const bucket = getMinioBucket();
  if (!bucket) {
    return NextResponse.json({ error: $t('app.api.agentteams.skills.nacos.name.download.route.GET.2') }, { status: 503 });
  }

  const config = await getNacosConfig();
  if (!config) {
    return NextResponse.json({ error: $t('app.api.agentteams.skills.nacos.name.download.route.GET.3') }, { status: 400 });
  }

  try {
    const client = createMinioClient();
    const metadata = await getSkillMetadata(client, name);

    if (!metadata) {
      return NextResponse.json({ error: $t('app.api.agentteams.skills.nacos.name.download.route.GET.4') }, { status: 404 });
    }

    if (metadata.source !== 'nacos') {
      return NextResponse.json({ error: $t('app.api.agentteams.skills.nacos.name.download.route.GET.5') }, { status: 400 });
    }

    // Check if content is already cached in MinIO. Use a recursive listing
    // so sub-directories (scripts/, references/, …) are picked up when we
    // rebuild the ZIP — a non-recursive listing used to silently drop every
    // nested file and leave the consumer with only SKILL.md.
    const prefix = `${name}/`;
    const existingFiles: string[] = [];
    const existingStream = client.listObjects(SKILLS_BUCKET, prefix, true);
    for await (const obj of existingStream) {
      if (typeof obj.name !== 'string') continue;
      if (!obj.name.startsWith(prefix)) continue;
      const relative = obj.name.slice(prefix.length);
      if (!relative || relative.endsWith('/')) continue;
      existingFiles.push(relative);
    }

    if (existingFiles.length > 0) {
      // Reuse existing cached content
      const fileNames = existingFiles.slice().sort();
      if (fileNames.length === 0) {
        return NextResponse.json({ error: $t('app.api.agentteams.skills.nacos.name.download.route.GET.6') }, { status: 404 });
      }

      const entries: Record<string, Uint8Array> = {};
      for (const fileName of fileNames) {
        try {
          const stream = await client.getObject(SKILLS_BUCKET, `${name}/${fileName}`);
          const chunks: Buffer[] = [];
          await new Promise<void>((resolve, reject) => {
            stream.on('data', (chunk: Buffer) => chunks.push(chunk));
            stream.on('end', () => resolve());
            stream.on('error', reject);
          });
          entries[fileName] = new Uint8Array(Buffer.concat(chunks));
        } catch {
          // skip unreadable files
        }
      }

      const zipBytes = zipSync(entries);
      return new NextResponse(Buffer.from(zipBytes), {
        status: 200,
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${name}.zip"`,
          'Content-Length': String(zipBytes.length),
        },
      });
    }

    // Not cached — fetch from Nacos
    let nacosResult: NacosZipResult;
    try {
      nacosResult = await fetchNacosSkillZip(name, config);
    } catch (nacosErr) {
      return NextResponse.json({
        error: nacosErr instanceof Error ? nacosErr.message : $t('app.api.agentteams.skills.nacos.name.download.route.GET.7'),
      }, { status: 502 });
    }

    // Parse the ZIP to extract and cache files
    try {
      const { unzipSync } = await import('fflate');
      const entries = unzipSync(nacosResult.zipBytes);
      const files = Object.entries(entries).map(([relativePath, data]) => ({
        relativePath,
        data: data as Uint8Array,
      }));

      if (files.length === 0) {
        return NextResponse.json({ error: $t('app.api.agentteams.skills.nacos.name.download.route.GET.8') }, { status: 502 });
      }

      await cacheSkillContent(client, name, files);

      const zipBuffer = Buffer.from(nacosResult.zipBytes);
      return new NextResponse(zipBuffer, {
        status: 200,
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${name}.zip"`,
          'Content-Length': String(zipBuffer.length),
        },
      });
    } catch {
      // If the content is not a valid ZIP, return it as-is (might be raw bytes)
      const zipBuffer = Buffer.from(nacosResult.zipBytes);
      return new NextResponse(zipBuffer, {
        status: 200,
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${name}.zip"`,
          'Content-Length': String(zipBuffer.length),
        },
      });
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : $t('app.api.agentteams.skills.nacos.name.download.route.GET.9');
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
