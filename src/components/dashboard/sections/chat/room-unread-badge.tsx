import { canOpenConversation } from './agent-conversations';
import type { RoomInfo } from './room-info';

export function RoomUnreadBadge({ room }: { room: RoomInfo }) {
  const count = room.unreadCount ?? 0;
  if (!canOpenConversation(room) || count <= 0) return null;
  return (
    <span aria-label={`${count} 条未读消息`} className="shrink-0 rounded-full bg-primary/10 px-1.5 text-xs tabular-nums text-primary">
      {count > 99 ? '99+' : count}
    </span>
  );
}
