'use client';

import type { ReactNode } from 'react';
import { useReducedMotion } from 'framer-motion';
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
import { AgentPresenceCard } from '../agent-presence-card';

interface ChatRoomHeaderProps {
  compact?: boolean;
  assistantOnline?: boolean;
  headerActions?: ReactNode;
  avatarActions?: ReactNode;
  taskAction?: ReactNode;
  headerLeading?: ReactNode;
  headerTitle?: ReactNode;
  titleAccessory?: ReactNode;
  agentRole?: RoomInfo['agentRole'];
  roomName: string;
  workerName?: string;
  directAssistantId?: string;
  onOpenAgentInfo?: (_name: string, _sender: string) => void;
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
      title={`${active ? '隐藏' : '显示'}${label}`}
      aria-label={`${active ? '隐藏' : '显示'}${label}`}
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
  assistantOnline,
  headerActions,
  avatarActions,
  taskAction,
  headerLeading,
  headerTitle,
  titleAccessory,
  agentRole,
  roomName,
  workerName,
  directAssistantId,
  onOpenAgentInfo,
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
  const compactHeader = compact && !!headerTitle && (!!team || !!agentRole);
  const reduceMotion = useReducedMotion();
  const centered = compactHeader && !!agentRole && !!directAssistantId;
  const shortcuts = !!agentRole && !!avatarActions;
  const canMove = centered && assistantOnline === true && !reduceMotion && sessionDot.state !== 'waiting_user';
  const activity = !canMove ? undefined : sessionDot.state === 'running' ? 'working' : 'idle';
  const offline = centered && assistantOnline === false;
  const showSessionDot = !!workerMatrixUserIds?.length
    && (!sessionDot.runningOnly || sessionDot.state === 'running')
    && (!centered || (assistantOnline && sessionDot.state !== 'idle'));
  return (
    <div data-chat-room-header data-assistant-header={centered || undefined} className={`flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 sm:flex-nowrap sm:px-6 ${compactHeader ? 'min-h-14 py-2' : 'min-h-18 py-3'}`}>
      {headerLeading}
      <div className={centered ? 'assistant-identity' : 'contents'}>
      <div className={centered || shortcuts ? 'assistant-avatar-anchor' : 'contents'}>
      <div className="relative shrink-0" data-assistant-avatar={centered || undefined}
        tabIndex={shortcuts && !(workerName && directAssistantId && onOpenAgentInfo) ? 0 : undefined}
        onClickCapture={shortcuts ? event => {
          if (!window.matchMedia?.('(hover: none), (pointer: coarse)').matches) return;
          if (event.currentTarget.hasAttribute('data-touch-open')) return;
          event.stopPropagation();
          event.currentTarget.setAttribute('data-touch-open', '');
          const trigger = event.currentTarget.querySelector('button') ?? event.currentTarget;
          trigger.focus({ preventScroll: true });
        } : undefined}
        onBlur={shortcuts ? event => event.currentTarget.removeAttribute('data-touch-open') : undefined}
        data-avatar-motion={canMove || undefined}
        data-assistant-activity={activity}
        aria-description={offline ? '助手当前不在线' : undefined}
        onPointerMove={activity === 'working' ? event => {
          if (event.pointerType !== 'mouse') return;
          const rect = event.currentTarget.getBoundingClientRect();
          const x = (event.clientX - rect.left) / rect.width - 0.5;
          const y = (event.clientY - rect.top) / rect.height - 0.5;
          event.currentTarget.style.setProperty('--avatar-tilt', `perspective(140px) rotateY(${x * 38}deg) rotateX(${-y * 28}deg) scale(1.08)`);
        } : undefined}
        onPointerLeave={centered ? event => { event.currentTarget.style.removeProperty('--avatar-tilt'); } : undefined}
        onPointerDown={activity === 'working' ? event => {
          event.currentTarget.animate?.({ transform: ['none','perspective(120px) rotateX(-20deg) scale(.95)','perspective(120px) rotateX(9deg) scale(1.05)','none'] }, { duration: 580, easing: 'ease-in-out' });
        } : undefined}>
      {workerName && directAssistantId && onOpenAgentInfo ? (
        <AgentPresenceCard sender={directAssistantId} workerName={workerName} senderLabel={roomName} senderStatus={sessionDot.state}>
          <button type="button" className="block rounded-lg" aria-label={`查看 ${roomName} 的基本信息`}
            onClick={() => onOpenAgentInfo(workerName, directAssistantId)}>
            <AccountAvatar kind="agent" name={workerName} label={roomName} className="size-8 rounded-lg" activity={activity} />
          </button>
        </AgentPresenceCard>
      ) : workerName ? (
        <AccountAvatar kind="agent" name={workerName} label={roomName} className="size-8 rounded-lg" activity={activity} />
      ) : avatar ? (
        <Avatar className="w-8 h-8 shrink-0 rounded-lg">
          <img src={avatar} alt={roomName} />
        </Avatar>
      ) : (
        <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
          <span className="text-xs font-semibold text-primary">{agentRole ? 'AT' : roomName.charAt(0).toUpperCase()}</span>
        </div>
      )}
      {showSessionDot && (
        <WorkerSessionCornerDot state={sessionDot.state} />
      )}
      </div>
      {offline && <span role="tooltip" className="assistant-offline-tip">助手当前不在线</span>}
      {(centered || shortcuts) && avatarActions}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          <div className="min-w-0">{headerTitle ?? <h3 className="font-semibold text-base leading-tight truncate" title={team?.description || roomName}>{roomName}</h3>}</div>
          {titleAccessory}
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
          <p className="mt-1 truncate text-sm text-muted-foreground">{agentRole === 'operations' ? '你的平台管理助手 · 资源、部署与日常运维' : '你的团队助手 · 目标拆解、任务协调与交付'}</p>
        ) : compactTeam ? null : team ? (
          <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
            {teamName && teamName !== roomName && (
              <span className="inline-flex min-w-0 shrink items-center gap-1" title={teamName}>
                <Users className="w-3 h-3 shrink-0" />
                <span className="truncate">{teamName}</span>
              </span>
            )}
            <span className="inline-flex shrink-0 items-center gap-1" title="就绪 Worker / 总 Worker">
              <UserCheck className="w-3 h-3 text-emerald-500" />
              {team.readyWorkers}/{team.totalWorkers} Worker
            </span>
            {team.leaderName && (
              <>
                <span aria-hidden="true" className="shrink-0 text-muted-foreground/60">·</span>
                <span className="shrink-0 truncate text-muted-foreground">Leader {team.leaderName}</span>
              </>
            )}
          </div>
        ) : (
          topic && (
            <p className="text-xs text-muted-foreground truncate" title={topic}>{topic}</p>
          )
        )}
      </div>
      </div>
      <div className={`flex ${compact ? 'w-auto' : 'w-full sm:w-auto'} shrink-0 flex-wrap items-center justify-end gap-1 max-sm:gap-0.5 sm:flex-nowrap`}>
        {taskAction ?? (!compact && <ContextChip
          active={activePanel === 'tasks'}
          icon={ListTodo}
          label="任务"
          onClick={() => onTogglePanel('tasks')}
        />)}
        {!compact && <>
        {!agentRole && <ContextChip
          active={activePanel === 'members'}
          icon={Users}
          label="成员"
          count={memberCount}
          onClick={() => onTogglePanel('members')}
        />}
        <ContextChip
          active={activePanel === 'files'}
          icon={FolderTree}
          label="文件"
          onClick={() => onTogglePanel('files')}
        />
        <ContextChip
          active={activePanel === 'thread'}
          icon={MessagesSquare}
          label="话题"
          count={threadCount}
          onClick={() => onTogglePanel('thread')}
        />
        </>}
        {!centered && !shortcuts && avatarActions}
        {headerActions}
      </div>
    </div>
  );
}
