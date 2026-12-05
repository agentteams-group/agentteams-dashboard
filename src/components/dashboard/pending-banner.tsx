'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale } from '@/lib/dashboard-locale';
import { BellRing } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useSectionStore } from '@/lib/section-store';
import { usePendingTally } from '@/hooks/use-pending-tally';

/**
 * 待办聚合横幅（PRD F4.3）：「N 条待你处理」按优先级聚合 ——
 * 待干预 > 待审批/邀请 > @我的；点击直达我的工作台；可关闭（本会话）。
 * 数据源 = 现有 Matrix /sync 驱动的 store（不承诺统一 SSE，§8.2 G5）。
 */
export function PendingBanner() {
  const { t: translate } = useDashboardLocale();
  const activeSection = useSectionStore((s) => s.activeSection);
  const setNotificationsOpen = useSectionStore((s) => s.setNotificationsOpen);
  // C-1：分项与总数取自同一个 selector，横幅里的数字与导航徽标、
  // 我的工作台永远一致（以前三处各算一套）。
  const { interventions, approvals, invites, mentionRooms, total } = usePendingTally();

  if (total === 0 || activeSection === 'chat' || activeSection === 'my-teams') return null;

  const approvalCount = approvals + invites;
  const parts: string[] = [];
  if (interventions > 0) parts.push(tr('{1} 条待干预', { 1: String(interventions) }));
  if (approvalCount > 0) parts.push(tr('{1} 条待审批', { 1: String(approvalCount) }));
  if (mentionRooms > 0) parts.push(tr('{1} 个房间 @你', { 1: String(mentionRooms) }));

  return (
    <div
      role="status"
      className="flex items-center gap-2 px-4 py-1.5 text-xs bg-sky-500/10 border-b border-sky-500/20 text-sky-700 dark:text-sky-400"
    >
      <BellRing className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="flex-1 truncate">
        {total} {translate('条待你处理（')}{parts.join(' · ')}）
      </span>
      <Button
        variant="ghost"
        size="sm"
        className="h-5 px-2 text-xs text-inherit hover:bg-sky-500/20"
        onClick={() => setNotificationsOpen(true)}
      >
        {translate('去处理')}
      </Button>
    </div>
  );
}
