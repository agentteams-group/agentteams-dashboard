import { NextRequest, NextResponse } from 'next/server';
import { Readable } from 'node:stream';
import type { Client } from 'minio';
import { createMinioClient, getMinioBucket } from '@/lib/minio-client';
import { isValidNameSegment } from '@/lib/skill-package';
import { enforceServerSideRbac } from '@/lib/server-auth';
import { isSensitiveFileName } from '@/lib/sensitive-files';
import { $t } from '@/lib/i18n';

async function tryStatAndGet(
  client: Client,
  bucket: string,
  key: string,
): Promise<{ stat: Awaited<ReturnType<Client['statObject']>>; stream: Readable } | null> {
  try {
    const stat = await client.statObject(bucket, key);
    const stream = await client.getObject(bucket, key);
    return { stat, stream };
  } catch {
    return null;
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  const rawKey = request.nextUrl.searchParams.get('key') || '';
  const key = rawKey.startsWith('agents/') ? rawKey.slice('agents/'.length) : rawKey;

  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.files.download.route.GET.1') }, { status: 400 });
  }

  // B1 (maintainer 1.2.4 integration acceptance report): file download was a separate hole: it only checked the key prefix,
  // so restricted users (L2 team scope / L3 read-only designated Workers) could bypass Worker visibility and fetch any
  // file of this Worker (including credentials.yaml). Two gates:
  // (1) server-side RBAC (same engine as the main workers route): visibility decided by session identity;
  // (2) sensitive file filter (aligned with the plugin's shared _kb_is_sensitive definition): uniform 404,
  //    existence not revealed.
  const denied = await enforceServerSideRbac(request, 'view', 'worker', name);
  if (denied) return denied;

  const relKey = key.startsWith(`${name}/`) ? key.slice(name.length + 1) : '';
  const base = relKey.split('/').pop() || '';
  if (isSensitiveFileName(base, relKey)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.files.download.route.GET.2') }, { status: 404 });
  }

  const bucket = getMinioBucket();
  if (!bucket) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.files.download.route.GET.3') }, { status: 503 });
  }

  if (!key.startsWith(`${name}/`)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.files.download.route.GET.4') }, { status: 400 });
  }

  try {
    const client = createMinioClient();
    let result = await tryStatAndGet(client, bucket, key);
    if (!result) {
      result = await tryStatAndGet(client, bucket, `agents/${key}`);
    }
    if (!result) {
      return NextResponse.json({ error: $t('app.api.agentteams.workers.name.files.download.route.GET.5') }, { status: 404 });
    }

    const { stat, stream: nodeStream } = result;
    const webStream = Readable.toWeb(nodeStream) as ReadableStream;
    const headers = new Headers();
    headers.set('Content-Type', stat.metaData?.['content-type'] || 'application/octet-stream');
    headers.set('Content-Length', String(stat.size));
    headers.set('Content-Disposition', `attachment; filename="${encodeURIComponent(key.split('/').pop() || key)}"`);

    return new NextResponse(webStream, { headers });
  } catch {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.files.download.route.GET.6') }, { status: 502 });
  }
}
