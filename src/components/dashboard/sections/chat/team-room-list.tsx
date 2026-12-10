'use client';

import { Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AccountAvatar } from '@/components/dashboard/account-avatar';
import { Skeleton } from '@/components/ui/skeleton';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { teamHumanMembers } from '@/lib/agentteams-api';
import { canOpenConversation } from './agent-conversations';
import { TaskAttention, type ConversationAttention } from './conversation-switcher';
import type { RoomInfo } from './room-info';

function uniqueNames(names: (string | undefined)[]) {
  return [...new Set(names.filter((name): name is string => Boolean(name)))];
}

export function TeamRoomList({ rooms, selectedRoomId, onSelectRoom, isLoading, attention, attentionPending }: {
  rooms: RoomInfo[];
  selectedRoomId: string | null;
  onSelectRoom: (_roomId: string) => void;
  isLoading: boolean;
  attention: Record<string, ConversationAttention>;
  attentionPending?: string;
}) {
  const choices = rooms.filter(room => room.type === 'team');
  return <div className="py-1 pr-1">
    {isLoading ? <div role="status" aria-label="正在加载团队">{[0, 1, 2].map(key => <Skeleton key={key} className="mb-1 h-10 rounded-lg" />)}</div>
      : choices.length ? <ul aria-label="我的团队" className="space-y-0.5">
        {choices.map(room => {
          const name = room.team?.teamName || room.parentTeam || room.name;
          const agents = uniqueNames([room.team?.leaderName, ...(room.team?.workerNames ?? [])]);
          const humans = room.team ? uniqueNames([
            room.team.admin?.name,
            ...teamHumanMembers(room.team).map(member => member.name),
          ]) : [];
          const members = [
            ...agents.map(name => ({ kind: 'agent' as const, name })),
            ...humans.map(name => ({ kind: 'human' as const, name })),
          ];
          return <li key={room.id}><Button variant={room.id === selectedRoomId ? 'secondary' : 'ghost'}
            aria-pressed={room.id === selectedRoomId} disabled={!canOpenConversation(room)} title={name}
            className="h-auto min-h-10 w-full flex-col items-stretch justify-start gap-1 rounded-lg px-2 py-2 text-left"
            onClick={() => { if (room.unreadCount) useRoomMetaStore.getState().clearUnread(room.id); onSelectRoom(room.id); }}>
            <span className="flex min-w-0 items-center gap-1.5">
              {members.length === 0 && <Users className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
              <span className="min-w-0 flex-1 truncate text-sm">{name}</span>
              {members.length > 0 && <span className="flex shrink-0 items-center gap-1" aria-hidden="true">
                <span className="flex -space-x-1">
                  {members.slice(0, 3).map(({ kind, name }) => (
                    <AccountAvatar key={`${kind}:${name}`} kind={kind} name={name} className="size-4 ring-1 ring-background" fallbackClassName="text-[8px]" />
                  ))}
                </span>
                {members.length > 3 && <span className="text-xs text-muted-foreground">…</span>}
              </span>}
              {!!room.unreadCount && <span aria-label={`${room.unreadCount} 条未读消息`} className="shrink-0 rounded-full bg-muted px-1.5 text-xs">{room.unreadCount}</span>}
            </span>
            <TaskAttention counts={attention[room.id]} />
          </Button></li>;
        })}
      </ul> : <p className="px-2 py-4 text-xs text-muted-foreground">暂无已加入的团队</p>}
    {attentionPending && <p role="status" className="px-2 py-1 text-xs text-muted-foreground">{attentionPending}</p>}
  </div>;
}
