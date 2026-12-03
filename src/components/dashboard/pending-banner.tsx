'use client';

import { BellRing } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useSectionStore } from '@/lib/section-store';
import { usePendingTally } from '@/hooks/use-pending-tally';
import { $t } from '@/lib/i18n';

/**
 * 待办聚合横幅（PRD F4.3）：「N 条待你处理」按优先级聚合 ——
 * 待干预 > 待审批/邀请 > @我的；点击直达我的工作台；可关闭（本会话）。
 * 数据源 = 现有 Matrix /sync 驱动的 store（不承诺统一 SSE，§8.2 G5）。
 */
export function PendingBanner() {
  const activeSection = useSectionStore((s) => s.activeSection);
  const setNotificationsOpen = useSectionStore((s) => s.setNotificationsOpen);
  // C-1：分项与总数取自同一个 selector，横幅里的数字与导航徽标、
  // 我的工作台永远一致（以前三处各算一套）。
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
