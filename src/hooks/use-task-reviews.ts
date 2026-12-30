'use client';

import { useShallow } from 'zustand/react/shallow';
import { useHitlInboxStore, type HitlConfirmation } from '@/lib/hitl-inbox';
import type { BoardTask } from './use-task-board';

// A main task owns its execution room. Never match the shared source conversation.
export function useTaskReviews(task: BoardTask, room = task.executionRoomId) {
  const target = room?.replace(/^room:/, '');
  return useHitlInboxStore(useShallow(state => {
    if (!target || task.kind !== 'main' || !['in_progress', 'submitted'].includes(task.status)) return [];
    return Object.values(state.confirmations).filter(item =>
      item.roomId === target && item.runtimeApproval && item.reviewTaskId &&
      item.requestId?.startsWith('task-review-v1:') && !state.resolutions[item.id]
    ).sort((a, b) => a.timestamp - b.timestamp);
  }));
}

export function reviewTitle(item: HitlConfirmation) {
  return item.riskDetails?.match(/^是否批准「(.+)」这份提交？/)?.[1] || item.toolName;
}
