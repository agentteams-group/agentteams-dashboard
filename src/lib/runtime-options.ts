import type { WorkerRuntime } from '@/lib/agentteams-api';

/** Worker runtimes that can be selected when creating a new instance. */
export const CREATABLE_WORKER_RUNTIMES: { value: WorkerRuntime; label: string }[] = [
  { value: 'codex', label: 'Codex' },
  { value: 'qwenpaw', label: 'QwenPaw' },
  { value: 'claudecode', label: 'Claude Code' },
  { value: 'qwenpaw-chatgpt', label: 'QwenPaw（ChatGPT 订阅）' },
  { value: 'deepseek-harness-chatgpt', label: 'DeepSeek Harness（ChatGPT 订阅）' },
  { value: 'qoder-subscription', label: 'Qoder（账号 订阅）' },
  { value: 'codex-chatgpt', label: 'Codex（ChatGPT 订阅）' },
  { value: 'antigravity', label: 'Google Antigravity' },
  { value: 'hermes', label: 'Hermes' },
  { value: 'deepseek-harness', label: 'DeepSeek Harness' },
  { value: 'openhuman', label: 'OpenHuman' },
  { value: 'openclaw', label: 'OpenClaw（不推荐）' },
];

/** Manager runtimes accepted by the current Controller. */
export const CREATABLE_MANAGER_RUNTIMES: { value: string; label: string }[] = [
  { value: 'qwenpaw', label: 'QwenPaw' },
  { value: 'deepseek-harness', label: 'DeepSeek' },
  { value: 'codex', label: 'Codex' },
  { value: 'hermes', label: 'Hermes' },
  { value: 'claudecode', label: 'Claude Code' },
  { value: 'codex-chatgpt', label: 'Codex（ChatGPT 订阅）' },
  { value: 'antigravity', label: 'Google Antigravity' },
];

export const COPAW_MIGRATION_HINT =
  'CoPaw 已停止新建。请将运行时改为 QwenPaw；升级前请备份持久化数据，并避免在任务执行中切换。';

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
