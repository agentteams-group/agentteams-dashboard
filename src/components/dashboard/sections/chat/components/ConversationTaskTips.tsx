'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale } from '@/lib/dashboard-locale';
import { useEffect, useId, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ListTodo, Loader2, Hand, CircleX, CirclePause, CircleDashed, CircleAlert, ChevronDown, ChevronRight, Clock3, ClipboardCheck, CircleHelp, CircleMinus, Undo2, CircleCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useAssistantTaskFeed, type AssistantTaskFeed } from '@/hooks/use-assistant-task-feed';
import { useTaskIndex } from '@/hooks/use-projects';
import { useArchivedRooms } from '@/hooks/use-room-archive';
import { useChatRoomAccess } from '@/hooks/use-chat-room-access';
import { ApiError } from '@/lib/api-error';
import { conversationTaskNotes, taskDuration, TASK_NOTE_GROUPS } from '@/lib/assistant-task-notes';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { openChatRoom } from '@/lib/open-chat-room';
import { cn } from '@/lib/utils';
import type { RoomInfo } from '../room-info';

const createdTime = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

const statusIcons = {
  confirmation: Hand,
  review: ClipboardCheck,
  failed: CircleX,
  blocked: CirclePause,
  revision: Undo2,
  pending: CircleDashed,
  completed: CircleCheck,
  cancelled: CircleMinus,
  unknown: CircleHelp,
};

