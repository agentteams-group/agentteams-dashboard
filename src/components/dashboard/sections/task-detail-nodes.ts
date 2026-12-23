import type { BoardTask } from '@/hooks/use-task-board';
import { subtasksOf } from '@/lib/task-hierarchy';
import { TASK_STATUS_COLUMNS, type TaskMetaDetail } from './task-detail-sheet';

const taskStates = new Map<string, BoardTask['status']>(TASK_STATUS_COLUMNS.map(column => [column.key, column.key]));

export function hasTaskMeta(task: BoardTask) {
  return task.kind !== 'project-summary' && (task.kind === 'main' || task.status !== 'pending' || !!task.executionRoomId || task.createdAt > 0 && !!task.parentTaskId);
}

export function detailNodes(task: BoardTask, tasks: BoardTask[], meta?: TaskMetaDetail) {
  const descendants = subtasksOf(task, tasks);
  if (task.kind !== 'main' || !Array.isArray(meta?.tasks) || !meta.tasks.length) return descendants.length ? descendants : [task];
  const byId = new Map(descendants.map(node => [node.runId, node]));
  return meta.tasks.filter(node => node.task_id && node.task_id !== task.runId).map(node => ({
    ...byId.get(node.task_id),
    runId: node.task_id,
    parentTaskId: task.runId,
    title: node.title || node.task_id,
    status: node.status === 'planned' ? 'pending' as const : taskStates.get(node.status) ?? 'unknown' as const,
    assignedTo: node.assigned_to || byId.get(node.task_id)?.assignedTo || '',
    projectId: task.projectId,
    teamId: task.teamId,
    roomId: task.roomId,
    dependsOn: node.depends_on ?? [],
    spec: node.spec ?? byId.get(node.task_id)?.spec,
    createdAt: byId.get(node.task_id)?.createdAt ?? 0,
    outcome: byId.get(node.task_id)?.outcome ?? null,
    source: task.source,
  }));
}

export function taskFileNodes(task: BoardTask, graphNodes: BoardTask[], teamId?: string) {
  return (graphNodes.some(node => node.runId === task.runId) || task.kind === 'project-summary' ? graphNodes : [task, ...graphNodes])
    .map(node => node.teamId || !teamId ? node : { ...node, teamId });
}
