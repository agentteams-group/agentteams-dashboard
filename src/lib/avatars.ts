import { apiUrl } from './api-base';
import { $t } from '@/lib/i18n';

export type AvatarKind = 'human' | 'agent';

export interface AvatarCatalog {
  series: { id: string; label: string }[];
  presets: { id: string; series: string; label: string }[];
}

const ANIMAL_NAMES = [
  $t('lib.avatars.ANIMAL_NAMES.1'), $t('lib.avatars.ANIMAL_NAMES.2'), $t('lib.avatars.ANIMAL_NAMES.3'), $t('lib.avatars.ANIMAL_NAMES.4'), $t('lib.avatars.ANIMAL_NAMES.5'), $t('lib.avatars.ANIMAL_NAMES.6'), $t('lib.avatars.ANIMAL_NAMES.7'), $t('lib.avatars.ANIMAL_NAMES.8'),
  $t('lib.avatars.ANIMAL_NAMES.9'), $t('lib.avatars.ANIMAL_NAMES.10'), $t('lib.avatars.ANIMAL_NAMES.11'), $t('lib.avatars.ANIMAL_NAMES.12'), $t('lib.avatars.ANIMAL_NAMES.13'), $t('lib.avatars.ANIMAL_NAMES.14'), $t('lib.avatars.ANIMAL_NAMES.15'), $t('lib.avatars.ANIMAL_NAMES.16'),
];

const MODEL_GIRLS = [
  ['deepseek', 'DeepSeek'], ['gpt', 'GPT'], ['qwen', $t('lib.avatars.MODEL_GIRLS.1')], ['claude', 'Claude'],
  ['kimi', 'Kimi'], ['glm', 'GLM'], ['gemini', 'Gemini'], ['grok', 'Grok'],
] as const;

export function builtInAvatarCatalog(kind: AvatarKind): AvatarCatalog {
  const series = kind === 'agent'
    ? [{ id: 'animal', label: $t('lib.avatars.builtInAvatarCatalog.1') }, { id: 'pixelbot', label: $t('lib.avatars.builtInAvatarCatalog.2') }, { id: 'model-girl', label: $t('lib.avatars.builtInAvatarCatalog.3') }]
    : [{ id: 'open-peeps', label: $t('lib.avatars.builtInAvatarCatalog.4') }, { id: 'shapes', label: $t('lib.avatars.builtInAvatarCatalog.5') }];
  return {
    series,
    presets: series.flatMap(({ id, label }) => {
      if (id === 'model-girl') {
        return MODEL_GIRLS.map(([key, name]) => ({ id: `${id}-${key}`, series: id, label: name }));
      }
      const names = id === 'animal' ? ANIMAL_NAMES : Array.from({ length: 6 }, (_, i) => `${label} ${i + 1}`);
      return names.map((name, i) => ({ id: `${id}-${i + 1}`, series: id, label: name }));
    }),
  };
}

export function defaultAvatarSeries(kind: AvatarKind) {
  return kind === 'agent' ? 'animal' : 'open-peeps';
}

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
export const AVATAR_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

export function defaultAvatarPreset(kind: AvatarKind, name: string) {
  const series = defaultAvatarSeries(kind);
  const count = kind === 'agent' ? ANIMAL_NAMES.length : 6;
  let hash = 2166136261;
  for (const character of name) {
    hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619);
  }
  return `${series}-${(hash >>> 0) % count + 1}`;
}

export function avatarAssetPath(preset: string): string {
  return `${preset.startsWith('local-') ? 'local/' : ''}${preset}.png`;
}

export function avatarAssetUrl(preset: string): string {
  return `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/avatars/${avatarAssetPath(preset)}`;
}

export function avatarEndpoint(kind: AvatarKind, name: string, revision?: number): string {
  return apiUrl(`/api/agentteams/avatars/${kind}/${encodeURIComponent(name)}${revision ? `?v=${revision}` : ''}`);
}
