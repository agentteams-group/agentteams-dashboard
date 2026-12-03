// Worker "vitals strip" helpers: human-readable durations, status narratives
// and the three-tier health wording used by WorkerCard v2.
//
// Copy rules (task brief §6.1.3): no AI-tone phrasing, plain ops language.

import type { WorkerResponse } from '@/lib/agentteams-api';
import { $t } from '@/lib/i18n';

/** Fallback text when a vitals-strip field has no data (AC-W3). */
export const NO_DATA = $t('lib.worker-activity.NO_DATA.1');

/** "12 分钟" / "3 小时" / "2 天" — duration from `fromIso` until `now`. */
export function formatDurationZh(fromIso: string, now: number): string | null {
  const from = Date.parse(fromIso);
  if (Number.isNaN(from)) return null;
  const ms = Math.max(0, now - from);
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return $t('lib.worker-activity.formatDurationZh.1');
  if (minutes < 60) return $t('lib.worker-activity.formatDurationZh.2', minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return $t('lib.worker-activity.formatDurationZh.3', hours);
  const days = Math.floor(hours / 24);
  return $t('lib.worker-activity.formatDurationZh.4', days);
}

/** "刚刚" / "5 分钟前" / "3 小时前" / "2 天前" — relative past tense. */
export function formatAgoZh(fromIso: string, now: number): string | null {
  const from = Date.parse(fromIso);
  if (Number.isNaN(from)) return null;
  const ms = Math.max(0, now - from);
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return $t('lib.worker-activity.formatAgoZh.1');
  if (minutes < 60) return $t('lib.worker-activity.formatAgoZh.2', minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return $t('lib.worker-activity.formatAgoZh.3', hours);
  const days = Math.floor(hours / 24);
  return $t('lib.worker-activity.formatAgoZh.4', days);
}

/** Truncate to `max` chars with an ellipsis (vitals strip cells are ≤ 12 chars). */
export function truncateCell(text: string, max = 12): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1)}…`;
}

/**
 * Three-tier health wording (replaces the bare "78/100" score in card copy):
 * 稳定运行 / 偶有异常 / 频繁出错. Inactive phases get a neutral phase word
 * instead of an alarmist tier — a sleeping worker is not "出错".
 */
export function healthTierLabel(score: number, phase: WorkerResponse['phase']): string {
  if (phase === 'Failed') return $t('lib.worker-activity.healthTierLabel.1');
  if (phase === 'Sleeping') return $t('lib.worker-activity.healthTierLabel.2');
  if (phase === 'Stopped') return $t('lib.worker-activity.healthTierLabel.3');
  if (phase === 'Pending' || phase === 'Updating') return $t('lib.worker-activity.healthTierLabel.4');
  if (score >= 80) return $t('lib.worker-activity.healthTierLabel.5');
  if (score >= 40) return $t('lib.worker-activity.healthTierLabel.6');
  return $t('lib.worker-activity.healthTierLabel.7');
}

/** First line of a failure message, stack traces stripped, hard-capped. */
export function failureSummary(message: string | undefined): string | null {
  if (!message) return null;
  const firstLine = message.split('\n').map((l) => l.trim()).find(Boolean);
  if (!firstLine) return null;
  return firstLine.length > 40 ? `${firstLine.slice(0, 39)}…` : firstLine;
}

/**
 * One-sentence "what is it doing right now" line for the card (task brief §6.1.1-3,
 * AC-W4). `stateStartedAt` is the time the worker entered its current phase,
 * so the same field backs both "运行了 X" and "空闲 X" readings.
 */
export function buildStatusNarrative(worker: WorkerResponse, now: number): string {
  switch (worker.phase) {
    case 'Running': {
      const task = worker.lastTaskSummary || worker.message || '';
      if (task) {
        return worker.team ? $t('lib.worker-activity.buildStatusNarrative.1', worker.team, task) : $t('lib.worker-activity.buildStatusNarrative.2', task);
      }
      return $t('lib.worker-activity.buildStatusNarrative.3');
    }
    case 'Ready':
      return $t('lib.worker-activity.buildStatusNarrative.4');
    case 'Sleeping': {
      const duration = worker.stateStartedAt ? formatDurationZh(worker.stateStartedAt, now) : null;
      return duration ? $t('lib.worker-activity.buildStatusNarrative.5', duration) : $t('lib.worker-activity.buildStatusNarrative.6');
    }
    case 'Pending':
      return $t('lib.worker-activity.buildStatusNarrative.7');
    case 'Stopped':
      return $t('lib.worker-activity.buildStatusNarrative.8');
    case 'Failed': {
      const summary = failureSummary(worker.message);
      return summary ? $t('lib.worker-activity.buildStatusNarrative.9', summary) : $t('lib.worker-activity.buildStatusNarrative.10');
    }
    case 'Updating':
      return $t('lib.worker-activity.buildStatusNarrative.11');
    default:
      return worker.phase;
  }
}
