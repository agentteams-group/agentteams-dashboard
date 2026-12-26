'use client';

import { useChatRoomAccess } from '@/hooks/use-chat-room-access';
import { useMemo } from 'react';
import { Film, Presentation } from 'lucide-react';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { useManagers } from '@/hooks/use-agentteams-managers';
import { RuntimeMapProvider } from '../../chat/runtime-map-context';
import { runtimeOwners } from '../../chat/runtime-owners';
import type { BoardTask } from '@/hooks/use-task-board';
import { ChatProvider } from '../../chat/ChatStore';
import { RoomActivityContext, type RoomActivity } from './room-activity-context';
import { ChatPanel } from '../../chat/ChatPanel';
import { WorkbenchReviewContext } from './review-context';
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

export function ReviewRoom({ task, roomId, review, activity }: {
  task: BoardTask;
  roomId?: string;
  activity?: RoomActivity;
  review: React.ContextType<typeof WorkbenchReviewContext>;
}) {
  const access = useChatRoomAccess();
  const room = roomId?.replace(/^room:/, '');
  return <aside className={styles.chat} data-review={review ? 'true' : undefined}>
    <div className={styles.row}><b>任务群聊</b><small>{TASK_STATUS_COLUMNS.find(column => column.key === task.status)?.label}</small></div>
    <div className="min-h-0 flex-1">
      {room && access.state === 'joined' && access.joinedRooms?.includes(room) ?
        <WorkbenchReviewContext.Provider value={review}>
          <RoomActivityContext.Provider value={activity ?? null}>
            <ReviewChat room={room} taskId={task.runId} />
          </RoomActivityContext.Provider>
        </WorkbenchReviewContext.Provider>
        : <p role="status" className="p-4 text-sm text-muted-foreground">{!room ? '协作房间尚未创建' :
          access.state === 'checking' ? '正在检查房间权限…' : '请先登录并加入任务协作房间。'}</p>}
    </div>
  </aside>;
}
