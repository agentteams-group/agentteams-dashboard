// Phase Change Detection Hook
// Watches React Query cache for worker/team/manager phase transitions
// and fires notifications when phases change

import { useEffect, useRef } from 'react';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { useTeams } from '@/hooks/use-agentteams-teams';
import { useManagers } from '@/hooks/use-agentteams-managers';
import { useNotificationStore } from '@/lib/notification-store';
import { platformAssistantSettingsHash, resourceHash } from '@/lib/nav-hash';
import type { WorkerResponse, TeamResponse, ManagerResponse } from '@/lib/agentteams-api';

type WorkerPhaseSnapshot = Pick<WorkerResponse, 'name' | 'phase'>;

export function detectWorkerChanges(prev: WorkerPhaseSnapshot[], curr: WorkerPhaseSnapshot[]) {
  const prevMap = new Map(prev.map((w) => [w.name, w]));
  const notifications: Array<{ title: string; message: string; severity: 'warning' | 'error' | 'info' }> = [];

  for (const w of curr) {
    const p = prevMap.get(w.name);
    if (!p) {
      // New worker
      continue;
    }
    if (p.phase !== w.phase) {
      const normal = w.phase === 'Running' || w.phase === 'Ready' || w.phase === 'Sleeping';
      const severity = w.phase === 'Failed' ? 'error' : normal ? 'info' : 'warning';
      notifications.push({
        title: `Worker "${w.name}" 状态变更`,
        message: `${p.phase} → ${w.phase}`,
        severity,
      });
    }
  }

  // Detect deleted workers
  const currMap = new Map(curr.map((w) => [w.name, w]));
  for (const p of prev) {
    if (!currMap.has(p.name)) {
      notifications.push({
        title: `Worker "${p.name}" 已移除`,
        message: '该 Worker 已从集群中删除',
        severity: 'warning',
      });
    }
  }

  return notifications;
}

function detectTeamChanges(prev: TeamResponse[], curr: TeamResponse[]) {
  const prevMap = new Map(prev.map((t) => [t.name, t]));
  const notifications: Array<{ title: string; message: string; severity: 'warning' | 'error' | 'info' }> = [];

  for (const t of curr) {
    const p = prevMap.get(t.name);
    if (!p) continue;
    if (p.phase !== t.phase) {
      const severity = t.phase === 'Failed' ? 'error' : t.phase === 'Active' ? 'info' : 'warning';
      notifications.push({
        title: `团队 "${t.teamName || t.name}" 状态变更`,
        message: `${p.phase} → ${t.phase}`,
        severity,
      });
    }
  }

  return notifications;
}

const healthReasons: Record<string, string> = {
  network: '网络连接失败，请检查网关连接。',
  timeout: '请求超时，请检查模型服务和网关连接。',
  authentication: '身份验证失败，请检查模型凭据。',
  billing_or_quota: '请检查模型服务余额和配额。',
  rate_limit_or_quota: '请检查模型服务限流和配额。',
  model_or_endpoint: '请检查模型名称和服务地址。',
  upstream_unavailable: '模型服务暂时不可用。',
};

export function usePhaseWatcher(userId: string) {
  const { data: workers } = useWorkers();
  const { data: teams } = useTeams();
  const { data: managers } = useManagers();
  const addNotification = useNotificationStore((s) => s.addNotification);

  useEffect(() => {
    if (!userId) return;
    for (const manager of managers ?? []) {
      for (const item of manager.modelHealthReminders ?? []) {
        const at = Date.parse(item.at);
        if (item.recipient !== userId || !item.id || !Number.isFinite(at)) continue;
        addNotification({
          kind: 'model-health', type: 'warning', origin: 'system',
          title: manager.name + ' · 模型健康检查失败',
          message: healthReasons[item.reason] ?? '请检查模型配置和网关连接。',
          sourceEventId: item.id, sourceTimestamp: at, recipientId: userId,
          actionUrl: platformAssistantSettingsHash(manager.name),
        });
      }
    }
  }, [managers, userId, addNotification]);

  const prevWorkersRef = useRef<WorkerResponse[] | undefined>(undefined);
  const prevTeamsRef = useRef<TeamResponse[] | undefined>(undefined);
  const prevManagersRef = useRef<ManagerResponse[] | undefined>(undefined);
  const initializedRef = useRef(false);

  useEffect(() => {
    // Skip the first render to avoid false positives on page load
    if (!initializedRef.current) {
      prevWorkersRef.current = workers;
      prevTeamsRef.current = teams;
      prevManagersRef.current = managers;
      initializedRef.current = true;
      return;
    }

    // Detect worker changes
    if (workers && prevWorkersRef.current) {
      const changes = detectWorkerChanges(prevWorkersRef.current, workers);
      for (const c of changes) {
        addNotification({
          type: c.severity === 'error' ? 'error' : c.severity === 'warning' ? 'warning' : 'info',
          title: c.title,
          message: c.message,
          origin: 'system',
          actionUrl: resourceHash('workers'),
        });
      }
    }

    // Detect team changes
    if (teams && prevTeamsRef.current) {
      const changes = detectTeamChanges(prevTeamsRef.current, teams);
      for (const c of changes) {
        addNotification({
          type: c.severity === 'error' ? 'error' : c.severity === 'warning' ? 'warning' : 'info',
          title: c.title,
          message: c.message,
          origin: 'system',
          actionUrl: resourceHash('teams'),
        });
      }
    }

    // Update refs
    prevWorkersRef.current = workers ?? undefined;
    prevTeamsRef.current = teams ?? undefined;
    prevManagersRef.current = managers ?? undefined;
  }, [workers, teams, managers, addNotification]);
}
