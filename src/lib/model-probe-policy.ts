import { $t } from '@/lib/i18n';
export interface ModelProbePolicy {
  allowedHosts: string[];
  allowPrivateNetwork: boolean;
  revision: string;
  source: 'environment' | 'persistent';
}
export const MODEL_PROBE_POLICY_PATH = '/api/agentteams/models/probe-policy';
export async function parseModelProbePolicy(response: Response): Promise<ModelProbePolicy> {
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if ([404, 405, 501].includes(response.status)) throw new Error($t('lib.model-probe-policy.parseModelProbePolicy.1'));
    if (response.status === 401) throw new Error($t('lib.model-probe-policy.parseModelProbePolicy.2'));
    if (response.status === 403) throw new Error($t('lib.model-probe-policy.parseModelProbePolicy.3'));
    if (response.status === 409) throw new Error($t('lib.model-probe-policy.parseModelProbePolicy.4'));
    throw new Error(typeof data?.error === 'string' ? data.error : $t('lib.model-probe-policy.parseModelProbePolicy.5'));
  }
  if (!data || !Array.isArray(data.allowedHosts) || data.allowedHosts.some((host: unknown) => typeof host !== 'string') || typeof data.allowPrivateNetwork !== 'boolean' || typeof data.revision !== 'string') throw new Error($t('lib.model-probe-policy.parseModelProbePolicy.6'));
  return data;
}
