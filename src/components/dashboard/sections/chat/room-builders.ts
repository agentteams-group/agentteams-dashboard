import type { HumanResponse, ManagerResponse, TeamResponse, WorkerResponse } from '@/lib/agentteams-api';
import type { WorkflowResponse } from '@/lib/agentteams-projects-api';
import { managerRoomIds } from '@/lib/task-actors';
import { workerIdentityName } from '@/lib/worker-display-name';
import type { RoomInfo } from './room-info';
import { $t } from '@/lib/i18n';

export interface RoomMetaInput {
  lastMessageTs?: number;
  lastMessagePreview?: string;
  unreadCount?: number;
  unreadHighlightCount?: number;
  /** Room name captured by the global sync (used for sync-only rooms). */
  roomName?: string;
  /** Joined member count captured by the global sync (kind filter). */
  memberCount?: number;
}

/** Lookup table for per-room meta. Keys are Matrix room ids. */
export type RoomMetaByRoomId = Record<string, RoomMetaInput>;

function managerDisplayName(
  manager: ManagerResponse,
  rid: string,
  lookup: RoomMetaByRoomId,
  multiple: boolean,
): string {
  if (rid === manager.roomID) return multiple ? $t('components.dashboard.sections.chat.room-builders.managerDisplayName.1', manager.name) : $t('components.dashboard.sections.chat.room-builders.managerDisplayName.2');
  const named = lookup[rid]?.roomName;
  if (named) return named === 'AT助手' || named === 'AT 助手' ? $t('components.dashboard.sections.chat.room-builders.managerDisplayName.3') : named;
  return $t('components.dashboard.sections.chat.room-builders.managerDisplayName.4', manager.name);
}

/**
 * Build the sidebar room list from agent/team/manager/human resources.
 *
 * Each room's lastMessageTs / unreadCount is filled in from the supplied
 * `metaByRoomId` (driven by /sync). Rooms with newer activity float to the
 * top of the sidebar naturally because ChatSection sorts after this returns.
 *
 * A Manager contributes every distinct room in `managerRoomIds` (own room
 * plus leader DM). Previously only one of the two was listed, so the
 * admin-manager DM vanished as soon as a leader DM existed.
 *
 * `workflows` (Controller project runs) is a second, Matrix-membership
 * independent source for project rooms: source and task execution rooms become a
 * "project" room when no team/worker/manager/human room already owns that id.
 */
