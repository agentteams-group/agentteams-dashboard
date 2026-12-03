'use client';

import { useMemo } from 'react';
import { selectPendingTally, useHitlInboxStore, type PendingTally } from '@/lib/hitl-inbox';
import { useInviteStore } from '@/lib/matrix-invite-store';
import { useRoomMetaStore } from '@/hooks/use-matrix';

/**
 * "Waiting on me" count (C-1 single basis): pending interventions / pending approvals / Matrix invites / rooms @-mentioning me.
 *
 * The nav badge, pending banner and My Workbench used to compute separately (some counted invites, some counted
 * paused projects), so the same "N pending" differed between places. All go through here.
 *
 * The selector only takes raw maps (stable references), derivation goes through useMemo: using
 * selectPendingTally directly as a selector would return a new object each time, triggering
 * useSyncExternalStore's getSnapshot cache warning and infinite re-rendering.
 */
export function usePendingTally(): PendingTally {
  const confirmations = useHitlInboxStore((s) => s.confirmations);
  const invites = useInviteStore((s) => s.invites);
  const roomMeta = useRoomMetaStore((s) => s.meta);

  return useMemo(
    () => selectPendingTally(confirmations, invites, roomMeta),
    [confirmations, invites, roomMeta],
  );
}
