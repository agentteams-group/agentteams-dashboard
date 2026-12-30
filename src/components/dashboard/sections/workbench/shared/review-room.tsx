'use client';

import { useTaskReviews, reviewTitle } from '@/hooks/use-task-reviews';
import { useSectionStore } from '@/lib/section-store';
import { useChatRoomAccess } from '@/hooks/use-chat-room-access';
import { useMemo } from 'react';
import { ArrowUpRight, Film, Presentation } from 'lucide-react';
import { openChatRoom } from '@/lib/open-chat-room';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { useManagers } from '@/hooks/use-agentteams-managers';
import { RuntimeMapProvider } from '../../chat/runtime-map-context';
import { runtimeOwners } from '../../chat/runtime-owners';
import type { BoardTask } from '@/hooks/use-task-board';
import { ChatProvider } from '../../chat/ChatStore';
import { RoomActivityContext, type RoomActivity } from './room-activity-context';
import { ChatPanel } from '../../chat/ChatPanel';
import { WorkbenchReviewContext, WorkbenchTaskContext } from './review-context';
import { TASK_STATUS_COLUMNS } from '../../task-detail-sheet';
import styles from './studio.module.css';

export function WaitingPreview({ slides = false, host }: { slides?: boolean; host: (_node: HTMLDivElement | null) => void }) {
  const Icon = slides ? Presentation : Film;
  return <div className={styles.stage}>
    <div ref={host} className={styles.activityHost} />
    <div role="status" className={styles.waiting}>
      <Icon aria-hidden size={32} strokeWidth={1.25} />
      <b>{slides ? '等待首份演示稿' : '等待首段视频'}</b>
      <small>发布后会自动显示在这里</small>
    </div>
  </div>;
}

function ReviewChat({ room, taskId }: { room: string; taskId: string }) {
  const { data: workers } = useWorkers();
  const { data: managers } = useManagers();
  const map = useMemo(() => runtimeOwners(workers, managers), [workers, managers]);
  return <RuntimeMapProvider map={map}>
    <ChatProvider key={room}>
      <ChatPanel taskId={taskId} room={{ id: room, name: '任务协作', type: 'unknown', members: [], access: 'joined' }} />
    </ChatProvider>
  </RuntimeMapProvider>;
}

export function ReviewRoom({ task, roomId, review, activity, focus = '' }: {
  focus?: string;
  task: BoardTask;
  roomId?: string;
  activity?: RoomActivity;
  review: React.ContextType<typeof WorkbenchReviewContext>;
}) {
  const access = useChatRoomAccess();
  const room = roomId?.replace(/^room:/, '');
  const reviews = useTaskReviews(task, room);
  const joined = room && access.state === 'joined' && access.joinedRooms?.includes(room);
  const pending = joined && reviews.length > 0;
  return <aside className={styles.chat} data-review={review ? 'true' : undefined}>
    <div className={styles.row}>
      <b>任务群聊</b>
      {pending ? <span className="rounded-full bg-amber-500/10 px-2 py-1 text-xs font-medium text-amber-800 dark:text-amber-300">待你审核</span>
        : <small>{TASK_STATUS_COLUMNS.find(column => column.key === task.status)?.label}</small>}
      <button type="button" disabled={!joined} onClick={() => openChatRoom(room, task.runId)}
        className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50">
        原生任务协作<ArrowUpRight aria-hidden size={14} />
      </button>
    </div>
    {pending && <div aria-label="待审核的交付" className="mx-4 mb-2 max-h-28 shrink-0 overflow-y-auto rounded-lg border border-amber-500/25 bg-amber-500/10 text-amber-950 dark:text-amber-100">
      {reviews.map(item => <button type="button" key={item.eventId}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-amber-500/10 focus-visible:outline-offset-[-2px]"
        onClick={() => useSectionStore.setState({ reminderTarget: { roomId: item.roomId, eventId: item.eventId } })}>
        <span className="line-clamp-2 min-w-0 flex-1 [overflow-wrap:anywhere]">{reviewTitle(item)}</span>
        <span className="shrink-0 text-xs font-medium">查看审批 →</span>
      </button>)}
    </div>}
    <div className="min-h-0 flex-1">
      {joined ?
        <WorkbenchReviewContext.Provider value={review}>
          <RoomActivityContext.Provider value={activity ?? null}>
            <WorkbenchTaskContext.Provider value={{ id: task.runId, title: task.title, focus }}>
              <ReviewChat key={task.runId} room={room} taskId={task.runId} />
            </WorkbenchTaskContext.Provider>
          </RoomActivityContext.Provider>
        </WorkbenchReviewContext.Provider>
        : <p role="status" className="p-4 text-sm text-muted-foreground">{!room ? '协作房间尚未创建' :
          access.state === 'checking' ? '正在检查房间权限…' : '请先登录并加入任务协作房间。'}</p>}
    </div>
  </aside>;
}
