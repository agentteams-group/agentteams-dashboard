'use client';

import type { ReactNode } from 'react';
import { Avatar } from '@/components/ui/avatar';
import { AccountAvatar } from '@/components/dashboard/account-avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  FolderTree,
  ListTodo,
  MessagesSquare,
  UserCheck,
  Users,
} from 'lucide-react';
import { WorkerSessionCornerDot } from '@/components/worker-session-dot';
import type { TeamResponse } from '@/lib/agentteams-api';
import { RUNTIME_LABELS, TEAM_PHASE_LABELS } from '@/lib/phase-colors';
import type { WorkerSessionState } from '@/lib/worker-session-state';
import type { RoomContextTab } from './RoomContextPanel';
import type { RoomInfo } from '../room-info';
import { $t } from '@/lib/i18n';

interface ChatRoomHeaderProps {
  compact?: boolean;
  headerActions?: ReactNode;
  taskAction?: ReactNode;
  headerLeading?: ReactNode;
  headerTitle?: ReactNode;
  agentRole?: RoomInfo['agentRole'];
  roomName: string;
  workerName?: string;
  /** Full AgentTeams team resource for team rooms (drives the header detail). */
  team?: TeamResponse;
  /** Worker phase shown in the conversation header. */
  roomPhase?: string;
  /** Worker runtime shown in the conversation header. */
  roomRuntime?: string;
  /** Worker MXIDs of this room — drives the session dot (A17):
   *  one MXID = 1:1 room (three states), several = team room (running
   *  only). Omitted for manager/human rooms (no dot). */
  workerMatrixUserIds?: string[];
  topic?: string;
  avatar?: string;
  sessionDot: { state: WorkerSessionState; runningOnly: boolean };
  memberCount: number;
  threadCount: number;
  activePanel: RoomContextTab | null;
  onTogglePanel: (_panel: RoomContextTab) => void;
}

function ContextChip({
  active,
  icon: Icon,
  label,
  count,
  onClick,
}: {
  active: boolean;
  icon: typeof Users;
  label: string;
  count?: number;
  onClick: () => void;
}) {
  return (
    <Button
      variant={active ? 'secondary' : 'ghost'}
      size="sm"
      className="h-8 gap-1.5 px-2 text-sm max-sm:gap-1 max-sm:px-1.5"
      onClick={onClick}
      title={`${active ? $t('components.dashboard.sections.chat.components.ChatRoomHeader.ContextChip.1') : $t('components.dashboard.sections.chat.components.ChatRoomHeader.ContextChip.2')}${label}`}
      aria-label={`${active ? $t('components.dashboard.sections.chat.components.ChatRoomHeader.ContextChip.3') : $t('components.dashboard.sections.chat.components.ChatRoomHeader.ContextChip.4')}${label}`}
      aria-pressed={active}
    >
      <Icon className="h-4 w-4" />
      <span className="hidden max-sm:inline lg:inline">{label}</span>
      {typeof count === 'number' && count > 0 && <span className="hidden font-mono sm:inline">{count}</span>}
    </Button>
  );
}

