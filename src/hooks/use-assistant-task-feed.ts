import { useMemo } from 'react';
import { useTaskIndex } from './use-projects';
import { groupTasks, taskGraph } from '@/lib/agentteams-projects-api';
import type { RoomInfo } from '@/components/dashboard/sections/chat/room-info';

export function useAssistantTaskFeed(room?: RoomInfo, enabled = true) {
  const index = useTaskIndex({ enabled });
  const workflows = useMemo(() => groupTasks(index.data?.tasks ?? [])
    .filter(({root}) => !room || room.agentRole === 'operations' || !root.team_id ||
      [room.parentTeam, room.team?.name, room.team?.teamName].includes(root.team_id))
    .map(({ root, rows }) => taskGraph(root, rows)), [index.data, room]);
  return { workflows, loading: index.isLoading, degraded: index.isError, partialError: false, refresh: () => { void index.refetch(); } };
}

export type AssistantTaskFeed = ReturnType<typeof useAssistantTaskFeed>;
