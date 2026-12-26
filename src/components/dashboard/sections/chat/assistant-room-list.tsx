'use client';

import { Bot, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AccountAvatar } from '@/components/dashboard/account-avatar';
import { canOpenConversation, LEADER_ACCESS_LABELS } from './agent-conversations';
import type { RoomInfo } from './room-info';
import { RoomUnreadBadge } from './room-unread-badge';

export function AssistantRoomList({ rooms, selectedRoomId, onSelectRoom, roomAction }: {
  roomAction?: (_room: RoomInfo) => React.ReactNode;
  rooms: RoomInfo[]; selectedRoomId: string | null; onSelectRoom: (_roomId: string) => void;
}) {
  const groups = [
    { label: 'AgentTeams助手', role: 'operations', empty: '当前账号没有可用的 AgentTeams助手私聊。' },
    { label: '团队助手', role: 'leader', empty: '团队助手仅对你担任 Team Admin 的团队开放。' },
  ];
  return <div className="space-y-2 py-1">
    {groups.map(group => {
      const choices = rooms.filter(room => room.agentRole === group.role);
      const Icon = group.role === 'operations' ? Bot : Users;
      return <section key={group.role} aria-label={group.label}>
        {group.role === 'leader' && <h3 className="px-2 py-1 text-xs font-medium text-muted-foreground">{group.label}</h3>}
        {choices.length ? choices.map(room => <div key={room.id} className="flex items-center gap-1">
          <Button variant={room.id === selectedRoomId ? 'secondary' : 'ghost'}
            aria-pressed={room.id === selectedRoomId} disabled={!canOpenConversation(room)}
            className="h-auto min-h-11 min-w-0 flex-1 justify-start gap-1 whitespace-normal px-1 py-1.5 text-left md:min-h-9" title={room.name} onClick={() => onSelectRoom(room.id)}>
          {room.workerName
            ? <span aria-hidden="true" className="shrink-0"><AccountAvatar kind="agent" name={room.workerName} label={room.name} className="size-4" fallbackClassName="text-xs" /></span>
            : <Icon className="size-4 shrink-0" aria-hidden="true" />}
          <span className="min-w-0 flex-1"><span className="block truncate text-sm">{room.name}</span>
            {!canOpenConversation(room) && room.access && room.access !== 'joined' && <span className="block text-xs text-muted-foreground">{LEADER_ACCESS_LABELS[room.access]}</span>}
          </span>
          <RoomUnreadBadge room={room} />
          </Button>
          {roomAction?.(room)}
        </div>) : <p className="px-2 py-2 text-xs leading-5 text-muted-foreground">{group.empty}</p>}
      </section>;
    })}
  </div>;
}