export function ChatRoomHeader({
  compact = false,
  headerActions,
  taskAction,
  headerLeading,
  headerTitle,
  agentRole,
  roomName,
  workerName,
  team,
  topic,
  avatar,
  roomPhase,
  roomRuntime,
  workerMatrixUserIds,
  sessionDot,
  memberCount,
  threadCount,
  activePanel,
  onTogglePanel,
}: ChatRoomHeaderProps) {
  const teamName = team ? team.teamName || team.name : '';
  const compactTeam = compact && !!team && !!headerTitle && !agentRole;
  return (
    <div data-chat-room-header className={`flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 sm:flex-nowrap sm:px-6 ${compactTeam ? 'min-h-14 py-2' : 'min-h-18 py-3'}`}>
      {headerLeading}
      <div className="relative shrink-0">
      {workerName ? (
        <AccountAvatar kind="agent" name={workerName} label={roomName} className="size-8 rounded-lg" />
      ) : avatar ? (
        <Avatar className="w-8 h-8 shrink-0 rounded-lg">
          <img src={avatar} alt={roomName} />
        </Avatar>
      ) : (
        <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
          <span className="text-xs font-semibold text-primary">{agentRole ? 'AT' : roomName.charAt(0).toUpperCase()}</span>
        </div>
      )}
      {workerMatrixUserIds && workerMatrixUserIds.length > 0 && (!sessionDot.runningOnly || sessionDot.state === 'running') && (
        <WorkerSessionCornerDot state={sessionDot.state} />
      )}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          <div className="min-w-0">{headerTitle ?? <h3 className="font-semibold text-base leading-tight truncate" title={team?.description || roomName}>{roomName}</h3>}</div>
          {!agentRole && roomPhase && (!compactTeam || roomPhase !== 'Active') && (
            <Badge variant="outline" className="text-xs px-1 py-0 h-4 shrink-0">
              {compactTeam ? TEAM_PHASE_LABELS[roomPhase] ?? roomPhase : roomPhase}
            </Badge>
          )}
          {!agentRole && roomRuntime && (
            <Badge variant="secondary" className="text-xs px-1 py-0 h-4 shrink-0">
              {RUNTIME_LABELS[roomRuntime] || roomRuntime}
            </Badge>
          )}
        </div>
        {agentRole ? !headerTitle && (
          <p className="mt-1 truncate text-sm text-muted-foreground">{agentRole === 'operations' ? $t('components.dashboard.sections.chat.components.ChatRoomHeader.ChatRoomHeader.1') : $t('components.dashboard.sections.chat.components.ChatRoomHeader.ChatRoomHeader.2')}</p>
        ) : compactTeam ? null : team ? (
          <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
            {teamName && teamName !== roomName && (
              <span className="inline-flex min-w-0 shrink items-center gap-1" title={teamName}>
                <Users className="w-3 h-3 shrink-0" />
                <span className="truncate">{teamName}</span>
              </span>
            )}
            <span className="inline-flex shrink-0 items-center gap-1" title={$t('components.dashboard.sections.chat.components.ChatRoomHeader.ChatRoomHeader.3')}>
              <UserCheck className="w-3 h-3 text-emerald-500" />
              {team.readyWorkers}/{team.totalWorkers} {$t('components.dashboard.sections.chat.components.ChatRoomHeader.ChatRoomHeader.8')}
            </span>
            {team.leaderName && (
              <>
                <span aria-hidden="true" className="shrink-0 text-muted-foreground/60">·</span>
                <span className="shrink-0 truncate text-muted-foreground">{$t('components.dashboard.sections.chat.components.ChatRoomHeader.ChatRoomHeader.9')} {team.leaderName}</span>
              </>
            )}
          </div>
        ) : (
          topic && (
            <p className="text-xs text-muted-foreground truncate" title={topic}>{topic}</p>
          )
        )}
      </div>
      <div className={`flex ${compact ? 'w-auto' : 'w-full sm:w-auto'} shrink-0 flex-wrap items-center justify-end gap-1 max-sm:gap-0.5 sm:flex-nowrap`}>
        {!compact && <>
        {taskAction ?? <ContextChip
          active={activePanel === 'tasks'}
          icon={ListTodo}
          label={$t('components.dashboard.sections.chat.components.ChatRoomHeader.ChatRoomHeader.4')}
          onClick={() => onTogglePanel('tasks')}
        />}
        {!agentRole && <ContextChip
          active={activePanel === 'members'}
          icon={Users}
          label={$t('components.dashboard.sections.chat.components.ChatRoomHeader.ChatRoomHeader.5')}
          count={memberCount}
          onClick={() => onTogglePanel('members')}
        />}
        <ContextChip
          active={activePanel === 'files'}
          icon={FolderTree}
          label={$t('components.dashboard.sections.chat.components.ChatRoomHeader.ChatRoomHeader.6')}
          onClick={() => onTogglePanel('files')}
        />
        <ContextChip
          active={activePanel === 'thread'}
          icon={MessagesSquare}
          label={$t('components.dashboard.sections.chat.components.ChatRoomHeader.ChatRoomHeader.7')}
          count={threadCount}
          onClick={() => onTogglePanel('thread')}
        />
        </>}
        {headerActions}
      </div>
    </div>
  );
}
