import type { TaskStatus } from '@/hooks/use-task-board';
import { $t } from '@/lib/i18n';

export const TASK_STATUS: Record<TaskStatus, { label: string; color: string }> = {
  pending: { get label() { return $t('lib.task-status.TASK_STATUS.1'); }, color: '#767D84' },
  assigned: { get label() { return $t('lib.task-status.TASK_STATUS.2'); }, color: '#527DA5' },
  in_progress: { get label() { return $t('lib.task-status.TASK_STATUS.3'); }, color: '#CB9300' },
  submitted: { get label() { return $t('lib.task-status.TASK_STATUS.4'); }, color: '#527DA5' },
  revision: { get label() { return $t('lib.task-status.TASK_STATUS.5'); }, color: '#94689B' },
  completed: { get label() { return $t('lib.task-status.TASK_STATUS.6'); }, color: '#00966A' },
  failed: { get label() { return $t('lib.task-status.TASK_STATUS.7'); }, color: '#CA3D48' },
  cancelled: { get label() { return $t('lib.task-status.TASK_STATUS.8'); }, color: '#767D84' },
  blocked: { get label() { return $t('lib.task-status.TASK_STATUS.9'); }, color: '#8B5535' },
  unknown: { get label() { return $t('lib.task-status.TASK_STATUS.10'); }, color: '#9B9E9B' },
};

export function awaitsLeaderReview(status?: string, progress?: { total: number; completed: number }) {
  return (status === 'in_progress' || status === 'submitted') && !!progress && progress.total > 0 && progress.completed === progress.total;
}

export function taskStatus(status?: string, progress?: { total: number; completed: number }) {
  const aliases: Record<string, TaskStatus> = { running: 'in_progress', active: 'in_progress', success: 'completed', done: 'completed', error: 'failed', canceled: 'cancelled', waiting: 'pending' };
  const key = status && (aliases[status] ?? status);
  if (awaitsLeaderReview(key || undefined, progress)) {
    return { label: $t('lib.task-status.taskStatus.1'), color: '#527DA5' };
  }
  return key && Object.hasOwn(TASK_STATUS, key) ? TASK_STATUS[key as TaskStatus] : TASK_STATUS.unknown;
}
