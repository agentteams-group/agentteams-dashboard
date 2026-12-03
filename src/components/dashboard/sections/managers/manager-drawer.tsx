'use client';

// Manager detail right-side drawer — thin chrome wrapper: Sheet shell (560px / full width on narrow screens, built-in close button)
// + ManagerDetailPanel (single implementation; the inline detail on the "team and Agent" page reuses the same panel, F7 single data source).
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import type { ManagerResponse } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';

import { ManagerDetailPanel } from './manager-detail-panel';
import { $t } from '@/lib/i18n';

export type ManagerDrawerProps = {
  manager: ManagerResponse | null;
  modelOptions: ModelSelectionOption[];
  sessionIssue?: string | null;
  /** Dashboard session level: only 3 = admin (plugin-side L1) can edit. */
  userLevel: number;
  onOpenChange: (_open: boolean) => void;
  onEdit?: (_manager: ManagerResponse) => void;
  onChanged?: () => void;
  onDm?: (_mxid: string, _roomId?: string) => void;
};

/** When closed the whole subtree is not mounted (detail queries don't idle on the list page). */
export function ManagerDrawer({ manager, onOpenChange, ...rest }: ManagerDrawerProps) {
  if (!manager) return null;
  return (
    <Sheet open onOpenChange={onOpenChange}>
      <SheetContent data-testid="manager-drawer" className="w-full gap-0 overflow-x-hidden p-0 sm:w-[560px] sm:max-w-[560px]">
        <SheetHeader className="sr-only">
          <SheetTitle>{$t('components.dashboard.sections.managers.manager-drawer.ManagerDrawer.1')}</SheetTitle>
          <SheetDescription>{$t('components.dashboard.sections.managers.manager-drawer.ManagerDrawer.2')}</SheetDescription>
        </SheetHeader>
        <ManagerDetailPanel key={manager.name} manager={manager} {...rest} />
      </SheetContent>
    </Sheet>
  );
}
