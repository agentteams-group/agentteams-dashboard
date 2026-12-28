import { readBounded } from '@/lib/artifact-copies';
import { previewMaxBytes } from '@/lib/preview-limit';

type Change = { path: string; additions: number; deletions: number; diff?: string; patchName?: string };
export type Repository = {
  executionId?: string; worker?: string; dirty?: boolean;
  repo: string; branch: string; base: string; head: string;
  baseSha?: string; patchName?: string;
  status: 'local' | 'draft' | 'candidate'; url?: string; files: Change[];
};

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function relative(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 4096 && value.trim() === value &&
    !/[\\:\p{Cc}\p{Cf}]/u.test(value) &&
    value.split('/').every(part => !!part.trim() && part !== '.' && part !== '..');
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function validRef(value: unknown): value is string {
  return relative(value) && value !== '@' && !/(^-|\.\.|@\{|[\s~^?*\[]|\.$)/.test(value) &&
    value.split('/').every(part => !part.startsWith('.') && !part.endsWith('.lock'));
}

function repository(item: unknown): item is Repository {
  if (!record(item) || typeof item.repo !== 'string' || !relative(item.repo) ||
      !/^[\w.-]+\/[\w.-]+$/.test(item.repo) || !validRef(item.base) || !validRef(item.branch) ||
      typeof item.head !== 'string' || !/^[a-f\d]{7,64}$/i.test(item.head) ||
      (item.baseSha !== undefined && (typeof item.baseSha !== 'string' || !/^[a-f\d]{40}$/i.test(item.baseSha))) ||
      (item.patchName !== undefined && !relative(item.patchName)) ||
      (item.status !== 'local' && item.status !== 'draft' && item.status !== 'candidate') ||
      (item.dirty !== undefined && typeof item.dirty !== 'boolean') ||
      (item.worker !== undefined && (typeof item.worker !== 'string' || !relative(item.worker))) ||
      (item.executionId !== undefined && (typeof item.executionId !== 'string' || !/^[\w-]+$/.test(item.executionId))) ||
      !Array.isArray(item.files) || (!item.files.length &&
        !(item.status === 'local' && item.executionId && item.worker && item.baseSha))) return false;

  if (item.url !== undefined) {
    const match = typeof item.url === 'string' && /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/[1-9]\d*\/?$/.exec(item.url);
    if (!match || match[1].toLowerCase() !== item.repo.toLowerCase()) return false;
  }
  const paths = new Set<string>();
  let additions = 0, deletions = 0;
  for (const file of item.files) {
    if (!record(file) || !relative(file.path) || paths.has(file.path) ||
        (file.patchName !== undefined && !relative(file.patchName)) ||
        (file.diff !== undefined && (typeof file.diff !== 'string' || !/^diff --git [^\r\n]+/.test(file.diff))) ||
        !count(file.additions) || !count(file.deletions)) return false;
    paths.add(file.path);
    additions += file.additions;
    deletions += file.deletions;
  }
  return count(additions) && count(deletions);
}

export function publication(value: unknown, taskId: string): Repository[] | null {
  return record(value) && value.version === 1 && value.taskId === taskId &&
    Array.isArray(value.repositories) && value.repositories.length && value.repositories.every(repository)
    ? value.repositories : null;
}

// A development plan can be opened before its first branch. Schedule after settlement
// so a slow request cannot overlap its successor.
export function watchPublication(url: string, taskId: string, update: (_repos: Repository[] | null) => void, waitForBranch = false) {
  const controller = new AbortController();
  const { signal } = controller;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seen = waitForBranch;
  async function refresh() {
    let repos: Repository[] | null = null;
    try {
      const snapshot = await readBounded(url, previewMaxBytes(), signal);
      repos = publication(JSON.parse(await snapshot.text()), taskId);
    } catch {
      // Missing or unreadable data restores the existing feed.
    }
    if (signal.aborted) return;
    update(repos);
    if (repos) seen = true;
    if (seen) timer = setTimeout(refresh, 30_000);
  }
  void refresh();
  return () => {
    controller.abort();
    clearTimeout(timer);
  };
}
