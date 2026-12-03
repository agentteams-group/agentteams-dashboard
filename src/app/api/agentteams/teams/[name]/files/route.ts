import { NextRequest, NextResponse } from 'next/server';
import { createMinioClient, getMinioBucket } from '@/lib/minio-client';
import { isValidNameSegment } from '@/lib/skill-package';
import { enforceServerSideRbac } from '@/lib/server-auth';
import { isSensitiveObjectKey } from '@/lib/sensitive-files';
import type { StorageObject } from '@/lib/agentteams-api';
import { $t } from '@/lib/i18n';

// AgentTeams team workspace layout (see team-tasks/route.ts):
//   teams/{team}/shared/tasks/{task-id}/meta.json
//   teams/{team}/shared/projects/{project-id}/meta.json
// This route browses the same `teams/{team}/` tree non-recursively so the
// team room can show its shared workspace files.

function listFiles(
  client: ReturnType<typeof createMinioClient>,
  bucket: string,
  prefix: string,
): Promise<StorageObject[]> {
  return new Promise((resolve, reject) => {
    const objects: StorageObject[] = [];
    const stream = client.listObjects(bucket, prefix, false);
    stream.on('data', (obj: Record<string, unknown>) => {
      if (typeof obj.prefix === 'string') {
        objects.push({ key: obj.prefix, size: 0, isPrefix: true });
      } else if (typeof obj.name === 'string') {
        objects.push({
          key: obj.name,
          size: typeof obj.size === 'number' ? obj.size : 0,
          lastModified: obj.lastModified ? String(obj.lastModified) : undefined,
          etag: typeof obj.etag === 'string' ? obj.etag : undefined,
        });
      }
    });
    stream.on('error', reject);
    stream.on('end', () => resolve(objects));
  });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  const subPrefix = request.nextUrl.searchParams.get('prefix') ?? '';
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.teams.name.files.route.GET.1') }, { status: 400 });
  }

  // SEC-03: aligned with the workers/[name]/files read entry — list also gets a server-side RBAC gate
  // and filters sensitive entries (credentials/.ssh etc.), not exposing file keys to out-of-scope users.
  const denied = await enforceServerSideRbac(request, 'view', 'team', name);
  if (denied) return denied;

  const bucket = getMinioBucket();
  if (!bucket) {
    return NextResponse.json({ error: $t('app.api.agentteams.teams.name.files.route.GET.2') }, { status: 503 });
  }

  try {
    const client = createMinioClient();
    const teamRoot = `teams/${name}/`;
    // The client tracks prefixes as full keys; accept either a full key or a
    // path relative to the team root, then always list under teams/{name}/.
    const base = subPrefix.startsWith(teamRoot) ? subPrefix : `${teamRoot}${subPrefix}`;
    const objects = await listFiles(client, bucket, base);
    // Scope narrowing + sensitive entry filtering: credentials/.ssh etc. are not listed.
    const trimmed = objects.filter((obj) => {
      if (obj.key !== base && !obj.key.startsWith(base)) return false;
      return !isSensitiveObjectKey(obj.key);
    });
    return NextResponse.json({
      objects: trimmed,
      prefix: subPrefix,
      root: teamRoot,
    });
  } catch {
    return NextResponse.json({ error: $t('app.api.agentteams.teams.name.files.route.GET.3') }, { status: 502 });
  }
}
