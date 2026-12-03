import { NextRequest, NextResponse } from 'next/server';
import type { BucketItem, Client } from 'minio';
import { createMinioClient, getMinioBucket } from '@/lib/minio-client';
import { enforceLevelOnlyRbac, readServerIdentity } from '@/lib/server-auth';
import { publicMcpRecord, readMcpRecord, withMcpRecordLock, type ManagedMcpRecord } from '@/lib/server/mcp-management';
import { callControllerAsset } from '@/app/api/higress/controller-helper';
import { $t } from '@/lib/i18n';

const MCP_SERVERS_PREFIX = 'mcp-servers/';

interface McpServerConfig {
  name: string;
  url: string;
  transport: string;
  type?: string;
  timeout?: number;
  headers?: Record<string, string>;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

function isValidMcpName(name: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name);
}

async function listAllObjects(client: Client, bucket: string, prefix: string): Promise<BucketItem[]> {
  const objects: BucketItem[] = [];
  const stream = client.listObjects(bucket, prefix, true);
  for await (const obj of stream) {
    objects.push(obj);
  }
  return objects;
}

export async function GET(request: NextRequest) {
  try {
    // Managed saves go through Controller; read the same directory before
    // consulting legacy registrations. Asset management requires level 3.
    if (readServerIdentity(request)?.level === 3) {
      const managed = await callControllerAsset(request, 'mcps', { action: 'list' });
      if (managed) return NextResponse.json(managed.body, { status: managed.response.status });
    }

    const bucket = getMinioBucket();
    if (!bucket) {
      return NextResponse.json({ error: $t('app.api.agentteams.mcps.route.GET.1') }, { status: 503 });
    }

    const client = createMinioClient();
    const objects = await listAllObjects(client, bucket, MCP_SERVERS_PREFIX);
    const servers: McpServerConfig[] = [];

    for (const obj of objects) {
      const key = obj.name;
      if (!key?.endsWith('.json')) continue;
      const name = key.slice(MCP_SERVERS_PREFIX.length, -5);
      if (!isValidMcpName(name)) continue;

      try {
        const stream = await client.getObject(bucket, key);
        const data = await new Promise<Buffer>((resolve, reject) => {
          const chunks: Buffer[] = [];
          stream.on('data', (chunk: Buffer) => chunks.push(chunk));
          stream.on('end', () => resolve(Buffer.concat(chunks)));
          stream.on('error', reject);
        });
        const config = JSON.parse(data.toString('utf-8')) as McpServerConfig;
        if (config.name && config.url && config.transport) {
          servers.push((config as unknown as ManagedMcpRecord).managed ? publicMcpRecord(config as unknown as ManagedMcpRecord, readServerIdentity(request)?.level === 3) : config);
        }
      } catch {
        // skip corrupted entries
      }
    }

    return NextResponse.json({ servers: servers.sort((a, b) => a.name.localeCompare(b.name)) });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : $t('app.api.agentteams.mcps.route.GET.2');
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

export async function POST(request: NextRequest) {
  const bucket = getMinioBucket();
  if (!bucket) {
    return NextResponse.json({ error: $t('app.api.agentteams.mcps.route.POST.1') }, { status: 503 });
  }

  let body: { name?: string; url?: string; transport?: string; type?: string; timeout?: number; headers?: Record<string, string>; description?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: $t('app.api.agentteams.mcps.route.POST.2') }, { status: 400 });
  }

  const denied = await enforceLevelOnlyRbac(request, 'create', 'mcp', body.name ?? 'new-mcp');
  if (denied) return denied;

  const { name, url, transport, type, timeout, headers, description } = body;

  if (!name || !isValidMcpName(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.mcps.route.POST.3') }, { status: 400 });
  }
  if (!url || typeof url !== 'string' || !url.startsWith('http')) {
    return NextResponse.json({ error: $t('app.api.agentteams.mcps.route.POST.4') }, { status: 400 });
  }
  if (!transport || !['sse', 'streaminghttp'].includes(transport)) {
    return NextResponse.json({ error: $t('app.api.agentteams.mcps.route.POST.5') }, { status: 400 });
  }

  return withMcpRecordLock(name, async () => {
    if ((await readMcpRecord(name))?.managed) return NextResponse.json({ error: $t('app.api.agentteams.mcps.route.POST.6') }, { status: 409 });

    const now = new Date().toISOString();
    const config: McpServerConfig = {
      name,
      url,
      transport,
      type: type || undefined,
      timeout: timeout || undefined,
      headers: headers || undefined,
      description: description || undefined,
      createdAt: now,
      updatedAt: now,
    };

    try {
      const client = createMinioClient();
      const key = `${MCP_SERVERS_PREFIX}${name}.json`;
      const data = Buffer.from(JSON.stringify(config, null, 2));
      await client.putObject(bucket, key, data, data.length, {
        'Content-Type': 'application/json',
      });
      return NextResponse.json({ success: true, ...config }, { status: 201 });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : $t('app.api.agentteams.mcps.route.POST.7');
      return NextResponse.json({ error: message }, { status: 502 });
    }
  });
}