export function buildRooms(
  workers: WorkerResponse[] | undefined,
  teams: TeamResponse[] | undefined,
  managers: ManagerResponse[] | undefined,
  metaByRoomId?: RoomMetaByRoomId,
  humans?: HumanResponse[],
  workflows?: WorkflowResponse[],
): RoomInfo[] {
  const lookup = metaByRoomId ?? {};
  const enrich = (
    rid: string,
  ): Pick<
    RoomInfo,
    'lastMessageTs' | 'lastMessagePreview' | 'unreadCount' | 'unreadHighlightCount' | 'memberCount'
  > => {
    const m = lookup[rid];
    if (!m) return {};
    return {
      lastMessageTs: m.lastMessageTs,
      lastMessagePreview: m.lastMessagePreview,
      unreadCount: m.unreadCount,
      unreadHighlightCount: m.unreadHighlightCount,
      memberCount: m.memberCount,
    };
  };

  const roomList: RoomInfo[] = [];
  const known = new Set<string>();
  const pushRoom = (room: RoomInfo) => {
    if (!room.id || known.has(room.id)) return;
    known.add(room.id);
    roomList.push(room);
  };

  // name → MXID for resolving a team's workers to Matrix ids (A17 dot)
  const workerMxidByTeam = new Map<string, Map<string, string>>();
  workers?.forEach((worker) => {
    if (!worker.team || !worker.matrixUserID) return;
    if (!workerMxidByTeam.has(worker.team)) workerMxidByTeam.set(worker.team, new Map());
    workerMxidByTeam.get(worker.team)!.set(worker.name, worker.matrixUserID);
  });
  teams?.forEach((team) => {
    if (team.leaderDMRoomID) {
      const leader = workers?.find((worker) => worker.name === team.leaderName)
        ?? managers?.find((manager) => manager.name === team.leaderName);
      pushRoom({
        id: team.leaderDMRoomID,
        name: $t('components.dashboard.sections.chat.room-builders.buildRooms.1', team.teamName || team.name),
        type: 'manager',
        agentRole: 'leader',
        members: leader?.matrixUserID ? [leader.matrixUserID] : [],
        matrixUserId: leader?.matrixUserID,
        workerMatrixUserIds: leader?.matrixUserID ? [leader.matrixUserID] : [],
        parentTeam: team.name,
        workerName: team.leaderName,
        runtime: leader?.runtime,
        phase: team.leaderReady ? 'Running' : team.phase,
        team,
        memberCount: 2,
        ...enrich(team.leaderDMRoomID),
      });
    }
    if (team.teamRoomID) {
      const teamWorkers = workerMxidByTeam.get(team.name);
      pushRoom({
        id: team.teamRoomID,
        name: lookup[team.teamRoomID]?.roomName || $t('components.dashboard.sections.chat.room-builders.buildRooms.2', team.name),
        type: 'team',
        members: team.workerNames || [],
        workerMatrixUserIds: (team.workerNames || [])
          .map((name) => teamWorkers?.get(name))
          .filter((id): id is string => Boolean(id)),
        parentTeam: team.name,
        phase: team.phase,
        team,
        memberCount: (team.workerNames?.length ?? 0) + 1,
        ...enrich(team.teamRoomID),
      });
    }
  });
  workers?.forEach((worker) => {
    if (worker.roomID) {
      pushRoom({
        id: worker.roomID,
        name: workerIdentityName(worker.identity) || lookup[worker.roomID]?.roomName || $t('components.dashboard.sections.chat.room-builders.buildRooms.3', worker.name),
        type: 'worker',
        members: [worker.matrixUserID].filter(Boolean),
        parentTeam: worker.team,
        matrixUserId: worker.matrixUserID,
        workerMatrixUserIds: [worker.matrixUserID].filter(Boolean),
        workerName: worker.name,
        phase: worker.phase,
        runtime: worker.runtime,
        memberCount: 2,
        ...enrich(worker.roomID),
      });
    }
  });
  managers?.forEach((manager) => {
    const leadingTeam = teams?.find((t) => t.leaderName === manager.name);
    for (const chatRoomId of managerRoomIds(manager)) {
      pushRoom({
        id: chatRoomId,
        name: managerDisplayName(manager, chatRoomId, lookup, (managers?.length ?? 0) > 1),
        type: 'manager',
        agentRole: leadingTeam ? undefined : 'operations',
        members: [manager.matrixUserID].filter(Boolean),
        matrixUserId: manager.matrixUserID,
        parentTeam: leadingTeam?.name,
        phase: manager.phase,
        workerName: manager.name,
        runtime: manager.runtime,
        memberCount: 2,
        ...enrich(chatRoomId),
      });
    }
  });
  humans?.forEach((human) => {
    for (const rid of human.rooms ?? []) {
      pushRoom({
        id: rid,
        name: lookup[rid]?.roomName || human.displayName || human.name,
        type: 'human',
        members: [human.matrixUserID].filter(Boolean),
        matrixUserId: human.matrixUserID,
        phase: human.phase,
        ...enrich(rid),
      });
    }
  });
  // TaskMeta.room_id is the execution room; source_room_id can be an assistant
  // DM or an external conversation. Keep existing resource rooms authoritative.
  workflows?.forEach((workflow) => {
    const roomIds = [workflow.source_room_id, ...(workflow.tasks_detail ?? []).map(task => task.room_id)];
    for (const rawId of roomIds) {
      const rid = rawId?.replace(/^room:/, '');
      if (!rid || !/^![^:]+:.+$/.test(rid)) continue;
      pushRoom({
        id: rid,
        name: lookup[rid]?.roomName || workflow.title || $t('components.dashboard.sections.chat.room-builders.buildRooms.4', workflow.project_id),
        type: 'project',
        members: [],
        parentTeam: workflow.team_id,
        projectId: workflow.project_id,
        teamId: workflow.team_id,
        ...enrich(rid),
      });
    }
  });
  // 12.13 (install verification feedback "project groups not visible"): backfill native /sync rooms — resource derivation only
  // covers team/worker/manager rooms; ordinary rooms like project groups were previously completely invisible (the plugin
  // sees them via full /sync, inconsistent behavior). Add an "other" group by meta.roomName.
  for (const [rid, meta] of Object.entries(lookup)) {
    if (known.has(rid) || !meta.roomName) continue;
    pushRoom({
      id: rid,
      name: meta.roomName,
      type: 'unknown',
      members: [],
      ...enrich(rid),
    });
  }
  return roomList;
}

