'use client';

import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { matrixApi, type MatrixEvent } from '@/lib/matrix-api';
import { useMatrixStore } from '@/lib/matrix-store';
import { useMatrixReadReceipts, type DisplayMessage } from '@/hooks/use-matrix';
import { messageReadMembers, messageReadStatusKey, SESSION_RECEIPT_TYPE } from '@/lib/message-read-status';
import { useHumanMatrixIds, useRuntimeMap } from './runtime-map-context';
import { $t } from '@/lib/i18n';

export const MessageReadRoomContext = createContext('');

export function MessageReadStatus({ message }: { message: DisplayMessage }) {
  const [open, setOpen] = useState(false);
  const openedByClick = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(closeTimer.current), []);
  const showMembers = () => {
    clearTimeout(closeTimer.current);
    setOpen(true);
  };
  const hideMembers = () => {
    if (openedByClick.current) return;
    closeTimer.current = setTimeout(() => setOpen(false), 120);
  };
  const roomId = useContext(MessageReadRoomContext);
  const { homeserver, accessToken, userId, isLoggedIn } = useMatrixStore();
  const positions = useMatrixReadReceipts(roomId);
  const humanUserIds = useHumanMatrixIds();
  const runtimeMap = useRuntimeMap();
  const eventId = message.latestEventId || message.eventId || '';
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
  const members = messageReadMembers(message, data, positions, humanUserIds, Object.keys(runtimeMap));
  if (members.length === 0) return null;
  const read = members.filter((m) => m.state === 'read');
  const unread = members.filter((m) => m.state === 'unread');
  const summary = members.length === 1
    ? (read.length ? $t('components.dashboard.sections.chat.message-read-status.MessageReadStatus.1') : $t('components.dashboard.sections.chat.message-read-status.MessageReadStatus.2'))
    : $t('components.dashboard.sections.chat.message-read-status.MessageReadStatus.3', read.length, unread.length);

  return (
    <Popover open={open} onOpenChange={(nextOpen) => { openedByClick.current = false; setOpen(nextOpen); }}>
      <PopoverTrigger asChild>
        <button type="button" onMouseEnter={showMembers} onMouseLeave={hideMembers} onClick={(event) => { event.preventDefault(); event.stopPropagation(); openedByClick.current = true; showMembers(); }} className="mt-1 inline-flex max-w-full items-center gap-1 text-xs text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={$t('components.dashboard.sections.chat.message-read-status.MessageReadStatus.4', summary)}>
          {members.length === 1 ? <span className={read.length ? 'text-muted-foreground' : 'text-blue-600 dark:text-blue-400'}>{summary}</span> : <><span className="text-muted-foreground">{$t('components.dashboard.sections.chat.message-read-status.MessageReadStatus.5', read.length)}</span><span>·</span><span className={unread.length ? 'text-blue-600 dark:text-blue-400' : 'text-muted-foreground'}>{$t('components.dashboard.sections.chat.message-read-status.MessageReadStatus.6', unread.length)}</span></>}
        </button>
      </PopoverTrigger>
      <PopoverContent side="bottom" align={message.isMe ? 'end' : 'start'} avoidCollisions={false} onMouseEnter={showMembers} onMouseLeave={hideMembers} onClick={(event) => event.stopPropagation()} onOpenAutoFocus={(event) => event.preventDefault()} onCloseAutoFocus={(event) => event.preventDefault()} className="w-max max-w-[calc(100vw-2rem)] border border-border/50 p-1.5 shadow-none">
        <ul aria-label={$t('components.dashboard.sections.chat.message-read-status.MessageReadStatus.7')} className="max-h-64 space-y-1.5 overflow-y-auto">
          {members.map((member) => <li key={member.userId} className="flex min-w-0 items-center gap-2 text-xs"><span className="w-[4em] shrink-0 truncate" title={member.displayName}>{member.displayName}</span><span className={`shrink-0 ${member.state === 'read' ? 'text-muted-foreground' : 'text-blue-600 dark:text-blue-400'}`}>{member.state === 'read' ? $t('components.dashboard.sections.chat.message-read-status.MessageReadStatus.8') : $t('components.dashboard.sections.chat.message-read-status.MessageReadStatus.9')}</span></li>)}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
