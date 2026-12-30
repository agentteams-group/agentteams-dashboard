import { apiUrl, requestJson } from '@/lib/api-base';
import type { TaskMetaDetail } from './task-detail-sheet';

export function taskMetaQuery(taskId: string, teamId?: string) {
  const query = teamId ? `?team=${encodeURIComponent(teamId)}` : '';
  return {
    queryKey: ['task-detail', taskId, teamId],
    queryFn: ({ signal }: { signal: AbortSignal }) => requestJson<TaskMetaDetail>(apiUrl(`/api/agentteams/tasks/${encodeURIComponent(taskId)}/meta${query}`), signal),
    staleTime: 15000,
    retry: false,
  };
}