export function filterRooms(rooms: RoomInfo[], filter: string): RoomInfo[] {
  if (!filter) return rooms;
  const q = filter.toLowerCase();
  return rooms.filter(
    (r) =>
      r.name.toLowerCase().includes(q) ||
      Boolean(r.team?.teamName?.toLowerCase().includes(q)) ||
      r.id.toLowerCase().includes(q) ||
      r.members.some((m) => m && m.toLowerCase().includes(q)) ||
      (r.parentTeam ? r.parentTeam.toLowerCase().includes(q) : false) ||
      (r.workerName ? r.workerName.toLowerCase().includes(q) : false),
  );
}

/**
 * Sort rooms by latest activity (newest message first), then alphabetically.
 * Rooms without a last-message timestamp fall to the tail. Unread state and
 * @mention highlights do NOT influence the order — they are rendered as badges
 * so clearing an unread room never makes it jump in the list.
 */
export function sortRoomsByRecency(rooms: RoomInfo[]): RoomInfo[] {
  return [...rooms].sort((a, b) => {
    const ta = a.lastMessageTs;
    const tb = b.lastMessageTs;
    if (ta !== undefined && tb !== undefined) {
      if (ta !== tb) return tb - ta;
    } else if (ta !== undefined) {
      return -1; // a has a timestamp, b doesn't → a first
    } else if (tb !== undefined) {
      return 1; // b has a timestamp, a doesn't → b first
    }
    return a.name.localeCompare(b.name);
  });
}

export const ROOM_TYPE_ORDER: RoomInfo['type'][] = ['team', 'project', 'worker', 'manager', 'human', 'unknown'];

export const ROOM_TYPE_LABELS: Record<RoomInfo['type'], string> = {
  get team() { return $t('components.dashboard.sections.chat.room-builders.ROOM_TYPE_LABELS.1'); },
  get project() { return $t('components.dashboard.sections.chat.room-builders.ROOM_TYPE_LABELS.2'); },
  worker: 'Agent',
  manager: 'Manager',
  human: 'Human',
  get unknown() { return $t('components.dashboard.sections.chat.room-builders.ROOM_TYPE_LABELS.3'); },
};

export interface RoomTypeGroup {
  type: RoomInfo['type'];
  label: string;
  rooms: RoomInfo[];
}

/** Group rooms by type while keeping recency order inside each group. */
export function groupRoomsByType(rooms: RoomInfo[]): RoomTypeGroup[] {
  const buckets = new Map<RoomInfo['type'], RoomInfo[]>();
  for (const room of rooms) {
    const list = buckets.get(room.type);
    if (list) list.push(room);
    else buckets.set(room.type, [room]);
  }
  return ROOM_TYPE_ORDER.filter((type) => (buckets.get(type)?.length ?? 0) > 0).map((type) => ({
    type,
    label: ROOM_TYPE_LABELS[type],
    rooms: buckets.get(type) ?? [],
  }));
}

const PREVIEW_MAX = 72;

/** Flatten a Matrix event body into a one-line sidebar preview. */
export function extractMessagePreview(event: {
  type?: string;
  content?: { body?: unknown; msgtype?: string };
}): string | undefined {
  if (event.type && event.type !== 'm.room.message') return undefined;
  const content = event.content;
  if (!content) return undefined;
  if (content.msgtype === 'm.image') return $t('components.dashboard.sections.chat.room-builders.extractMessagePreview.1');
  if (content.msgtype === 'm.file') return $t('components.dashboard.sections.chat.room-builders.extractMessagePreview.2');
  if (content.msgtype === 'm.audio') return $t('components.dashboard.sections.chat.room-builders.extractMessagePreview.3');
  if (content.msgtype === 'm.video') return $t('components.dashboard.sections.chat.room-builders.extractMessagePreview.4');
  const body = content.body;
  if (typeof body !== 'string') return undefined;
  const flat = body.replace(/\s+/g, ' ').trim();
  if (!flat) return undefined;
  return flat.length > PREVIEW_MAX ? `${flat.slice(0, PREVIEW_MAX)}…` : flat;
}
