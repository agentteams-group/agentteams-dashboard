'use client';

import * as React from 'react';
import { X } from 'lucide-react';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { $t } from '@/lib/i18n';

/**
 * Shell for the large team/Agent workbench detail dialog (R2).
 *
 * Sizing strategy (overrides DialogContent default classes via cn = twMerge):
 * - Desktop (≥640px): w-[min(1200px,94vw)], max-h-[88vh]
 * - Narrow (<640px): w-[96vw], max-h-[94vh] (near full screen)
 * - Content area scrolls independently (min-h-0 flex-1); header is shrink-0 and persistent;
 *   close button top right (DialogClose, size-11 ≥44px touch target).
 *
 * bodyClassName:
 * - Panel has its own scroll chain (TeamSettingsPanel internal min-h-0 flex-1 overflow-y-auto):
 *   pass "flex flex-col overflow-hidden" so the panel fills with flex-1 and scrolls internally;
 * - Panel needs container scrolling (Worker/ManagerDetailPanel; Worker has its own sticky header):
 *   pass "overflow-y-auto" (default).
 */
export function DetailDialogShell({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  bodyClassName,
  contentClassName,
}: {
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  /** Bottom action bar (sticky); not passed when the panel has its own actions. */
  footer?: React.ReactNode;
  bodyClassName?: string;
  contentClassName?: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-label={title}
        showCloseButton={false}
        className={cn(
          // Override the default dialog: grid→flex vertical layout, two size sets, no overall scrolling (content area scrolls independently).
          'flex max-h-[94vh] w-[96vw] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-h-[88vh] sm:w-[min(1200px,94vw)] sm:max-w-[min(1200px,94vw)]',
          contentClassName,
        )}
      >
        <header className="flex min-h-11 shrink-0 items-center gap-2 border-b bg-background px-4">
          <DialogTitle className="min-w-0 flex-1 truncate text-base leading-none">{title}</DialogTitle>
          <DialogDescription className="sr-only">{description ?? title}</DialogDescription>
          <DialogClose
            aria-label={$t('components.dashboard.sections.team-agents.detail-dialog-shell.DetailDialogShell.1')}
            className="flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <X className="size-5" aria-hidden="true" />
          </DialogClose>
        </header>
        <div className={cn('min-h-0 flex-1', bodyClassName ?? 'overflow-y-auto')}>{children}</div>
        {footer ? (
          <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t bg-background px-4 py-2.5">
            {footer}
          </footer>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
