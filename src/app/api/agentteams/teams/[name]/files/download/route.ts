import { NextRequest, NextResponse } from 'next/server';
import { Readable } from 'node:stream';
import type { Client } from 'minio';
import { createMinioClient, getMinioBucket } from '@/lib/minio-client';
import { isValidNameSegment } from '@/lib/skill-package';
import { enforceServerSideRbac } from '@/lib/server-auth';
import { isSensitiveObjectKey } from '@/lib/sensitive-files';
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
  const key = request.nextUrl.searchParams.get('key') || '';

  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.teams.name.files.download.route.GET.1') }, { status: 400 });
  }

  // SEC-03: aligned with the double gate of workers/[name]/files/download —
  // (1) server RBAC: team visibility is decided by session identity (L2 team scope / L1 global read-only);
  // (2) sensitive file filtering (credentials/.ssh etc.): uniform 404, existence not disclosed.
  const denied = await enforceServerSideRbac(request, 'view', 'team', name);
  if (denied) return denied;

  const bucket = getMinioBucket();
  if (!bucket) {
    return NextResponse.json({ error: $t('app.api.agentteams.teams.name.files.download.route.GET.2') }, { status: 503 });
  }

  if (!key.startsWith(`teams/${name}/`)) {
    return NextResponse.json({ error: $t('app.api.agentteams.teams.name.files.download.route.GET.3') }, { status: 400 });
  }

  if (isSensitiveObjectKey(key)) {
    return NextResponse.json({ error: $t('app.api.agentteams.teams.name.files.download.route.GET.4') }, { status: 404 });
  }

  try {
    const client = createMinioClient();
    const result = await tryStatAndGet(client, bucket, key);
    if (!result) {
      return NextResponse.json({ error: $t('app.api.agentteams.teams.name.files.download.route.GET.5') }, { status: 404 });
    }

    const { stat, stream: nodeStream } = result;
    const webStream = Readable.toWeb(nodeStream) as ReadableStream;
    const headers = new Headers();
    headers.set('Content-Type', stat.metaData?.['content-type'] || 'application/octet-stream');
    headers.set('Content-Length', String(stat.size));
    headers.set('Content-Disposition', `attachment; filename="${encodeURIComponent(key.split('/').pop() || key)}"`);

    return new NextResponse(webStream, { headers });
  } catch {
    return NextResponse.json({ error: $t('app.api.agentteams.teams.name.files.download.route.GET.6') }, { status: 502 });
  }
}
