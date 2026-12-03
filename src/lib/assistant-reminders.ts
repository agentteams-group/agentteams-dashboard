import { toast } from 'sonner';
import type { MatrixEvent } from './matrix-api';
import { assistantReminderKey, useNotificationStore } from './notification-store';
import { openNotificationTarget } from './notification-nav';
import { $t } from '@/lib/i18n';

/** Called only for rooms joined by the authenticated Matrix user. */
export function ingestAssistantReminders(roomId: string, events: MatrixEvent[], userId: string, live: boolean) {
  for (const event of events) {
    const marker = event.content?.['org.agentteams.assistant_reminder'];
    if (event.type !== 'm.room.message' || !marker || typeof marker !== 'object' || event.sender === userId) continue;
    const reminder = marker as Record<string, unknown>;
    if (reminder.recipient !== userId || typeof reminder.title !== 'string' || typeof event.content.body !== 'string') continue;
    const summary = event.content.body.trim().split(/\r?\n[^\S\r\n]*\r?\n/, 1)[0]
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\s+/g, ' ');
    const notification = { type: 'info' as const, kind: 'assistant' as const, origin: 'system' as const,
      title: $t('lib.assistant-reminders.ingestAssistantReminders.1', reminder.title), message: summary.length > 160 ? summary.slice(0, 159) + '…' : summary,
      roomId, sourceEventId: event.event_id, recipientId: userId };
    const store = useNotificationStore.getState();
    const key = assistantReminderKey(notification);
    if (key && store.seenAssistantReminders[key]) continue;
    store.addNotification(notification);
    // Historical sync populates the inbox without replaying old toast popups.
    if (live) toast(notification.title, {
      description: notification.message,
      position: 'top-center', duration: 12000, closeButton: true,
      action: { label: $t('lib.assistant-reminders.ingestAssistantReminders.2'), onClick: () => {
        const saved = useNotificationStore.getState().notifications.find(n => n.sourceEventId === event.event_id && n.recipientId === userId);
        if (saved) {
          useNotificationStore.getState().markAsRead(saved.id);
          openNotificationTarget(saved);
        }
      } } });
  }
}