export function ConversationTaskTips({ room, taskFeed }: {
  room: RoomInfo;
  taskFeed?: AssistantTaskFeed;
}) {
  const { t: translate } = useDashboardLocale();
  const [expanded, setExpanded] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const reduceMotion = useReducedMotion();
  const listId = useId();
  const confirmations = useHitlInboxStore(state => state.confirmations);
  const localFeed = useAssistantTaskFeed(room, !taskFeed);
  const { workflows, loading, degraded, partialError } = taskFeed ?? localFeed;
  const taskIndex = useTaskIndex();
  const archivedRooms = useArchivedRooms();
  const roomAccess = useChatRoomAccess();
  const archivedIds = new Set(archivedRooms.data?.rooms.map(room => room.room_id));
  const taskIndexError = taskIndex.isError && !(taskIndex.error instanceof ApiError && taskIndex.error.status === 404);
  const items = conversationTaskNotes(room, workflows, taskIndex.data?.tasks).filter(item =>
    item.group !== 'completed' && (!item.roomId || !archivedIds.has(item.roomId)),
  ).map(item => {
    const pending = Object.values(confirmations).filter(confirmation =>
      item.group !== 'cancelled' && confirmation.roomId === item.roomId && confirmation.sender === item.assignee,
    );
    const waitingFor = pending.some(confirmation => !confirmation.question) ? 'approval' : pending.length ? 'confirmation' : null;
    return { ...item, waitingFor };
  });

  // The backend status polls every five seconds. Only the displayed clock ticks locally.
  const ticking = expanded && items.some(item => item.group === 'running' && (item.startedAt || item.createdAt));
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [ticking]);

  const attention = items.filter(item => item.waitingFor || TASK_NOTE_GROUPS.some(group => group.id === item.group && group.attention)).length;
  const joinedIds = new Set(roomAccess.state === 'joined' ? roomAccess.joinedRooms : []);

  if (items.length === 0) return null;
  return <Popover open={expanded} onOpenChange={setExpanded}>
    <PopoverTrigger asChild>
      <Button variant="outline" size="sm" aria-label={translate('当前对话的任务，共 {1} 项', { 1: String(items.length) })}
        className="gap-1.5 border-emerald-600/25 bg-emerald-600/5 text-emerald-800 hover:bg-emerald-600/10 hover:text-emerald-900 data-[state=open]:bg-emerald-600/10 max-sm:px-2 dark:text-emerald-300 dark:hover:text-emerald-200">
        <ListTodo className="size-4" aria-hidden="true" />
        <span className="max-sm:sr-only">{translate('任务')}</span>
        <span className="rounded-full bg-emerald-600/10 px-1.5 font-mono text-xs">{items.length}</span>
        {attention > 0 && <span aria-label={attention + tr(' 项需要关注')} className="flex items-center text-amber-700 dark:text-amber-400"><CircleAlert className="size-3" aria-hidden="true" /></span>}
        <ChevronDown className={cn('size-3 transition-transform motion-reduce:transition-none max-sm:hidden', expanded && 'rotate-180')} aria-hidden="true" />
      </Button>
    </PopoverTrigger>
    <PopoverContent aria-label={translate('当前对话的任务')} align="end" sideOffset={10} collisionPadding={12}
      className="flex max-h-[var(--radix-popover-content-available-height)] w-80 max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-xl border-emerald-600/25 p-0 shadow-lg shadow-emerald-950/10 motion-reduce:animate-none">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-emerald-600/15 bg-emerald-600/5 px-3 py-2.5">
        <span className="flex items-center gap-1.5 text-sm font-semibold text-emerald-800 dark:text-emerald-300"><ListTodo className="size-4" aria-hidden="true" />{translate('当前对话的任务')}</span>
        {attention > 0 && <span className="text-xs text-amber-700 dark:text-amber-400">{attention} {translate('项需要关注')}</span>}
      </div>
      <div className="relative min-h-0 max-h-72 overflow-y-auto custom-scrollbar">
      <AnimatePresence initial={false} mode="popLayout">
      {items.map(item => {
        const state = item.waitingFor ? 'confirmation' : item.group;
        const group = TASK_NOTE_GROUPS.find(group => group.id === state)!;
        const assigned = ['assigned', 'delegated'].includes(item.status ?? '');
        const running = state === 'running' && !assigned;
        const label = item.waitingFor === 'approval' ? tr('待审批') : item.waitingFor === 'confirmation' ? tr('待确认') : state === 'running' ? assigned ? tr('已分配') : tr('执行中') : group.label;
        const Icon = state === 'running' ? assigned ? Clock3 : Loader2 : item.waitingFor === 'confirmation' ? CircleHelp : statusIcons[state];
        const color = state === 'failed' ? 'text-red-600 dark:text-red-400' : group.attention ? 'text-amber-700 dark:text-amber-400' : running ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground';
        const target = item.roomId && joinedIds.has(item.roomId) ? item.roomId : undefined;
        const duration = taskDuration(item, now);
        const created = item.createdAt ? Date.parse(item.createdAt) : NaN;
        const detailsId = `${listId}-${encodeURIComponent(item.id)}`;
        const iconLabel = item.waitingFor === 'approval' ? tr('任务需要审批') : tr('任务{1}', { 1: String(label) });
        return <motion.button key={`${item.id}:${item.status}:${label}`} type="button"
          layout={reduceMotion ? false : 'position'}
          initial={{ opacity: 0, y: reduceMotion ? 0 : 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: reduceMotion ? 0 : -4 }}
          transition={{ duration: reduceMotion ? 0 : 0.16 }}
          onClick={() => { if (target) { setExpanded(false); openChatRoom(target, item.mainTaskId); } }} aria-disabled={!target} aria-describedby={detailsId} aria-label={item.title + '，' + label + '，' + (target ? tr('进入协作空间') : tr('协作空间暂不可用'))} className="flex w-full items-start gap-2 border-b border-border/40 px-3 py-2.5 text-left transition-colors last:border-0 hover:bg-emerald-600/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-600 aria-disabled:cursor-default">
          <Icon aria-label={iconLabel} className={cn('mt-0.5 size-3.5 shrink-0', color, running && 'animate-spin motion-reduce:animate-none')} />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-xs leading-5 text-foreground">{item.title}</span>
            <span id={detailsId} className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs leading-4">
              <span className={color}>{label}</span>
              <span className="tabular-nums text-muted-foreground">{duration === '未开始' || duration === '耗时待同步' ? duration : tr('耗时 ') + duration}</span>
              <span className="basis-full tabular-nums text-muted-foreground">{Number.isFinite(created)
                ? <>{translate('创建于')} <time dateTime={item.createdAt}>{createdTime.format(created)}</time></>
                : translate('创建时间未知')}</span>
            </span>
          </span>
          {target && <ChevronRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
        </motion.button>;
      })}
      </AnimatePresence>
      {(loading || degraded || partialError || taskIndex.isLoading || taskIndexError) && <p role="status" className="border-t border-border/40 px-3 py-2 text-xs text-muted-foreground">{degraded || partialError || taskIndexError ? translate('状态待更新') : translate('同步中…')}</p>}
      </div>
    </PopoverContent>
  </Popover>;
}
