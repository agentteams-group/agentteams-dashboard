import { tr } from '@/lib/tr';
export function developmentSquadNameError(name: string): string | null {
  return /^[a-z](?:[a-z0-9-]{0,8}[a-z0-9])?$/.test(name)
    ? null : tr('使用 1–10 位小写字母、数字或连字符，以字母开头，以字母或数字结尾。');
}

export function developmentSquadRepositorySlug(input: string): string | null {
  const slug = input.trim().replace(/^https:\/\/github\.com\//i, '').replace(/\/$/, '');
  if (slug.endsWith('/.') || slug.endsWith('/..')) return null;
  return /^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9_.-]+$/.test(slug) ? slug : null;
}
