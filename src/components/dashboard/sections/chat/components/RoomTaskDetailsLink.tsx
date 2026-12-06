import { Layers } from 'lucide-react';
import type { BoardTask } from '@/hooks/use-task-board';
import { Button } from '@/components/ui/button';
import { taskDetailHash } from '@/lib/nav-hash';
import { subtasksOf } from '@/lib/task-hierarchy';
import type { RoomTaskData } from './RoomTasksPanel';

export function RoomTaskDetailsLink({ roomId, taskId, roomTaskData }: {
  roomId: string;
  taskId?: string;
  roomTaskData?: RoomTaskData;
}) {
  const tasks = roomTaskData?.board.tasks ?? [];
  const roots = roomTaskData?.roots ?? [];
  const matchesRoom = (task: BoardTask) => task.executionRoomId?.replace(/^room:/, '') === roomId;
  const byId = tasks.filter(task => task.runId === taskId);
  const current = byId.find(matchesRoom) ?? tasks.find(matchesRoom) ?? (byId.length === 1 ? byId[0] : undefined);
  const root = current ? roots.find(task => task === current || subtasksOf(task, tasks).includes(current)) ?? current : roots[0];
  const detailId = root?.runId ?? taskId;
  if (!detailId) return null;

  const params = new URLSearchParams({ fromRoom: roomId, fromTask: taskId ?? detailId });
  return <Button asChild variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-sm">
    <a href={taskDetailHash(detailId, root?.teamId, params)}><Layers className="size-4" />任务详情</a>
  </Button>;
}
