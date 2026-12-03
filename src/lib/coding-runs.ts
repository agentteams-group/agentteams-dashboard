// Coding run record helpers (#146 gap 2).

import type { CodingRunStatus } from '@/lib/agentteams-api';
import { $t } from '@/lib/i18n';

const RUN_FILE = /^run-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})\.log$/;

/**
 * Derive a readable time from the run-YYYYMMDD-HHMMSS.log filename (local form, not UTC).
 *
 * Used only as fallback display for old v1 runs: the final upstream contract does **not** derive started_at from filenames
 * (the filename is container-local time with unknown timezone), so whenever there is a `runs.jsonl` record, the
 * upstream `started_at` (UTC) is authoritative. Returns the input as is when unparseable.
 */
export function parseCodingRunTime(run: string): string {
  const match = RUN_FILE.exec(run);
  if (!match) return run;
  const [, year, month, day, hour, minute, second] = match;
  return `${year}-${month}-${day} ${hour}:${minute}:${second}`;
}

/** Convert the upstream UTC ISO time to a local readable string; invalid values returned as is. */
export function formatCodingRunInstant(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export const CODING_RUN_STATUS_META: Record<
  CodingRunStatus,
  { label: string; className: string }
> = {
  ok: { get label() { return $t('lib.coding-runs.CODING_RUN_STATUS_META.1'); }, className: 'border-emerald-500/30 text-emerald-600 dark:text-emerald-400' },
  failed: { get label() { return $t('lib.coding-runs.CODING_RUN_STATUS_META.2'); }, className: 'border-red-500/30 text-red-600 dark:text-red-400' },
  timeout: { get label() { return $t('lib.coding-runs.CODING_RUN_STATUS_META.3'); }, className: 'border-amber-500/30 text-amber-600 dark:text-amber-400' },
  blocked: { get label() { return $t('lib.coding-runs.CODING_RUN_STATUS_META.4'); }, className: 'border-slate-500/30 text-slate-600 dark:text-slate-400' },
};

/** Human-readable byte count. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
