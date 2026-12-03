import { NextRequest, NextResponse } from 'next/server';
import { createMinioClient, getMinioBucket } from '@/lib/minio-client';
import { enforceLevelOnlyRbac } from '@/lib/server-auth';
import { $t } from '@/lib/i18n';

export async function GET(request: NextRequest) {
  const denied = await enforceLevelOnlyRbac(request, 'view', 'storage', 'buckets');
  if (denied) return denied;
  try {
    const client = createMinioClient();
    const configured = getMinioBucket();

    let buckets: Array<{ name: string; creationDate?: Date }>;
    try {
      buckets = await client.listBuckets();
    } catch {
      // Fallback to the configured bucket if ListBuckets is denied.
      buckets = configured ? [{ name: configured }] : [];
    }

    return NextResponse.json({ buckets });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : $t('app.api.agentteams.storage.buckets.route.GET.1');
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

// POST — Create a new bucket
export async function POST(request: NextRequest) {
  let body: { name?: string; bucket?: string } = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: $t('app.api.agentteams.storage.buckets.route.POST.1') }, { status: 400 });
  }
  const bucketName = body.name || body.bucket;
  const denied = await enforceLevelOnlyRbac(request, 'create', 'storage.bucket', bucketName || 'new-bucket');
  if (denied) return denied;
  try {
    if (!bucketName || typeof bucketName !== 'string') {
      return NextResponse.json({ error: $t('app.api.agentteams.storage.buckets.route.POST.2') }, { status: 400 });
    }

    const client = createMinioClient();
    const exists = await client.bucketExists(bucketName);
    if (exists) {
      return NextResponse.json({ error: $t('app.api.agentteams.storage.buckets.route.POST.3', bucketName) }, { status: 409 });
    }

    await client.makeBucket(bucketName);
    return NextResponse.json({ success: true, name: bucketName }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : $t('app.api.agentteams.storage.buckets.route.POST.4');
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
