import { NextRequest, NextResponse } from 'next/server';
import { createMinioClient, getMinioBucket } from '@/lib/minio-client';
import { isValidNameSegment } from '@/lib/skill-package';
import { enforceServerSideRbac } from '@/lib/server-auth';
import { $t } from '@/lib/i18n';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  const subdir = request.nextUrl.searchParams.get('prefix') ?? '';

  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.teams.name.files.upload.route.POST.1') }, { status: 400 });
  }

  const denied = await enforceServerSideRbac(request, 'update', 'team', name);
  if (denied) return denied;

  const bucket = getMinioBucket();
  if (!bucket) {
    return NextResponse.json({ error: $t('app.api.agentteams.teams.name.files.upload.route.POST.2') }, { status: 503 });
  }

  try {
    const form = await request.formData();
    const file = form.get('file') as File | null;
    if (!file) {
      return NextResponse.json({ error: $t('app.api.agentteams.teams.name.files.upload.route.POST.3') }, { status: 400 });
    }

    const client = createMinioClient();
    const teamRoot = `teams/${name}/`;
    const dirSuffix = subdir.startsWith(teamRoot)
      ? subdir.slice(teamRoot.length)
      : subdir;
    const safeFileName = file.name.replace(/[<>:"/\\|?*]/g, '_');
    const key = `${teamRoot}${dirSuffix}${safeFileName}`;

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
      { error: $t('app.api.agentteams.teams.name.files.upload.route.POST.5', err instanceof Error ? err.message : $t('app.api.agentteams.teams.name.files.upload.route.POST.4')) },
      { status: 502 },
    );
  }
}
