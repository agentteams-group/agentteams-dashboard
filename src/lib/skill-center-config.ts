/**
 * Skill Center configuration management
 * Stores Nacos registry configuration persistently in MinIO
 */

import { createMinioClient, getMinioBucket } from '@/lib/minio-client';
import { $t } from '@/lib/i18n';

const CONFIG_OBJECT_KEY = 'skills/config/nacos.json';

/**
 * Password mask placeholder in GET/PUT responses. GET substitutes it for the real password; PUT receiving it means
 * "keep the stored password" (client didn't modify the password field), and the route refills the real value from storage.
 */
export const NACOS_PASSWORD_MASK = '__nacos-saved__';

export function isNacosPasswordMask(value: string | undefined): boolean {
  return value === NACOS_PASSWORD_MASK;
}

/** Return a masked copy of the config (password replaced with the placeholder); null/no password returns as is. */
export function maskNacosConfig(config: NacosConfig | null): NacosConfig | null {
  if (!config?.password) return config;
  return { ...config, password: NACOS_PASSWORD_MASK };
}

export interface NacosConfig {
  registryUrl: string;
  namespace: string;
  alias?: string;
  protocol?: 'http' | 'https';
  apiPrefix?: string;
  mode?: 'services' | 'skills';
  username?: string;
  password?: string;
  lastSyncAt?: string;
  lastSyncStatus?: 'success' | 'error';
  lastSyncError?: string;
}

export interface SkillCenterConfigData {
  nacos?: NacosConfig;
  updatedAt: string;
}

export async function getNacosConfig(): Promise<NacosConfig | null> {
  try {
    const client = createMinioClient();
    const bucket = getMinioBucket();
    if (!bucket) return null;

    const stream = await client.getObject(bucket, CONFIG_OBJECT_KEY);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(chunk);
    }
    const data = JSON.parse(Buffer.concat(chunks).toString('utf-8')) as SkillCenterConfigData;
    return data.nacos || null;
  } catch {
    return null;
  }
}

export async function setNacosConfig(config: NacosConfig): Promise<void> {
  const client = createMinioClient();
  const bucket = getMinioBucket();
  if (!bucket) throw new Error($t('lib.skill-center-config.setNacosConfig.1'));

  const data: SkillCenterConfigData = {
    nacos: config,
    updatedAt: new Date().toISOString(),
  };
  const body = JSON.stringify(data, null, 2);
  await client.putObject(bucket, CONFIG_OBJECT_KEY, body, body.length, {
    'Content-Type': 'application/json',
  });
}

export async function clearNacosConfig(): Promise<void> {
  try {
    const client = createMinioClient();
    const bucket = getMinioBucket();
    if (!bucket) return;
    await client.removeObject(bucket, CONFIG_OBJECT_KEY);
  } catch {
    // ignore
  }
}
