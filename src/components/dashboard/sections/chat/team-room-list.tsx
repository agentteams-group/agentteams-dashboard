'use client';

import { useDashboardLocale } from '@/lib/dashboard-locale';
import { Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AccountAvatar } from '@/components/dashboard/account-avatar';
import { Skeleton } from '@/components/ui/skeleton';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { canOpenConversation } from './agent-conversations';
import { TaskAttention, type ConversationAttention } from './conversation-switcher';
import type { RoomInfo } from './room-info';

export function TeamRoomList({ rooms, selectedRoomId, onSelectRoom, isLoading, attention, attentionPending }: {
  rooms: RoomInfo[];
  selectedRoomId: string | null;
  onSelectRoom: (_roomId: string) => void;
  isLoading: boolean;
  attention: Record<string, ConversationAttention>;
  attentionPending?: string;
}) {
  const { t: translate } = useDashboardLocale();
  const choices = rooms.filter(room => room.type === 'team');
  return <div className="py-1 pr-1">
    {isLoading ? <div role="status" aria-label={translate('正在加载团队')}>{[0, 1, 2].map(key => <Skeleton key={key} className="mb-1 h-10 rounded-lg" />)}</div>
      : choices.length ? <ul aria-label={translate('我的团队')} className="space-y-0.5">
        {choices.map(room => {
          const name = room.team?.teamName || room.parentTeam || room.name;
          const leader = room.team?.leaderName;
          return <li key={room.id}><Button variant={room.id === selectedRoomId ? 'secondary' : 'ghost'}
            aria-pressed={room.id === selectedRoomId} disabled={!canOpenConversation(room)} title={name}
            className="h-auto min-h-10 w-full flex-col items-stretch justify-start gap-1 rounded-lg px-2 py-2 text-left"
            onClick={() => { if (room.unreadCount) useRoomMetaStore.getState().clearUnread(room.id); onSelectRoom(room.id); }}>
            <span className="flex min-w-0 items-center gap-1.5">
              {leader
                ? <span aria-hidden="true" className="shrink-0"><AccountAvatar kind="agent" name={leader} className="size-4" fallbackClassName="text-xs" /></span>
                : <Users className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
              <span className="min-w-0 flex-1 truncate text-sm">{name}</span>
              <span className="shrink-0 text-xs font-normal text-muted-foreground">{room.teamRole === 'admin' ? translate('管理员') : room.teamRole === 'member' ? translate('成员') : ''}</span>
              {!!room.unreadCount && <span aria-label={translate('{1} 条未读消息', { 1: room.unreadCount })} className="shrink-0 rounded-full bg-muted px-1.5 text-xs">{room.unreadCount}</span>}
            </span>
            <TaskAttention counts={attention[room.id]} />
          </Button></li>;
        })}
      </ul> : <p className="px-2 py-4 text-xs text-muted-foreground">{translate('暂无已加入的团队')}</p>}
    {attentionPending && <p role="status" className="px-2 py-1 text-xs text-muted-foreground">{attentionPending}</p>}
  </div>;
}
