'use client';

import { Bell, Bot, Check, Trash2, CheckCircle2, XCircle, AlertTriangle, Info, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetTrigger,
} from '@/components/ui/sheet';
import { useSectionStore } from '@/lib/section-store';
import { usePendingTally } from '@/hooks/use-pending-tally';
import { MyWorkbenchSection } from './sections/my-workbench-section';
import { useNotificationStore } from '@/lib/notification-store';
import { useMatrixStore } from '@/lib/matrix-store';
import { hasNotificationTarget, openNotificationTarget } from '@/lib/notification-nav';
import { formatDistanceToNow } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { $t } from '@/lib/i18n';

const typeIcons: Record<string, React.ComponentType<{ className?: string }>> = {
  success: CheckCircle2,
  error: XCircle,
  warning: AlertTriangle,
  info: Info,
};

const typeColors: Record<string, string> = {
  success: 'text-emerald-500',
  error: 'text-red-500',
  warning: 'text-amber-500',
  info: 'text-cyan-500',
};

export function NotificationPopover() {
  const { notifications: allNotifications, markAsRead, markAllRead, clearAll } =
    useNotificationStore();
  const userId = useMatrixStore(state => state.userId);
  const notifications = allNotifications.filter(n => !n.recipientId || n.recipientId === userId);
  const count = notifications.filter(n => !n.read).length;
  // The popover must close after jumping, so open is held by this component (previously uncontrolled and couldn't be closed).
  const open = useSectionStore(state => state.notificationsOpen);
  const setOpen = useSectionStore(state => state.setNotificationsOpen);
  const pending = usePendingTally().total;

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="h-9 w-9 relative" aria-label={$t('components.dashboard.notification-popover.NotificationPopover.2', count, pending ? $t('components.dashboard.notification-popover.NotificationPopover.1', pending) : '')}>
          <Bell className="w-4 h-4" aria-hidden="true" />
          {(count > 0 || pending > 0) && (
            <span className="absolute -right-1 -top-1 rounded-full bg-primary px-1 text-xs text-primary-foreground" aria-hidden="true">{pending > 0 ? pending > 99 ? '99+' : pending : '•'}</span>
          )}
        </Button>
      </SheetTrigger>
      <SheetContent className="w-full sm:max-w-xl gap-0">
        <SheetHeader className="border-b">
          <SheetTitle>{$t('components.dashboard.notification-popover.NotificationPopover.3')}{pending > 0 && <span className="ml-2 text-sm font-normal text-muted-foreground">{$t('components.dashboard.notification-popover.NotificationPopover.4', pending)}</span>}</SheetTitle>
          <SheetDescription className="sr-only">{$t('components.dashboard.notification-popover.NotificationPopover.5')}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar">
        <div className="p-4"><MyWorkbenchSection onNavigate={() => setOpen(false)} /></div>
        <div className="flex items-center justify-between p-3 border-b">
          <span className="text-sm">{$t('components.dashboard.notification-popover.NotificationPopover.6')}{count > 0 && <span className="ml-2 text-xs text-muted-foreground">{$t('components.dashboard.notification-popover.NotificationPopover.7', count)}</span>}</span>
          <div className="flex gap-1">
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => markAllRead(userId)}>
              <Check className="w-3 h-3 mr-1" />
              {$t('components.dashboard.notification-popover.NotificationPopover.8')}
            </Button>
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => clearAll(userId)}>
              <Trash2 className="w-3 h-3 mr-1" />
              {$t('components.dashboard.notification-popover.NotificationPopover.9')}
            </Button>
          </div>
        </div>
        {/* Native overflow scroll: Radix ScrollArea's focusable viewport
            paints a ring that gets clipped into stray edge stripes. */}
        <div>
          {notifications.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              {$t('components.dashboard.notification-popover.NotificationPopover.10')}
            </div>
          ) : (
            <div className="divide-y">
              {notifications.map((n) => {
                const TypeIcon = n.kind === 'assistant' ? Bot : typeIcons[n.type] || Info;
                const typeColor = typeColors[n.type] || 'text-muted-foreground';
                const hasTarget = hasNotificationTarget(n);
                return (
                  <button
                    key={n.id}
                    type="button"
                    className={`block w-full p-3 text-left text-sm transition-colors hover:bg-accent focus-visible:bg-accent ${
                      !n.read ? 'border-l-2 border-l-primary bg-primary/[0.04]' : ''
                    }`}
                    onClick={() => {
                      markAsRead(n.id);
                      if (openNotificationTarget(n)) setOpen(false);
                    }}
                  >
                    <div className="flex items-start gap-2">
                      <TypeIcon className={`w-4 h-4 ${typeColor} mt-0.5 shrink-0`} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <p className={`font-medium ${!n.read ? 'text-foreground' : 'text-muted-foreground'}`}>
                            {n.title}
                          </p>
                          <Badge
                            variant={
                              n.type === 'success' ? 'default' :
                              n.type === 'error' ? 'destructive' :
                              n.type === 'warning' ? 'secondary' :
                              'outline'
                            }
                            className="text-xs shrink-0"
                          >
                            {n.kind === 'assistant' ? $t('components.dashboard.notification-popover.NotificationPopover.11') : n.type === 'success' ? $t('components.dashboard.notification-popover.NotificationPopover.12') :
                             n.type === 'error' ? $t('components.dashboard.notification-popover.NotificationPopover.13') :
                             n.type === 'warning' ? $t('components.dashboard.notification-popover.NotificationPopover.14') : $t('components.dashboard.notification-popover.NotificationPopover.15')}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground truncate mt-0.5">
                          {n.message}
                        </p>
                      </div>
                    </div>
                    <div className="mt-1 ml-6 flex items-center justify-between gap-2">
                      <p className="text-xs text-muted-foreground">
                        {formatDistanceToNow(n.timestamp, { addSuffix: true, locale: zhCN })}
                      </p>
                      {hasTarget && (
                        <span className="inline-flex items-center gap-0.5 text-xs text-primary">
                          {n.kind === 'assistant' ? $t('components.dashboard.notification-popover.NotificationPopover.16') : $t('components.dashboard.notification-popover.NotificationPopover.17')}
                          <ArrowRight className="h-3 w-3" aria-hidden="true" />
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
