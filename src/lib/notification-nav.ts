import { roomHash } from '@/lib/nav-hash';
import { useSectionStore } from '@/lib/section-store';
import type { Notification } from '@/lib/notification-store';

/**
 * The only navigation entry for notification clicks: write the context the notification points to into the URL.
 *
 * Room-type notifications (intervention/approval timeout) prefer a layered deep link built from `roomId`, others use
 * the producer-written `actionUrl`. No hash parsing here: `use-active-section`'s hashchange
 * listener already handles resolveHash + persisting the deep link (pendingChatRoomId) + section switching;
 * writing another would just let the two navigation paths drift apart.
 *
 * Returns false when the notification has no context to jump to (caller only marks it read); when the target hash
 * equals the current one the browser fires no hashchange, treated as "already in context", returns true.
 */
export function openNotificationTarget(notification: Notification): boolean {
  const target = notification.roomId
    ? roomHash(notification.roomId)
    : notification.actionUrl?.startsWith('#')
      ? notification.actionUrl
      : null;
  if (!target) return false;
  if (notification.kind === 'assistant' && notification.roomId && notification.sourceEventId) {
    useSectionStore.setState({ reminderTarget: { roomId: notification.roomId, eventId: notification.sourceEventId } });
  }
  if (window.location.hash !== target) {
    window.location.hash = target;
  }
  return true;
}

/** Whether this notification can be clicked into a context (decides whether the bubble shows a jump hint). */
export function hasNotificationTarget(notification: Notification): boolean {
  return Boolean(notification.roomId || notification.actionUrl?.startsWith('#'));
}
