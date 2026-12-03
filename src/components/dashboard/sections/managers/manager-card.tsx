'use client';

import { Crown, Eye, Pencil, Trash2 } from 'lucide-react';
import { motion } from 'framer-motion';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { CheckCircle2, XCircle } from 'lucide-react';
import { StatusDot } from '@/components/dashboard/status-dot';
import { PhaseBadge, RuntimeBadge } from '@/components/dashboard/phase-badge';
import { TruncatedId } from '@/components/dashboard/truncated-id';
import type { ManagerResponse } from '@/lib/agentteams-api';
import { isLegacyCopaw } from '@/lib/runtime-options';
import { $t } from '@/lib/i18n';

export function ManagerCard({
  manager,
  index,
  onView,
  onEdit,
  onUpgradeToQwenPaw,
  onDelete,
}: {
  manager: ManagerResponse;
  index: number;
  onView: (_manager: ManagerResponse) => void;
  onEdit: (_manager: ManagerResponse) => void;
  onUpgradeToQwenPaw?: (_manager: ManagerResponse) => void;
  onDelete: (_name: string) => void;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.03 }}
      layout
    >
      <Card className="glass-card hover-lift">
        <CardContent className="p-4">
          <div className="flex items-start justify-between mb-3">
            <div className="flex items-center gap-2 min-w-0">
              <StatusDot phase={manager.phase} />
              <Crown className="w-5 h-5 text-violet-500 shrink-0" aria-hidden="true" />
              <span className="font-medium truncate">{manager.name}</span>
            </div>
            <PhaseBadge kind="manager" phase={manager.phase} />
          </div>

          <div className="space-y-1.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">{$t('components.dashboard.sections.managers.manager-card.ManagerCard.1')}</span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="font-mono text-xs font-semibold truncate ml-2 cursor-help text-foreground">
                    {manager.model || '-'}
                  </span>
                </TooltipTrigger>
                <TooltipContent>{$t('components.dashboard.sections.managers.manager-card.ManagerCard.3', manager.model || $t('components.dashboard.sections.managers.manager-card.ManagerCard.2'))}</TooltipContent>
              </Tooltip>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">{$t('components.dashboard.sections.managers.manager-card.ManagerCard.4')}</span>
              <RuntimeBadge runtime={manager.runtime || ''} />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">{$t('components.dashboard.sections.managers.manager-card.ManagerCard.5')}</span>
              {manager.welcomeSent ? (
                <div className="flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5 text-green-500" aria-hidden="true" />
                  <span className="text-xs text-green-600 dark:text-green-400">{$t('components.dashboard.sections.managers.manager-card.ManagerCard.6')}</span>
                </div>
              ) : (
                <div className="flex items-center gap-1">
                  <XCircle className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
                  <span className="text-xs text-muted-foreground">{$t('components.dashboard.sections.managers.manager-card.ManagerCard.7')}</span>
                </div>
              )}
            </div>
            {manager.matrixUserID && (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Matrix ID</span>
                <TruncatedId value={manager.matrixUserID} label={$t('components.dashboard.sections.managers.manager-card.ManagerCard.8')} />
              </div>
            )}
            {manager.roomID && (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{$t('components.dashboard.sections.managers.manager-card.ManagerCard.9')}</span>
                <TruncatedId value={manager.roomID} label={$t('components.dashboard.sections.managers.manager-card.ManagerCard.10')} />
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 mt-3 pt-3 border-t border-border">
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs flex-1"
              onClick={() => onView(manager)}
            >
              <Eye className="w-3 h-3 mr-1" aria-hidden="true" />
              {$t('components.dashboard.sections.managers.manager-card.ManagerCard.11')}
            </Button>
            {isLegacyCopaw(manager.runtime) && onUpgradeToQwenPaw && (
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={() => onUpgradeToQwenPaw(manager)}
                aria-label={$t('components.dashboard.sections.managers.manager-card.ManagerCard.12', manager.name)}
                title={$t('components.dashboard.sections.managers.manager-card.ManagerCard.13')}
              >
                {$t('components.dashboard.sections.managers.manager-card.ManagerCard.14')}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
              onClick={() => onEdit(manager)}
              aria-label={$t('components.dashboard.sections.managers.manager-card.ManagerCard.15', manager.name)}
              title={$t('components.dashboard.sections.managers.manager-card.ManagerCard.16')}
            >
              <Pencil className="w-3 h-3" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs text-destructive hover:text-destructive"
              onClick={() => onDelete(manager.name)}
              aria-label={$t('components.dashboard.sections.managers.manager-card.ManagerCard.17', manager.name)}
              title={$t('components.dashboard.sections.managers.manager-card.ManagerCard.18')}
            >
              <Trash2 className="w-3 h-3" aria-hidden="true" />
            </Button>
          </div>
        </CardContent>
      </Card>
    </motion.div>
  );
}
