import { NextRequest, NextResponse } from 'next/server';
import { createMinioClient, getMinioBucket } from '@/lib/minio-client';
import { isValidNameSegment } from '@/lib/skill-package';
import { enforceServerSideRbac } from '@/lib/server-auth';
import { isSensitiveFileName } from '@/lib/sensitive-files';
import { $t } from '@/lib/i18n';

async function hasPrefix(client: ReturnType<typeof createMinioClient>, bucket: string, prefix: string): Promise<boolean> {
  return new Promise((resolve) => {
    const stream = client.listObjects(bucket, prefix, false);
    stream.on('data', () => { stream.destroy(); resolve(true); });
    stream.on('end', () => resolve(false));
    stream.on('error', () => resolve(false));
  });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  const subdir = request.nextUrl.searchParams.get('prefix') ?? '';

  const denied = await enforceServerSideRbac(request, 'update', 'worker', name);
  if (denied) return denied;

  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.files.upload.route.POST.1') }, { status: 400 });
  }

  const bucket = getMinioBucket();
  if (!bucket) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.files.upload.route.POST.2') }, { status: 503 });
  }

  try {
    const form = await request.formData();
    const file = form.get('file') as File | null;
    if (!file) {
      return NextResponse.json({ error: $t('app.api.agentteams.workers.name.files.upload.route.POST.3') }, { status: 400 });
    }

    const client = createMinioClient();
    const directRoot = `${name}/`;
    const agentsRoot = `agents/${name}/`;
    const rootPrefix = (await hasPrefix(client, bucket, directRoot)) ? directRoot : agentsRoot;

    const dirSuffix = subdir
      ? (subdir.startsWith(directRoot) ? subdir.slice(directRoot.length) : subdir)
      : '';
    const keyPrefix = `${rootPrefix}${dirSuffix}`;
    const safeFileName = file.name.replace(/[<>:"/\\|?*]/g, '_');
    const key = `${keyPrefix}${safeFileName}`;

    // B1: no writes to sensitive paths (prevents overwriting credential files like credentials.yaml via upload)
    const rel = key.replace(/^agents\//, '').startsWith(`${name}/`) ? key.replace(/^agents\//, '').slice(name.length + 1) : '';
    if (isSensitiveFileName(safeFileName, rel)) {
      return NextResponse.json({ error: $t('app.api.agentteams.workers.name.files.upload.route.POST.4') }, { status: 403 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    await client.putObject(bucket, key, buffer, file.size, {
      'content-type': file.type || 'application/octet-stream',
    });

    return NextResponse.json({
      success: true,
      key,
      size: file.size,
      name: file.name,
    });
  } catch (err) {
    return NextResponse.json(
      { error: $t('app.api.agentteams.workers.name.files.upload.route.POST.6', err instanceof Error ? err.message : $t('app.api.agentteams.workers.name.files.upload.route.POST.5')) },
      { status: 502 },
    );
  }
}
