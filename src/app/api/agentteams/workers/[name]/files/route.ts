import { NextRequest, NextResponse } from 'next/server';
import { createMinioClient, getMinioBucket } from '@/lib/minio-client';
import { isValidNameSegment } from '@/lib/skill-package';
import type { StorageObject } from '@/lib/agentteams-api';
import { enforceServerSideRbac } from '@/lib/server-auth';
import { isSensitiveFileName } from '@/lib/sensitive-files';
import { $t } from '@/lib/i18n';

function listFiles(client: ReturnType<typeof createMinioClient>, bucket: string, prefix: string): Promise<StorageObject[]> {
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

function stripAgentsPrefix(name: string, objects: StorageObject[]): StorageObject[] {
  const prefix = `${name}/`;
  return objects
    .map((obj) => {
      if (obj.key.startsWith('agents/')) {
        return { ...obj, key: obj.key.slice('agents/'.length) };
      }
      return obj;
    })
    .filter((obj) => obj.key === prefix || obj.key.startsWith(prefix))
    // B1: sensitive files don't enter the file list (server-side filtering, not hiding buttons)
    .filter((obj) => {
      const rel = obj.key.startsWith(prefix) ? obj.key.slice(prefix.length) : '';
      const base = rel.split('/').pop() || '';
      return !isSensitiveFileName(base, rel);
    });
}

/** B1: filter sensitive entries after stripping the {name}/ prefix (reused by the non-agents/ direct listing path). */
function filterSensitive(name: string, objects: StorageObject[]): StorageObject[] {
  const prefix = `${name}/`;
  return objects.filter((obj) => {
    if (!obj.key.startsWith(prefix)) return true;
    const rel = obj.key.slice(prefix.length);
    const base = rel.split('/').pop() || '';
    return !isSensitiveFileName(base, rel);
  });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  const subPrefix = request.nextUrl.searchParams.get('prefix') ?? '';
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.files.route.GET.1') }, { status: 400 });
  }

  // B1 (maintainer 1.2.4 integration acceptance report): the list entry point likewise had no visibility check —
  // a restricted user could list all file keys of out-of-scope Workers. Add RBAC gate +
  // sensitive entry filtering (same definition as download).
  const denied = await enforceServerSideRbac(request, 'view', 'worker', name);
  if (denied) return denied;

  const bucket = getMinioBucket();
  if (!bucket) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.files.route.GET.2') }, { status: 503 });
  }

  try {
    const client = createMinioClient();

    const resolvePrefix = (base: string): string =>
      base.startsWith(`${name}/`) ? base : `${name}/${base}`;

    const tryList = async (prefix: string) => await listFiles(client, bucket, prefix);

    if (subPrefix) {
      const direct = await tryList(resolvePrefix(subPrefix));
      if (direct.length > 0) return NextResponse.json({ objects: filterSensitive(name, direct), prefix: subPrefix });

      const agentsFallback = stripAgentsPrefix(name, await tryList(`agents/${resolvePrefix(subPrefix)}`));
      return NextResponse.json({ objects: agentsFallback, prefix: subPrefix });
    }

    const rootPrefix = `${name}/`;
    const rootObjects = await tryList(rootPrefix);
    if (rootObjects.length > 0) {
      return NextResponse.json({ objects: filterSensitive(name, rootObjects), prefix: '' });
    }

    const agentsObjects = stripAgentsPrefix(name, await tryList(`agents/${rootPrefix}`));
    return NextResponse.json({ objects: agentsObjects, prefix: '' });
  } catch {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.files.route.GET.3') }, { status: 502 });
  }
}
