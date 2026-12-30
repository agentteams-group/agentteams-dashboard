'use client';

import { createContext, useContext, useRef, useState, type PointerEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { matrixApi, type MatrixEvent } from '@/lib/matrix-api';
import { useMatrixStore } from '@/lib/matrix-store';
import { useMatrixReadReceipts, type DisplayMessage } from '@/hooks/use-matrix';
import { messageReadMembers, messageReadStatusKey, READ_AUDIENCE_KEY, SESSION_RECEIPT_TYPE } from '@/lib/message-read-status';
import { useHumanMatrixIds, useRuntimeMap } from './runtime-map-context';

export const MessageReadRoomContext = createContext('');
export const GroupReadReceiptsContext = createContext<ReadonlyMap<string, MatrixEvent[]>>(new Map());

export function MessageReadStatus({ message }: { message: DisplayMessage }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const detailsRef = useRef<HTMLDivElement>(null);
  const roomId = useContext(MessageReadRoomContext);
  const { homeserver, accessToken, userId, isLoggedIn } = useMatrixStore();
  const positions = useMatrixReadReceipts(roomId);
  const humanUserIds = useHumanMatrixIds();
  const runtimeMap = useRuntimeMap();
  const eventId = message.latestEventId || message.eventId || '';
  const groupReceipts = useContext(GroupReadReceiptsContext).get(eventId);
  const key = messageReadStatusKey(homeserver, userId, roomId, eventId);
  const { data = [] } = useQuery({
    queryKey: key,
    enabled: isLoggedIn && !!roomId && !!eventId,
    staleTime: 60_000,
    queryFn: async () => {
      const events: MatrixEvent[] = [];
      let from: string | undefined;
      do {
        const page = await matrixApi.getRoomRelations(homeserver, accessToken, roomId, eventId, SESSION_RECEIPT_TYPE, { limit: 100, from });
        events.push(...page.chunk);
        const next = page.next_batch;
        if (next === from) break;
        from = next;
      } while (from);
      return events;
    },
  });
  const members = messageReadMembers(message, groupReceipts ? [...data, ...groupReceipts] : data, positions, humanUserIds, Object.keys(runtimeMap));
  if (members.length === 0) return null;
  const read = members.filter((m) => m.state === 'read');
  const unread = members.filter((m) => m.state === 'unread');
  const audience = message.rawContent?.[READ_AUDIENCE_KEY] as { members?: { user_id: string }[] } | undefined;
  const singleRecipient = audience?.members?.filter(member => member?.user_id && member.user_id !== message.sender).length === 1;
  const summary = singleRecipient
    ? (read.length ? '已读' : '未读')
    : `已读 ${read.length}`;

  function closeOnPointerLeave(event: PointerEvent) {
    if (event.pointerType !== 'mouse') return;
    const next = event.relatedTarget;
    if (next instanceof Node && (triggerRef.current?.contains(next) || detailsRef.current?.contains(next))) return;
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button ref={triggerRef} type="button" onClick={event => event.stopPropagation()}
          onPointerEnter={event => { if (event.pointerType === 'mouse') setOpen(true); }}
          onPointerLeave={closeOnPointerLeave}
          className="inline-flex max-w-full items-center whitespace-nowrap text-xs text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`消息阅读状态：${summary}`}>
          <span className={singleRecipient && !read.length ? 'text-blue-600 dark:text-blue-400' : 'text-muted-foreground'}>{summary}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent ref={detailsRef} side="bottom" sideOffset={0} align={message.isMe ? 'end' : 'start'} onPointerLeave={closeOnPointerLeave} onClick={(event) => event.stopPropagation()} onOpenAutoFocus={(event) => event.preventDefault()} onCloseAutoFocus={(event) => event.preventDefault()} className="w-max max-w-[calc(100vw-2rem)] border border-border/50 p-1.5 shadow-none">
        <ul aria-label="阅读成员" className="max-h-64 space-y-1.5 overflow-y-auto">
          {[...read, ...unread].map((member) => <li key={member.userId} className="flex min-w-0 items-center gap-2 text-xs"><span className="min-w-0 break-words">{runtimeMap[member.userId]?.displayName || member.displayName}</span><span className={`shrink-0 ${member.state === 'read' ? 'text-muted-foreground' : 'text-blue-600 dark:text-blue-400'}`}>{member.state === 'read' ? '已读' : '未读'}</span></li>)}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
