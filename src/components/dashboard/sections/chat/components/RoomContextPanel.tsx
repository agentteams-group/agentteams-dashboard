'use client';

import { useDashboardLocale } from '@/lib/dashboard-locale';
import type { ReactNode } from 'react';
import { MessagesSquare, PanelRightClose } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { DisplayMessage, RoomMember } from '@/hooks/use-matrix';
import type { CollaborationFileScope } from '@/lib/collaboration-files';
import type { WorkerSessionState } from '@/lib/worker-session-state';
import { ThreadPanel } from '../structures/ThreadPanel';
import { FilesBrowserPanel } from '../views/worker-files-panel';
import { MembersPanel } from './MembersSidebar';
import { RoomTasksPanel, type RoomTaskData } from './RoomTasksPanel';
import { RoomContextTabs, roomContextLabels } from './RoomContextTabs';

export type RoomContextTab = 'tasks' | 'members' | 'files' | 'thread';

interface RoomContextPanelProps {
  docked?: boolean;
  taskSidebar?: boolean;
  showCloseButton?: boolean;
  canSend?: boolean;
  showMembers?: boolean;
  showTasks?: boolean;
  roomId: string;
  roomTaskData?: RoomTaskData;
  fileScope?: CollaborationFileScope;
  roomAttachments: ReactNode;
  activeTab: RoomContextTab;
  onTabChange: (_tab: RoomContextTab) => void;
  onClose: () => void;
  roomMembers: RoomMember[];
  senderStatusMap: Record<string, WorkerSessionState>;
  activeThread: DisplayMessage | null;
  threadMention?: DisplayMessage | null;
  threadRoots: DisplayMessage[];
  quotedReplies?: DisplayMessage[];
  onBackToThreads: () => void;
  onOpenThread: (_message: DisplayMessage) => void;
  memberMap?: Record<string, string>;
  workerMatrixUserIds?: string[];
}

/**
 * 房间右侧悬浮的上下文面板（320px）：任务/成员/文件/话题共用一条
 * tab 头与关闭按钮，数据全部来自 AgentTeams 底座（Matrix + Controller），
 * <lg 统一收成右侧抽屉 —— 不再出现宽度 208/320/256~600 三套侧栏。
 */
export function RoomContextPanel({
  docked = false,
  taskSidebar = false,
  canSend = true,
  roomId,
  roomTaskData,
  fileScope,
  roomAttachments,
  activeTab,
  onTabChange,
  onClose,
  roomMembers,
  senderStatusMap,
  activeThread,
  threadMention,
  threadRoots,
  quotedReplies,
  onBackToThreads,
  onOpenThread,
  memberMap,
  workerMatrixUserIds,
  showMembers = true,
  showTasks = true,
  showCloseButton = true,
}: RoomContextPanelProps) {
  const { t: translate } = useDashboardLocale();
  const closeButton = <Button variant="ghost" size="sm" className="ml-auto h-6 w-6 shrink-0 p-0" onClick={onClose} title={translate('关闭面板')} aria-label={translate('关闭上下文面板')}>
    <PanelRightClose className="h-3.5 w-3.5" />
  </Button>;
  return (
    <aside aria-label={translate('会话上下文面板')} className={`pointer-events-auto z-40 flex shrink-0 flex-col overflow-hidden border-l border-border bg-card ${taskSidebar
      ? 'w-[clamp(14rem,24vw,18rem)]'
      : docked
      ? 'w-72 max-lg:fixed max-lg:inset-y-0 max-lg:right-11 max-lg:max-w-[calc(100vw-3rem)] max-lg:shadow-xl'
      : 'absolute inset-y-0 right-0 w-80 max-w-[85%] shadow-xl max-lg:fixed max-lg:max-w-[85vw]'}`}>
      {(docked || taskSidebar) ? <div className="flex min-h-14 shrink-0 items-center gap-2 border-b border-border px-4">
        {taskSidebar && <span className="h-4 w-0.5 rounded-full bg-status-done" aria-hidden="true" />}
        <h3 className="text-sm font-semibold">{roomContextLabels[activeTab]}</h3>{closeButton}
      </div> : <RoomContextTabs activeTab={activeTab} showMembers={showMembers} showTasks={showTasks} onTabChange={tab => { if (tab) onTabChange(tab); }} memberCount={roomMembers.length} threadCount={threadRoots.length}>
        {showCloseButton ? closeButton : <span className="ml-auto w-6 shrink-0" />}
      </RoomContextTabs>}

      <div className="min-h-0 flex-1 overflow-hidden">
        {activeTab === 'tasks' && <RoomTasksPanel roomId={roomId} data={roomTaskData} />}

        {activeTab === 'members' && (
          <MembersPanel roomMembers={roomMembers} senderStatusMap={senderStatusMap} />
        )}

        {activeTab === 'files' && (
          fileScope ? <FilesBrowserPanel key={'team' in fileScope ? fileScope.team : fileScope.room} scope={fileScope} compact={docked} />
            : roomAttachments
        )}

        {activeTab === 'thread' && (
          activeThread ? (
            <ThreadPanel
              key={activeThread.id}
              canSend={canSend}
              roomId={roomId}
              rootMessage={activeThread}
              focusedMessage={threadMention}
              quotedReplies={quotedReplies}
              onBack={onBackToThreads}
              memberMap={memberMap}
              workerMatrixUserIds={workerMatrixUserIds}
            />
          ) : (
            <ThreadList roots={threadRoots} memberMap={memberMap} onOpen={onOpenThread} />
          )
        )}


      </div>
    </aside>
  );
}

function ThreadList({
  roots,
  memberMap,
  onOpen,
}: {
  roots: DisplayMessage[];
  memberMap?: Record<string, string>;
  onOpen: (_message: DisplayMessage) => void;
}) {
  const { t: translate } = useDashboardLocale();
  if (roots.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <MessagesSquare className="h-8 w-8 text-muted-foreground/50" aria-hidden="true" />
        <p className="text-xs font-medium">{translate('本空间暂无回复话题')}</p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {translate('在任意消息上使用「回复」开启话题，集中讨论同一项工作。')}
        </p>
      </div>
    );
  }

  return (
    <div className="h-full space-y-1.5 overflow-y-auto custom-scrollbar p-2">
      {roots.map((root) => (
        <button
          key={root.id}
          type="button"
          onClick={() => onOpen(root)}
          className="w-full rounded-lg border border-border/60 px-2.5 py-2 text-left transition-colors hover:bg-accent/50"
        >
          <span className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-medium">
              {memberMap?.[root.sender] ?? root.senderShort}
            </span>
            <span className="shrink-0 font-mono text-xs text-muted-foreground">
              {root.replyCount} {translate('条回复')}
            </span>
          </span>
          <span className="mt-0.5 block truncate text-xs text-muted-foreground">
            {root.content.slice(0, 80)}
          </span>
        </button>
      ))}
    </div>
  );
}
