import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  cancelMainTask, listTaskRows,
} from '@/lib/agentteams-projects-api';
import type { BoardTask, TaskStatus } from '@/hooks/use-task-board';
export type TaskCancellationTarget =
  | { taskId: string; teamId?: string }

export function useCancelTask(target: TaskCancellationTarget) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (reason: string) => {
      return cancelMainTask(target.taskId, reason, target.teamId);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['agentteams-task-index'] });
      void queryClient.invalidateQueries({ queryKey: ['team-tasks'] });
      for (const taskId of [target.taskId]) {
        void queryClient.invalidateQueries({ queryKey: ['task-detail', taskId] });
      }
    },
  });
}

function workflowStatusToTaskStatus(status?: string): TaskStatus {
  switch (status) {
    case 'pending':
    case 'planned':
    case '':
      return 'pending';
    case 'delegated':
    case 'assigned':
      return 'assigned';
    case 'in-progress':
    case 'in_progress':
      return 'in_progress';
    case 'submitted':
      return 'submitted';
    case 'revision':
      return 'revision';
    case 'completed':
      return 'completed';
    case 'failed':
    case 'error':
      return 'failed';
    case 'cancelled':
    case 'canceled':
      return 'cancelled';
    case 'blocked':
      return 'blocked';
    case 'paused':
      return 'paused';
    default:
      return 'unknown';
  }
}
export interface IndexedTask {
  task_kind?: string;
  legacy_status?: string;
  execution_issue?: BoardTask['executionIssue'];
  persist?: { state?: string };
  task_id: string;
  main_task_id?: string;
  parent_task_id?: string;
  project_id?: string;
  team_id?: string;
  title: string;
  assigned_to?: string;
  status: string;
  depends_on?: string[];
  room_id?: string;
  source_room_id?: string;
  created_at?: string;
}

/** Main Task records override their legacy Project aggregation, with no fake Project. */
export function mergeMainTaskIndex(tasks: BoardTask[], index: IndexedTask[]): BoardTask[] {
  const merged = new Map(tasks.map(task => [`${task.teamId ?? ''}/${task.runId}`, task]));
  for (const task of index) {
    if (!task.main_task_id) continue;
    merged.set(`${task.team_id ?? ''}/${task.task_id}`, {
      runId: task.task_id,
      executionIssue: task.execution_issue,
      kind: task.task_kind === 'history' ? 'history' : task.main_task_id === task.task_id ? 'main' : undefined,
      legacyStatus: task.legacy_status,
      parentTaskId: task.parent_task_id || (task.main_task_id !== task.task_id ? task.main_task_id : undefined),
      teamId: task.team_id,
      title: task.title || task.task_id,
      assignedTo: task.assigned_to ?? '',
      status: workflowStatusToTaskStatus(task.status),
      pauseReason: task.status === 'paused' ? task.persist?.state : undefined,
      dependsOn: task.depends_on ?? [],
      roomId: (task.source_room_id ?? '').replace(/^room:/, ''),
      executionRoomId: task.room_id?.replace(/^room:/, ''),
      createdAt: Date.parse(task.created_at ?? '') || 0,
      outcome: null,
      source: 'api',
    });
  }
  return [...merged.values()];
}

export function useTaskIndex({ enabled = true, refetchInterval = 5000 }: { enabled?: boolean; refetchInterval?: number | false } = {}) {
  return useQuery({
    queryKey: ['agentteams-task-index'],
    queryFn: listTaskRows,
    enabled,
    refetchInterval,
    retry: 1,
    throwOnError: false,
  });
}


export function useApiTaskBoard() {
  const { data, isError, isLoading, isRefetching, refetch } = useTaskIndex();
  return useMemo(() => ({
    tasks: mergeMainTaskIndex([], data?.tasks ?? []),
    projects: [],
    degraded: isError,
    isLoading, isRefetching, refetch,
  }), [data, isError, isLoading, isRefetching, refetch]);
}
