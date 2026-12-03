'use client';

import { LogIn, LogOut, Unlock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { MatrixLoginForm } from './matrix-login-form';
import { $t } from '@/lib/i18n';

export function ChatAuthBadge({
  isLoggedIn,
  userId,
  onLogout,
  onLoginClick,
  showLoginDialog,
  onLoginDialogChange,
  compact = false,
}: {
  isLoggedIn: boolean;
  userId: string | null;
  onLogout: () => void;
  onLoginClick: () => void;
  showLoginDialog: boolean;
  onLoginDialogChange: (_open: boolean) => void;
  /** One-line variant for the room sidebar footer. */
  compact?: boolean;
}) {
  if (isLoggedIn && compact) {
    const shortId = userId?.split(':')[0].slice(1);
    return (
      <div className="flex min-w-0 items-center gap-1.5">
        <Badge
          variant="outline"
          className="shrink-0 gap-1 border-emerald-500/30 text-xs text-emerald-600 dark:text-emerald-400"
        >
          <Unlock className="w-3 h-3" aria-hidden="true" />
          {$t('components.dashboard.sections.chat.chat-auth-badge.ChatAuthBadge.1')}
        </Badge>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={shortId ?? ''}>
          {shortId}
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="h-6 w-6 shrink-0 p-0 text-muted-foreground"
          onClick={onLogout}
          title={$t('components.dashboard.sections.chat.chat-auth-badge.ChatAuthBadge.2')}
          aria-label={$t('components.dashboard.sections.chat.chat-auth-badge.ChatAuthBadge.3')}
        >
          <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
        </Button>
      </div>
    );
  }
  if (isLoggedIn) {
    const shortId = userId?.split(':')[0].slice(1);
    return (
      <div className="flex items-center gap-2">
        <Badge
          variant="outline"
          className="text-xs gap-1 border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
        >
          <Unlock className="w-3 h-3" aria-hidden="true" />
          {$t('components.dashboard.sections.chat.chat-auth-badge.ChatAuthBadge.4')}
        </Badge>
        <Badge variant="outline" className="text-xs font-mono max-w-[120px] truncate">
          {shortId}
        </Badge>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 text-xs text-muted-foreground"
          onClick={onLogout}
        >
          <LogOut className="w-3 h-3 mr-1" aria-hidden="true" />
          {$t('components.dashboard.sections.chat.chat-auth-badge.ChatAuthBadge.5')}
        </Button>
      </div>
    );
  }
  return (
    <Dialog open={showLoginDialog} onOpenChange={onLoginDialogChange}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="h-7 text-xs gap-1" onClick={onLoginClick}>
          <LogIn className="w-3 h-3" aria-hidden="true" />
          {$t('components.dashboard.sections.chat.chat-auth-badge.ChatAuthBadge.6')}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-[95vw] sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.chat.chat-auth-badge.ChatAuthBadge.7')}</DialogTitle>
        </DialogHeader>
        <MatrixLoginForm onLoginSuccess={() => onLoginDialogChange(false)} />
      </DialogContent>
    </Dialog>
  );
}
