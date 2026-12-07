import type { DashboardTranslator } from '@/lib/dashboard-locale';
import type { TeamResponse } from '@/lib/agentteams-api';

export interface RoomInfo {
  id: string;
  archived?: boolean;
  name: string;
  type: 'worker' | 'team' | 'project' | 'manager' | 'human' | 'unknown';
  /** Product role of a direct assistant conversation. */
  agentRole?: 'operations' | 'leader';
  /** Room membership verified with the current user's own Matrix session. */
  access?: 'joined' | 'checking' | 'not-joined' | 'error' | 'disconnected';
  members: string[];
  parentTeam?: string;
  /** Controller project behind a project room (project rooms only). */
  projectId?: string;
  /** AgentTeams team owning a project room (project rooms only). */
  teamId?: string;
  teamRole?: 'admin' | 'member';
  matrixUserId?: string;
  /** Worker MXIDs of this room (worker rooms: [the worker]; team rooms:
   *  the team's workers). Drives the session running dot (A17). */
  workerMatrixUserIds?: string[];
  phase?: string;
  /** Worker runtime (worker rooms only). */
  runtime?: string;
  /** AgentTeams worker resource name owning this room (worker rooms). */
  workerName?: string;
  /** Full AgentTeams team resource behind a team room (drives the header detail). */
  team?: TeamResponse;
  /** Latest message timestamp in this room (epoch ms). Drives sidebar sort. */
  lastMessageTs?: number;
  /** Latest message preview shown under the room name. */
  lastMessagePreview?: string;
  /** Unread message count (from /sync unread_notifications). */
  unreadCount?: number;
  /** Unread count of @mentions / highlighted messages. */
  unreadHighlightCount?: number;
  /** Joined member count (drives the 群组/私聊 kind filter; >2 = group). */
  memberCount?: number;
}

/** Translate the built-in assistant name at display time without changing Matrix room names. */
export function displayRoomName(room: RoomInfo, t: DashboardTranslator): string {
  if (room.agentRole !== 'operations') return room.name;
  if (room.name === 'AgentTeams助手') return t('AgentTeams助手');
  const prefix = 'AgentTeams助手 · ';
  return room.name.startsWith(prefix)
    ? t('AgentTeams助手 · {name}', { name: room.name.slice(prefix.length) })
    : room.name;
}
