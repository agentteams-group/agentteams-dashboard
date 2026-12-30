import { useQuery } from '@tanstack/react-query';
import { awaitingDelivery, discoverWorkbenches, workbenchRules } from '../../workbench/discovery';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { pauseReason } from '../../task-persist';
import { taskMetaQuery } from '../../task-detail-sheet';
import { ChevronRight, Code2, Film, Layers, Music, PanelsTopLeft, Presentation, RefreshCw } from 'lucide-react';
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
  const status = data?.status ?? root.status;
  const paused = status === 'blocked' || status === 'paused' || !!pauseReason(watch);
  const label = paused ? '已暂停' : watch.state === 'usage_unavailable' ? '等待用量上报' : watch.state === 'unavailable' ? '暂时不可用'
    : watch.state === 'pending' ? '等待巡检' : watch.state === 'checking' ? '核对目标'
    : total && done !== undefined ? `步骤 ${done}/${total}` : '跟进中';
  const inactive = paused || watch.state === 'unavailable' || watch.state === 'usage_unavailable';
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

const icons = { slides: Presentation, review: Film, music: Music, development: Code2 };

function RoomWorkbenchLinks({ root, href }: { root: BoardTask; href: string }) {
  const { data } = useQuery(taskMetaQuery(root.runId, root.teamId));
  if (!data) return null;
  const selected = discoverWorkbenches(data, [root.title], [], awaitingDelivery(data.status ?? root.status), root.spec);
  const links = Object.entries(workbenchRules).filter(([, rule]) => selected.has(rule.view)).map(([id, rule]) => {
    const Icon = icons[rule.view];
    return <a key={id} href={href + '&workbench=' + id} aria-label={rule.label}>
      <Icon className="size-4" /><span className={selected.size === 1 ? 'hidden md:inline' : undefined}>{rule.label}</span>
    </a>;
  });
  if (!links.length) return null;
  if (links.length === 1) return <Button asChild variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-sm">{links[0]}</Button>;
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-sm" aria-label="工作台">
        <PanelsTopLeft className="size-4" /><span className="hidden md:inline">工作台</span>
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      {links.map(link => <DropdownMenuItem key={link.key} asChild>{link}</DropdownMenuItem>)}
    </DropdownMenuContent>
  </DropdownMenu>;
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
  {root?.kind === 'main' && <RoomWorkbenchLinks root={root} href={href} />}
  <Button asChild variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-sm">
    <a href={href}><Layers className="size-4" />任务详情</a>
  </Button></>;
}
