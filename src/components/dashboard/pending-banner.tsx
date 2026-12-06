'use client';

import { BellRing } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useSectionStore } from '@/lib/section-store';
import { usePendingTally } from '@/hooks/use-pending-tally';
import { $t } from '@/lib/i18n';

/**
 * Pending aggregation banner (PRD F4.3): "N items waiting for you" aggregated by priority:
 * interventions > approvals/invites > @-mentions; click goes straight to My Workbench; dismissible (this session).
 * Data source = the existing Matrix /sync-driven store (no unified SSE promised, §8.2 G5).
 */
export function PendingBanner() {
  const activeSection = useSectionStore((s) => s.activeSection);
  const setNotificationsOpen = useSectionStore((s) => s.setNotificationsOpen);
  // C-1: parts and total come from the same selector, so the banner's numbers always match the nav badge and
  // My Workbench (previously three places each computed their own).
  const { interventions, approvals, invites, mentionRooms, total } = usePendingTally();

  if (total === 0 || activeSection === 'chat' || activeSection === 'my-teams') return null;

  const approvalCount = approvals + invites;
  const parts: string[] = [];
  if (interventions > 0) parts.push($t('components.dashboard.pending-banner.PendingBanner.1', interventions));
  if (approvalCount > 0) parts.push($t('components.dashboard.pending-banner.PendingBanner.2', approvalCount));
  if (mentionRooms > 0) parts.push($t('components.dashboard.pending-banner.PendingBanner.3', mentionRooms));

  return (
    <div
      role="status"
      className="flex items-center gap-2 px-4 py-1.5 text-xs bg-sky-500/10 border-b border-sky-500/20 text-sky-700 dark:text-sky-400"
    >
      <BellRing className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="flex-1 truncate">
        {$t('components.dashboard.pending-banner.PendingBanner.4', total, parts.join(' · '))}
      </span>
      <Button
        variant="ghost"
        size="sm"
        className="h-5 px-2 text-xs text-inherit hover:bg-sky-500/20"
        onClick={() => setNotificationsOpen(true)}
      >
        {$t('components.dashboard.pending-banner.PendingBanner.5')}
      </Button>
    </div>
  );
}
