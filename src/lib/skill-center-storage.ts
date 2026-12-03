import { createMinioClient, getMinioBucket } from './minio-client';
import {
  SkillEntry,
  NacosConfig,
  SKILLS_BUCKET,
  SKILLS_METADATA_PREFIX,
  SKILL_NAME_PATTERN,
  GLOBAL_SKILLS_PREFIX,
  CUSTOM_SKILL_MARKER,
} from './skill-center-types';
import { isValidNameSegment, parseSkillFrontmatter } from './skill-package';
import { $t } from '@/lib/i18n';

export { SKILLS_BUCKET, SKILLS_METADATA_PREFIX, SKILL_NAME_PATTERN, GLOBAL_SKILLS_PREFIX, CUSTOM_SKILL_MARKER };

// Structured minimal client surface (structurally satisfied by the minio Client; tests can inject duck-typed stubs).
// Narrowed per function to the methods actually used, to avoid requiring the full Client's 100+ members.
// The iteration protocol uses the wide done?: boolean shape (superset of the standard IteratorResult union,
// compatible with hand-written test stubs); consumers narrow via as AsyncIterable.
export interface SkillObjectListItem {
  name?: string;
  prefix?: string;
}

export interface SkillListStream {
  [Symbol.asyncIterator](): {
    next: () => Promise<{ done?: boolean; value?: SkillObjectListItem | undefined }>;
  };
}

export interface SkillReadStream {
  on?: (_event: string, _cb: (_chunk: Buffer) => void) => unknown;
  resume?: () => unknown;
  [Symbol.asyncIterator](): {
    next: () => Promise<{ done?: boolean; value?: Buffer | undefined }>;
  };
}

export interface SkillListObjects {
  listObjects: (
    _bucket: string,
    _prefix: string,
    _recursive: boolean,
  ) => SkillListStream;
}

export interface SkillGetObject {
  getObject: (
    _bucket: string,
    _key: string,
  ) => Promise<SkillReadStream>;
}

/** Event-style read surface of getSkillMetadata (on is required — satisfied by the real minio Client;
 * event-driven test stubs don't go through this function). */
export interface SkillGetObjectEvents {
  getObject: (
    _bucket: string,
    _key: string,
  ) => Promise<{
    on: (_event: string, _cb: (_chunk: Buffer) => void) => unknown;
    [Symbol.asyncIterator](): {
      next: () => Promise<{ done?: boolean; value?: Buffer | undefined }>;
    };
  }>;
}

export interface SkillPutObject {
  putObject: (
    _bucket: string,
    _key: string,
    _data: Buffer,
    _size?: number,
    _meta?: Record<string, string>,
  ) => Promise<unknown>;
}

export interface SkillBucketMgmt {
  bucketExists: (_name: string) => Promise<boolean>;
  makeBucket: (_name: string, _region?: string) => Promise<void>;
}

/**
 * Ensure the skills bucket exists, creating it if necessary
 */
export async function ensureSkillsBucket(client: SkillBucketMgmt): Promise<void> {
  const exists = await client.bucketExists(SKILLS_BUCKET);
  if (!exists) {
    await client.makeBucket(SKILLS_BUCKET);
  }
}

/**
 * Parse metadata from MinIO object or return null if not found
 */
