import { requestPost } from '@/lib/agentteams-projects-api';
import { queryOptions, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { MatrixRequestError, matrixApi, type ArchivedRoomFilters } from '@/lib/matrix-api';
import { apiUrl, requestJson } from '@/lib/api-base';
import { historyKey, roomHistory } from '@/lib/matrix-history';
import { useMatrixStore } from '@/lib/matrix-store';

type RoomArchiveSession = Pick<ReturnType<typeof useMatrixStore.getState>, 'homeserver' | 'accessToken' | 'userId' | 'isLoggedIn' | 'syncGeneration'>;

function isDeletedRoom(error: unknown) {
  return error instanceof MatrixRequestError && error.status === 404 && error.errcode === 'M_NOT_FOUND';
}

function roomArchiveQuery({ homeserver, accessToken, userId, isLoggedIn, syncGeneration }: RoomArchiveSession, roomId: string) {
  return queryOptions({
    queryKey: ['task-room-archive', homeserver, userId, syncGeneration, roomId],
    queryFn: () => matrixApi.getRoomArchiveStatus(homeserver, accessToken, roomId),
    enabled: isLoggedIn && !!homeserver && !!accessToken && !!userId,
    staleTime: 15000,
    refetchInterval: query => isDeletedRoom(query.state.error) ? false : 30000,
    retry: false,
    throwOnError: false,
  });
}

export function useRoomArchiveStatus(roomId: string) {
  const session = useMatrixStore();
  return useQuery(roomArchiveQuery(session, roomId));
}

export function useHiddenTaskRoomIds(roomIds: string[]) {
  const session = useMatrixStore();
  const results = useQueries({ queries: roomIds.map(roomId => roomArchiveQuery(session, roomId)) });
  return new Set(roomIds.filter((_, index) => {
    const { data, error } = results[index];
    return isDeletedRoom(error) || (data?.is_task_room && data.archived);
  }));
}

export function useArchivedRooms(filters: ArchivedRoomFilters = {}, enabled = true) {
  const { homeserver, accessToken, userId, isLoggedIn, syncGeneration } = useMatrixStore();
  return useQuery({
    queryKey: ['archived-rooms', homeserver, userId, syncGeneration, filters],
    queryFn: () => matrixApi.getArchivedRooms(homeserver, accessToken, filters),
    enabled: enabled && isLoggedIn && !!homeserver && !!accessToken && !!userId,
    staleTime: 15000,
    refetchInterval: 30000,
    retry: false,
    throwOnError: false,
  });
}

export function useSetRoomArchived() {
  const { homeserver, accessToken } = useMatrixStore();
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ roomId, archived }: { roomId: string; archived: boolean }) => matrixApi.setRoomArchived(homeserver, accessToken, roomId, archived),
    onSuccess: async (_data, { roomId }) => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['archived-rooms'] }),
        client.invalidateQueries({ queryKey: ['task-room-archive'] }),
        client.invalidateQueries({ queryKey: ['matrix-state', roomId] }),
        client.invalidateQueries({ queryKey: ['agentteams-task-index'] }),
        client.invalidateQueries({ queryKey: ['team-tasks'] }),
      ]);
    },
  });
}

export function useDeleteArchivedRoom() {
  const session = useMatrixStore();
  const { homeserver, accessToken } = session;
  const client = useQueryClient();
  return useMutation({
    mutationFn: (roomId: string) => matrixApi.deleteArchivedRoom(homeserver, accessToken, roomId),
    onSuccess: async (_data, roomId) => {
      void roomHistory(historyKey(session, roomId), null);
      client.removeQueries({ queryKey: ['matrix-messages', roomId] });
      await Promise.all([
        client.invalidateQueries({ queryKey: ['archived-rooms'] }),
        client.invalidateQueries({ queryKey: ['task-room-archive'] }),
        client.invalidateQueries({ queryKey: ['chat-room-access'] }),
        client.invalidateQueries({ queryKey: ['agentteams-task-index'] }),
      ]);
    },
  });
}

type RecordTask = { task_kind?: string; legacy_status?: string; task_id: string; main_task_id: string; team_id: string; title: string; room_id?: string; can_archive?: boolean; can_delete?: boolean };
export function useArchivedTaskRecords(enabled: boolean) {
  const user = useMatrixStore(state => state.userId);
  return useQuery({
    queryKey: ['agentteams-task-index', 'archived', user],
    enabled,
    queryFn: async () => {
      const tasks: RecordTask[] = [];
      let from = 0;
      for (;;) {
        const page = await requestJson<{ tasks: RecordTask[]; next_from?: number }>(apiUrl(`/api/agentteams/tasks?scope=archived&from=${from}`));
        tasks.push(...page.tasks.filter(t => t.task_id === t.main_task_id && !t.room_id));
        if (!page.next_from || page.next_from <= from) return tasks;
        from = page.next_from;
      }
    },
  });
}

export function useTaskRecordAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({id, team, action}: {id: string; team?: string; action: 'archive' | 'unarchive' | 'delete'}) => {
      const query = team ? `?team=${encodeURIComponent(team)}` : '';
      const result = await requestPost<{id: string; archived: boolean; deleted: boolean}>(
        apiUrl(`/api/agentteams/tasks/${encodeURIComponent(id)}/${action}${query}`), {});
      if (result.id !== id || result.archived !== (action === 'archive') || result.deleted !== (action === 'delete')) throw new Error('任务状态未确认，请刷新后重试');
    },
    onSuccess: async () => {
      await Promise.all(['agentteams-task-index', 'team-tasks'].map(key => client.invalidateQueries({queryKey:[key]})));
    },
  });
}
