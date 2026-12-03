import { $t } from '@/lib/i18n';
export interface RuntimeMetrics {
  state: string;
  startedAt: string | null;
  restartCount: number;
  oomKilled: boolean;
  exitCode: number;
  cpuPercent: number | null;
  memoryUsageBytes: number | null;
  memoryLimitBytes: number | null;
  sampledAt: string | null;
  usageError?: string;
}

export interface RuntimeTarget {
  kind: 'worker' | 'manager' | 'component';
  name: string;
  runtime?: string;
  model?: string;
  phase?: string;
  agentStatus?: string;
  lastActiveAt?: string;
  runningTaskCount?: number;
  availability: 'available' | 'unsupported' | 'missing' | 'error';
  reason?: string;
  metrics: RuntimeMetrics | null;
}

export interface RuntimeSnapshot {
  mode: string;
  sampledAt: string;
  items: RuntimeTarget[];
  total: number;
  page: number;
  totalPages: number;
  limit: number;
}

export interface RuntimeLogs {
  text: string;
  truncated: boolean;
  sampledAt: string;
  tail: number;
}

export function formatMemory(bytes: number | null | undefined): string {
  if (bytes == null) return '—';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
}

export function runtimeSourceMessage(target: RuntimeTarget): string | null {
  if (target.availability === 'unsupported') return $t('lib.runtime-monitoring.runtimeSourceMessage.1');
  if (target.availability === 'missing') return $t('lib.runtime-monitoring.runtimeSourceMessage.2');
  if (target.availability === 'error') return $t('lib.runtime-monitoring.runtimeSourceMessage.3');
  if (target.metrics?.usageError) return $t('lib.runtime-monitoring.runtimeSourceMessage.4');
  return null;
}
