'use client';

import { motion } from 'framer-motion';
import { Bot, Crown, FolderKanban, MessageSquare, UserCheck, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { WorkerSessionDot, WorkerSessionRunningDot } from '@/components/worker-session-dot';
import {
  useRoomRunningState,
  useRoomSessionState,
} from '@/hooks/use-worker-session-state';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { RUNTIME_LABELS } from '@/lib/phase-colors';
import { PHASE_STATUS_TOKEN, statusDotClass, statusTextClass } from '@/lib/status-tokens';
import { INTERACTIVE_STATES_CLASS } from '@/lib/interaction-states';
import { canOpenConversation, LEADER_ACCESS_LABELS } from './agent-conversations';
import { TaskAttention, type ConversationAttention } from './conversation-switcher';
import type { RoomInfo } from './room-info';
import { $t } from '@/lib/i18n';

function roomTypeIcon(type: RoomInfo['type']) {
  switch (type) {
    case 'team':
      return <Users className="w-4 h-4 text-muted-foreground" />;
    case 'project':
      return <FolderKanban className="w-4 h-4 text-sky-500" />;
    case 'worker':
      return <Bot className="w-4 h-4 text-muted-foreground" />;
    case 'manager':
      return <Crown className="w-4 h-4 text-violet-500" />;
    case 'human':
      return <UserCheck className="w-4 h-4 text-cyan-500" />;
    default:
      // 12.15: general rooms use a chat bubble (the former Hash '#' looked like a channel symbol: install-verification feedback).
      return <MessageSquare className="w-4 h-4 text-muted-foreground" />;
  }
}

export function RoomListItem({
  room,
  isSelected,
  onClick,
  attention,
  attentionPending,
  teamList = false,
}: {
  room: RoomInfo;
  isSelected: boolean;
  onClick: () => void;
  attention?: ConversationAttention;
  attentionPending?: string;
  teamList?: boolean;
}) {
  // Clear the unread red dot immediately on click. The actual m.fully_read
  // upload (and any subsequent server-confirmed reset) is handled by
  // ChatRoom's markAllRead — but doing this here too means the badge
  // disappears the moment the user selects the room, even before the
  // message query resolves.
  const handleClick = () => {
    if (room.unreadCount && room.unreadCount > 0) {
      useRoomMetaStore.getState().clearUnread(room.id);
    }
    onClick();
  };

  // Session dot (A17): 1:1 worker rooms show the full three states
  // (running/done/idle); team rooms only express running — a human
  // message in a team room must never flash green (v1.51 decision).
  // Manager/human rooms get no dot.
  const isWorkerRoom = room.type === 'worker';
  const isTeamRoom = room.type === 'team';
  const workerRoomState = useRoomSessionState(
    isWorkerRoom ? room.id : undefined,
    isWorkerRoom ? room.matrixUserId : undefined,
  );
  const teamRunning = useRoomRunningState(
    isTeamRoom ? room.id : undefined,
    isTeamRoom ? room.workerMatrixUserIds : undefined,
  );
  const pendingCount = useHitlInboxStore((state) =>
    Object.values(state.confirmations).filter((item) => item.roomId === room.id).length,
  );
  // Phase name → semantic color goes only through PHASE_STATUS_TOKEN (proposal v3 A-2); unrecognized phases
  // (old servers may return other words) get a neutral color rather than an invented run state.
  const phaseToken = room.phase ? PHASE_STATUS_TOKEN[room.phase] : undefined;
  const accessible = canOpenConversation(room);
  const accessLabel = room.access && room.access !== 'joined' ? LEADER_ACCESS_LABELS[room.access] : undefined;
  return (
    <motion.button
      onClick={handleClick}
      disabled={!accessible}
      aria-current={isSelected ? 'page' : undefined}
      title={accessLabel}
      className={`w-full border text-left p-3 rounded-lg ${INTERACTIVE_STATES_CLASS} ${
        isSelected ? 'bg-primary/5 border-primary/15' : 'border-transparent hover:bg-accent'
      }`}
      whileTap={{ scale: 0.99 }}
    >
      <div className="flex items-center gap-2.5">
        <div className="relative">
          {roomTypeIcon(room.type)}
          {phaseToken && (
            <div
              className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full ${statusDotClass(phaseToken)}`}
            />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="font-medium text-sm truncate">{teamList ? room.team?.teamName || room.team?.name || room.parentTeam || room.name : room.name}</p>
            {isWorkerRoom && room.matrixUserId ? (
              <WorkerSessionDot state={workerRoomState} />
            ) : null}
            {isTeamRoom ? (
              <WorkerSessionRunningDot running={teamRunning} />
            ) : null}
            {!teamList && !room.agentRole && room.phase ? (
              <Badge
                variant="outline"
                className={`text-xs px-1 py-0 shrink-0 ${phaseToken ? statusTextClass(phaseToken) : ''}`}
              >
                {room.phase}
              </Badge>
            ) : null}
          </div>
          {/* Runtime badge on its own row (below the name) so long room
              names are never pushed off-screen by a second badge. */}
          <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
            {!room.agentRole && room.runtime ? (
              <Badge
                variant="outline"
                className="text-xs px-1 py-0 shrink-0"
                title={room.runtime}
              >
                {RUNTIME_LABELS[room.runtime] || room.runtime}
              </Badge>
            ) : null}
            <p className="text-xs text-muted-foreground truncate min-w-0">
              {accessLabel || (teamList ? room.teamRole === 'admin' ? $t('components.dashboard.sections.chat.room-list-item.RoomListItem.1') : $t('components.dashboard.sections.chat.room-list-item.RoomListItem.2') : room.lastMessagePreview || (room.agentRole === 'operations' ? $t('components.dashboard.sections.chat.room-list-item.RoomListItem.3') : room.agentRole === 'leader' ? $t('components.dashboard.sections.chat.room-list-item.RoomListItem.4') : room.type === 'team' ? $t('components.dashboard.sections.chat.room-list-item.RoomListItem.5') : room.type === 'project' ? $t('components.dashboard.sections.chat.room-list-item.RoomListItem.6') : $t('components.dashboard.sections.chat.room-list-item.RoomListItem.7')))}
            </p>
          </div>
          {(room.agentRole || teamList) && <TaskAttention counts={attention} pending={attentionPending} />}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          {pendingCount > 0 && !attention && (
            <Badge
              variant="secondary"
              className="h-4 px-1.5 text-xs"
              aria-label={$t('components.dashboard.sections.chat.room-list-item.RoomListItem.8', pendingCount)}
              title={$t('components.dashboard.sections.chat.room-list-item.RoomListItem.9', pendingCount)}
            >
              {pendingCount}
            </Badge>
          )}
          {room.unreadCount !== undefined && room.unreadCount > 0 ? (
            <span
              className={`shrink-0 rounded-full ${
                room.unreadHighlightCount
                  ? 'h-2.5 w-2.5 bg-red-500 ring-2 ring-red-500/30'
                  : 'h-2 w-2 bg-red-500'
              }`}
              aria-label={
                room.unreadHighlightCount
                  ? $t('components.dashboard.sections.chat.room-list-item.RoomListItem.10', room.unreadHighlightCount, room.unreadCount)
                  : $t('components.dashboard.sections.chat.room-list-item.RoomListItem.11', room.unreadCount)
              }
              title={
                room.unreadHighlightCount
                  ? $t('components.dashboard.sections.chat.room-list-item.RoomListItem.12', room.unreadHighlightCount, room.unreadCount)
                  : $t('components.dashboard.sections.chat.room-list-item.RoomListItem.13', room.unreadCount)
              }
            />
          ) : null}
        </div>
      </div>
    </motion.button>
  );
}
