import { toast } from 'sonner';
import type { MatrixEvent } from './matrix-api';
import { assistantReminderKey, useNotificationStore } from './notification-store';
import { openNotificationTarget } from './notification-nav';

/** Called only for rooms joined by the authenticated Matrix user. */
export function ingestAssistantReminders(roomId: string, events: MatrixEvent[], userId: string, live: boolean, readThrough = 0) {
  for (const event of events) {
    const marker = event.content?.['org.agentteams.assistant_reminder'];
    if (event.type !== 'm.room.message' || !marker || typeof marker !== 'object' || event.sender === userId) continue;
    const reminder = marker as Record<string, unknown>;
    if (reminder.recipient !== userId || typeof reminder.title !== 'string' || typeof event.content.body !== 'string') continue;
    const summary = event.content.body.trim().split(/\r?\n[^\S\r\n]*\r?\n/, 1)[0]
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\s+/g, ' ');
    const notification = { type: 'info' as const, kind: 'assistant' as const, origin: 'system' as const,
      title: `${reminder.title}发来一条提醒`, message: summary.length > 160 ? summary.slice(0, 159) + '…' : summary,
      roomId, sourceTimestamp: event.origin_server_ts, senderId: event.sender, sourceEventId: event.event_id, recipientId: userId };
    const store = useNotificationStore.getState();
    const key = assistantReminderKey(notification);
    if (key && store.seenAssistantReminders[key]) continue;
    store.addNotification(notification);
    // Historical sync populates the inbox without replaying old toast popups.
    if (live && event.origin_server_ts > readThrough) toast(notification.title, {
      description: notification.message,
      position: 'top-center', duration: 12000, closeButton: true,
      action: { label: '查看提醒', onClick: () => {
        const saved = useNotificationStore.getState().notifications.find(n => n.sourceEventId === event.event_id && n.recipientId === userId);
        if (saved) {
          useNotificationStore.getState().markAsRead(saved.id);
          openNotificationTarget(saved);
        }
      } } });
  }
  // A receipt can arrive on another device without repeating its message.
  if (readThrough > 0) {
    const store = useNotificationStore.getState();
    for (const n of store.notifications) {
      if (n.kind !== 'assistant' || n.roomId !== roomId || n.recipientId !== userId || n.read) continue;
      const timestamp = n.sourceTimestamp ?? events.find(e => e.event_id === n.sourceEventId)?.origin_server_ts;
      if (timestamp && timestamp <= readThrough) store.markAsRead(n.id);
    }
  }
}