export async function getSkillMetadata(client: SkillGetObjectEvents, skillName: string): Promise<SkillEntry | null> {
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

/**
 * Save a SkillEntry metadata to MinIO
 */
export async function saveSkillMetadata(client: SkillPutObject, entry: SkillEntry): Promise<void> {
  const key = `${SKILLS_METADATA_PREFIX}${entry.name}.json`;
  const data = Buffer.from(JSON.stringify(entry, null, 2));
  await client.putObject(
    SKILLS_BUCKET,
    key,
    data,
    data.length,
    { 'Content-Type': 'application/json' }
  );
}

/**
 * List all skills (custom + nacos) from MinIO
 */
export async function listSkills(client: SkillListObjects & SkillGetObjectEvents): Promise<SkillEntry[]> {
  const skills: SkillEntry[] = [];
  const stream = client.listObjects(SKILLS_BUCKET, SKILLS_METADATA_PREFIX, true) as AsyncIterable<SkillObjectListItem>;

  for await (const obj of stream) {
    if (!obj.name?.endsWith('.json')) continue;
    const name = obj.name.replace(SKILLS_METADATA_PREFIX, '').replace('.json', '');
    if (!isValidNameSegment(name) || !SKILL_NAME_PATTERN.test(name)) continue;

    const metadata = await getSkillMetadata(client, name);
    if (metadata) {
      skills.push(metadata);
    }
  }

  return skills.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Collects immediate "directory" prefixes under a base prefix. Returns a
 * unique sorted list of the first path segment after the base prefix.
 */
export async function collectFirstLevelPrefixes(
  client: SkillListObjects,
  bucket: string,
  basePrefix: string
): Promise<string[]> {
  const names = new Set<string>();
  const stream = client.listObjects(bucket, basePrefix, false) as AsyncIterable<SkillObjectListItem>;
  for await (const obj of stream) {
    if (typeof obj.prefix === 'string' && obj.prefix.startsWith(basePrefix)) {
      const remainder = obj.prefix.slice(basePrefix.length).replace(/\/+$/, '');
      const first = remainder.split('/')[0];
      if (first) names.add(first);
    }
  }
  return Array.from(names).sort();
}

/** Counts objects under a prefix by listing them. */
export async function countObjectsUnderPrefix(
  client: SkillListObjects,
  bucket: string,
  prefix: string
): Promise<number> {
  let count = 0;
  const stream = client.listObjects(bucket, prefix, true) as AsyncIterable<SkillObjectListItem>;
  for await (const _obj of stream) {
    count += 1;
  }
  return count;
}

async function readObjectText(
  client: SkillGetObject,
  bucket: string,
  key: string
): Promise<string | null> {
  try {
    const data = await client.getObject(bucket, key);
    const chunks: Buffer[] = [];
    for await (const chunk of data as AsyncIterable<Buffer>) {
      chunks.push(chunk as Buffer);
    }
    return Buffer.concat(chunks).toString('utf-8');
  } catch {
    return null;
  }
}

/** Returns true when the skill prefix carries the "uploaded by dashboard" marker. */
async function isCustomSkill(
  client: SkillGetObject,
  bucket: string,
  skillPrefix: string
): Promise<boolean> {
  try {
    const data = await client.getObject(bucket, `${skillPrefix}${CUSTOM_SKILL_MARKER}`);
    await data.resume?.();
    return true;
  } catch {
    return false;
  }
}

/** Reads description from a skill's SKILL.md if present, otherwise undefined. */
async function readSkillDescription(
  client: SkillGetObject,
  bucket: string,
  skillPrefix: string
): Promise<string> {
  const skillMd = await readObjectText(client, bucket, `${skillPrefix}SKILL.md`);
  if (!skillMd) return '';
  try {
    return parseSkillFrontmatter(skillMd).description ?? '';
  } catch {
    return '';
  }
}

/**
 * Lists globally-distributed skills stored under `agents/global/skills/` in
 * the main bucket. Each skill name is a first-level directory prefix. Skills
 * carrying the custom marker are tagged source='custom', otherwise 'builtin'.
 */
export async function listGlobalSkills(
  client: SkillListObjects & SkillGetObject,
  bucket: string
): Promise<SkillEntry[]> {
  const names = await collectFirstLevelPrefixes(client, bucket, GLOBAL_SKILLS_PREFIX);
  const now = new Date().toISOString();
  const entries: SkillEntry[] = [];
  for (const name of names) {
    if (!isValidNameSegment(name)) continue;
    const prefix = `${GLOBAL_SKILLS_PREFIX}${name}/`;
    const [description, fileCount, custom] = await Promise.all([
      readSkillDescription(client, bucket, prefix),
      countObjectsUnderPrefix(client, bucket, prefix),
      isCustomSkill(client, bucket, prefix),
    ]);
    entries.push({
      name,
      description,
      source: custom ? 'custom' : 'builtin',
      createdAt: now,
      updatedAt: now,
      fileCount,
    });
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Fetch Nacos skills from external registry, persist non-conflicting ones to MinIO,
 * and update lastSync info in config. Returns the Nacos skills that were saved.
 */
export async function syncNacosSkills(config: NacosConfig): Promise<{
  nacosSkills: SkillEntry[];
  updatedConfig: NacosConfig;
}> {
  const urlMatch = config.registryUrl.match(/^nacos:\/\/([^/]+)\/(.+)$/);
  if (!urlMatch) {
    return {
      nacosSkills: [],
      updatedConfig: { ...config, lastSyncAt: new Date().toISOString(), lastSyncStatus: 'error' as const, lastSyncError: $t('lib.skill-center-storage.syncNacosSkills.1') },
    };
  }

  const [, hostPort, namespace] = urlMatch;
  const protocol = config.protocol || 'http';
  const prefix = config.apiPrefix ?? '/nacos';
  const mode = config.mode || 'services';
  const apiBase = `${protocol}://${hostPort}`;

  // Login is always at /v1/auth/login regardless of mode
  let accessToken = '';
  let loginInfo = '';
  if (config.username && config.password) {
    try {
      const loginUrl = `${apiBase}/v1/auth/login`;
      const loginRes = await fetch(loginUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ username: config.username, password: config.password }),
        signal: AbortSignal.timeout(10000),
      });
      if (loginRes.ok) {
        const loginData = await loginRes.json() as { accessToken?: string };
        accessToken = loginData.accessToken || '';
        loginInfo = accessToken ? $t('lib.skill-center-storage.syncNacosSkills.2') : $t('lib.skill-center-storage.syncNacosSkills.3');
      } else {
        loginInfo = $t('lib.skill-center-storage.syncNacosSkills.4', loginRes.status);
      }
    } catch (err) {
      loginInfo = $t('lib.skill-center-storage.syncNacosSkills.5', err instanceof Error ? err.message : 'unknown');
    }
  } else {
    loginInfo = $t('lib.skill-center-storage.syncNacosSkills.6');
  }

  const tokenParam = accessToken ? `&accessToken=${encodeURIComponent(accessToken)}` : '';
  const nsParam = `namespaceId=${encodeURIComponent(namespace)}`;

  let listUrl: string;
  if (mode === 'skills') {
    // Nacos 3.2+ Skill Registry: /v3/console/ai/skills/list
    listUrl = `${apiBase}/v3/console/ai/skills/list?filterableForm=true&pageNo=1&pageSize=500&${nsParam}${tokenParam}`;
  } else {
    // Traditional service discovery: {prefix}/v1/ns/catalog/services
    listUrl = `${apiBase}${prefix}/v1/ns/catalog/services?pageNo=1&pageSize=500&${nsParam}${tokenParam}`;
  }

  let nacosSkills: SkillEntry[] = [];
  try {
    const response = await fetch(listUrl, { headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10000) });
    if (!response.ok) {
      let errorBody = '';
      try { errorBody = await response.text(); } catch { /* ignore */ }
      return {
        nacosSkills: [],
        updatedConfig: {
          ...config,
          lastSyncAt: new Date().toISOString(),
          lastSyncStatus: 'error' as const,
          lastSyncError: $t('lib.skill-center-storage.syncNacosSkills.7', response.status, mode, loginInfo, listUrl, errorBody.substring(0, 500)),
        },
      };
    }

    const data = await response.json();
    const allItems: Record<string, unknown>[] = [];

    if (mode === 'skills') {
      // Nacos 3.2 skill registry: { code: 0, data: { pageItems, pagesAvailable } }
      const body = data as { code?: number; data?: { pageItems?: Record<string, unknown>[]; pagesAvailable?: number } };
      if (body.code === 0 && body.data) {
        allItems.push(...(body.data.pageItems || []));
        // Fetch remaining pages
        for (let page = 2; page <= (body.data.pagesAvailable || 1); page++) {
          const pagedUrl = `${apiBase}/v3/console/ai/skills/list?filterableForm=true&pageNo=${page}&pageSize=500&${nsParam}${tokenParam}`;
          const pagedRes = await fetch(pagedUrl, { headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10000) });
          if (pagedRes.ok) {
            const pagedData = await pagedRes.json() as { data?: { pageItems?: Record<string, unknown>[] } };
            if (pagedData.data?.pageItems) {
              allItems.push(...pagedData.data.pageItems);
            }
          }
        }
      }
    } else {
      // Traditional naming: { code: 200, data: { serviceList } }
      if (data?.code === 200 && data?.data) {
        const rawData = data.data as { count?: number; serviceList?: Record<string, unknown>[] };
        if (Array.isArray(rawData.serviceList)) {
          allItems.push(...rawData.serviceList);
        }
      }
    }

    nacosSkills = allItems
      .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
      .map((item) => ({
        name: typeof item.name === 'string' ? item.name : (typeof item.serviceName === 'string' ? item.serviceName : ''),
        description: typeof item.description === 'string' ? item.description : '',
        source: 'nacos' as const,
        sourceAlias: config.alias || config.namespace || config.registryUrl.replace(/^nacos:\/\//, '').split('/').pop() || config.registryUrl,
        nacosVersion: typeof (item.labels as Record<string, unknown> | undefined)?.latest === 'string'
          ? (item.labels as Record<string, unknown>).latest as string
          : undefined,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        fileCount: 0,
      }))
      .filter((s) => !!s.name);
  } catch (err) {
    const message = err instanceof Error ? err.message : $t('lib.skill-center-storage.syncNacosSkills.8');
    return {
      nacosSkills: [],
      updatedConfig: { ...config, lastSyncAt: new Date().toISOString(), lastSyncStatus: 'error' as const, lastSyncError: message },
    };
  }

  const bucket = getMinioBucket();
  if (!bucket) {
    return {
      nacosSkills: [],
      updatedConfig: { ...config, lastSyncAt: new Date().toISOString(), lastSyncStatus: 'error' as const, lastSyncError: $t('lib.skill-center-storage.syncNacosSkills.9') },
    };
  }

  const client = createMinioClient();
  await ensureSkillsBucket(client);

  const existingSkills = await listSkills(client);
  const existingNames = new Set(existingSkills.map((s) => s.name));

  // Persist Nacos skills. For custom skills with the same name we only
  // refresh the source alias and timestamp. For nacos skills we update
  // in place when the version or description has changed so that
  // previously-distributed skill content stays fresh.
  const saved: SkillEntry[] = [];
  for (const skill of nacosSkills) {
    if (existingNames.has(skill.name)) {
      const existing = existingSkills.find((s) => s.name === skill.name);
      if (!existing) continue;
      if (existing.source !== 'nacos') {
        existing.sourceAlias = skill.sourceAlias;
        existing.updatedAt = new Date().toISOString();
        await saveSkillMetadata(client, existing);
        continue;
      }
      const versionChanged = skill.nacosVersion && skill.nacosVersion !== existing.nacosVersion;
      const descChanged = skill.description && skill.description !== existing.description;
      if (versionChanged || descChanged) {
        existing.description = skill.description || existing.description;
        existing.nacosVersion = skill.nacosVersion ?? existing.nacosVersion;
        existing.sourceAlias = skill.sourceAlias;
        existing.updatedAt = new Date().toISOString();
        await saveSkillMetadata(client, existing);
        saved.push(existing);
      }
      continue;
    }
    await saveSkillMetadata(client, skill);
    saved.push(skill);
  }

  const updatedConfig: NacosConfig = {
    ...config,
    lastSyncAt: new Date().toISOString(),
    lastSyncStatus: 'success' as const,
    lastSyncError: undefined,
  };

  return { nacosSkills: saved, updatedConfig };
}
