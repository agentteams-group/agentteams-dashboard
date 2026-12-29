import { useQuery } from '@tanstack/react-query';
import { musicTitle } from '../../workbench/music/discovery';
import { Music } from 'lucide-react';
import { taskMetaQuery } from '../../task-detail-sheet';
import { ChevronRight, Layers, RefreshCw } from 'lucide-react';
import type { BoardTask } from '@/hooks/use-task-board';
import { Button } from '@/components/ui/button';
import { taskDetailHash } from '@/lib/nav-hash';
import { subtasksOf } from '@/lib/task-hierarchy';
import type { RoomTaskData } from './RoomTasksPanel';

function RoomPersist({ root, href }: { root: BoardTask; href: string }) {
  const { data } = useQuery({ ...taskMetaQuery(root.runId, root.teamId), refetchInterval: 15000 });
  const watch = data?.persist;
  if (watch?.mode !== 'follow_up' || ['completed', 'cancelled', 'revision'].includes(data?.status ?? root.status ?? '')) return null;
  const { done, total } = watch.details ?? {};
  const label = data?.status === 'blocked' ? '已暂停' : watch.state === 'unavailable' ? '暂时不可用'
    : watch.state === 'pending' ? '等待巡检' : watch.state === 'checking' ? '核对目标'
    : total && done !== undefined ? `步骤 ${done}/${total}` : '跟进中';
  const inactive = data?.status === 'blocked' || watch.state === 'unavailable';
  const tone = inactive
    ? 'bg-amber-50 text-amber-800 hover:bg-amber-100 dark:bg-amber-400/10 dark:text-amber-200'
    : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-400/10 dark:text-emerald-200';
  return <div className="mb-2 flex">
    <a href={href} title={watch.goal || label}
      className={'inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-sm font-medium tabular-nums transition-colors focus-visible:ring-2 focus-visible:ring-ring ' + tone}>
      <RefreshCw aria-hidden className="size-3.5" />持续模式 · {label}
      <ChevronRight aria-hidden className="size-3.5 opacity-70" />
    </a>
  </div>;
}

export function roomTaskRoot(roomId: string, taskId?: string, roomTaskData?: RoomTaskData) {
  const tasks = roomTaskData?.board.tasks ?? [];
  const roots = roomTaskData?.roots ?? [];
  const matchesRoom = (task: BoardTask) => task.executionRoomId?.replace(/^room:/, '') === roomId;
  const byId = tasks.filter(task => task.runId === taskId);
  const current = byId.find(matchesRoom) ?? tasks.find(matchesRoom) ?? (byId.length === 1 ? byId[0] : undefined);
  return current ? roots.find(task => task === current || subtasksOf(task, tasks).includes(current)) ?? current : roots[0];
}

function RoomMusicLink({ root, href }: { root: BoardTask; href: string }) {
  const { data } = useQuery(taskMetaQuery(root.runId, root.teamId));
  if (!data || !(data.workbenches?.includes('music') ?? musicTitle(root.title))) return null;
  return <Button asChild variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-sm">
    <a href={href + '&workbench=music'} aria-label="音乐制作"><Music className="size-4" /><span className="hidden md:inline">音乐制作</span></a>
  </Button>;
}

export function RoomTaskDetailsLink({ roomId, taskId, roomTaskData, persistOnly }: {
  persistOnly?: boolean;
  roomId: string;
  taskId?: string;
  roomTaskData?: RoomTaskData;
}) {
  const root = roomTaskRoot(roomId, taskId, roomTaskData);
  const detailId = root?.runId ?? taskId;
  if (!detailId) return null;

  const params = new URLSearchParams({ fromRoom: roomId, fromTask: taskId ?? detailId });
  const href = taskDetailHash(detailId, root?.teamId, params);
  if (persistOnly) return root?.kind === 'main' ? <RoomPersist root={root} href={href} /> : null;
  return <>
  {root?.kind === 'main' && <RoomMusicLink root={root} href={href} />}
  <Button asChild variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-sm">
    <a href={href}><Layers className="size-4" />任务详情</a>
  </Button></>;
}
