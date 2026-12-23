import { expect, it } from 'vitest';
import { useNotificationStore, type NewNotification } from './notification-store';

it('keeps one scoped system reminder per incident even after clearing', () => {
  const item: NewNotification = {
    kind: 'model-health', type: 'warning', title: '模型健康检查失败', message: '网络连接失败',
    sourceEventId: 'episode', recipientId: '@admin:test', sourceTimestamp: 1234,
    origin: 'system',
  };
  const { addNotification, clearAll } = useNotificationStore.getState();
  const inbox = () => useNotificationStore.getState().notifications;
  addNotification(item);
  addNotification(item);
  expect(inbox()).toHaveLength(1);
  expect(inbox()[0].timestamp).toBe(1234);
  expect(inbox()[0].roomId).toBeUndefined();
  clearAll('@admin:test');
  addNotification(item);
  expect(inbox()).toHaveLength(0);
  addNotification({ ...item, sourceEventId: 'new failure' });
  expect(inbox()).toHaveLength(1);
});
