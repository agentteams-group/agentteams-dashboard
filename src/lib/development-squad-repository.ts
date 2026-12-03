import { $t } from '@/lib/i18n';
export function developmentSquadNameError(name: string): string | null {
  return /^[a-z](?:[a-z0-9-]{0,8}[a-z0-9])?$/.test(name)
    ? null : $t('lib.development-squad-repository.developmentSquadNameError.1');
}

export function developmentSquadRepositorySlug(input: string): string | null {
  const slug = input.trim().replace(/^https:\/\/github\.com\//i, '').replace(/\/$/, '');
  if (slug.endsWith('/.') || slug.endsWith('/..')) return null;
  return /^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9_.-]+$/.test(slug) ? slug : null;
}
