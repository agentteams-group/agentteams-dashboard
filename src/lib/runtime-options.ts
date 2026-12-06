import type { WorkerRuntime } from '@/lib/agentteams-api';
import { $t } from '@/lib/i18n';

/** Worker runtimes that can be selected when creating a new instance. */
export const CREATABLE_WORKER_RUNTIMES: { value: WorkerRuntime; label: string }[] = [
  { value: 'codex', label: 'Codex' },
  { value: 'qwenpaw', label: 'QwenPaw' },
  { value: 'claudecode', label: 'Claude Code' },
  { value: 'hermes', label: 'Hermes' },
  { value: 'deepseek-harness', label: 'DeepSeek Harness' },
  { value: 'openhuman', label: 'OpenHuman' },
  { value: 'openclaw', get label() { return $t('lib.runtime-options.CREATABLE_WORKER_RUNTIMES.1'); } },
];

/** Manager runtimes accepted by the current Controller. */
export const CREATABLE_MANAGER_RUNTIMES: { value: string; label: string }[] = [
  { value: 'qwenpaw', label: 'QwenPaw' },
  { value: 'deepseek-harness', label: 'DeepSeek' },
  { value: 'codex', label: 'Codex' },
  { value: 'hermes', label: 'Hermes' },
  { value: 'claudecode', label: 'Claude Code' },
];

export const COPAW_MIGRATION_HINT =
  $t('lib.runtime-options.COPAW_MIGRATION_HINT.1');

export function isLegacyCopaw(runtime: string | null | undefined): boolean {
  return (runtime || '').toLowerCase() === 'copaw';
}

/** Runtimes that remain visible for existing instances but cannot be created. */
export function isLegacyRuntime(runtime: string | null | undefined): boolean {
  const value = (runtime || '').toLowerCase();
  return value === 'copaw';
}

export function creatableWorkerRuntimeValues(): WorkerRuntime[] {
  return CREATABLE_WORKER_RUNTIMES.map((item) => item.value);
}

export function rejectCopawCreate(runtime: string | null | undefined): string | null {
  if (isLegacyCopaw(runtime)) return COPAW_MIGRATION_HINT;
  return null;
}
