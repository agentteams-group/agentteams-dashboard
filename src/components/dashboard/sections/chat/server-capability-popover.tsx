'use client';

import { useState } from 'react';
import { Layers } from 'lucide-react';

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Badge } from '@/components/ui/badge';
import { statusBadgeClass } from '@/lib/status-tokens';
import {
  MATRIX_CAPABILITY_PRESENTATION,
  listMatrixCapabilities,
} from '@/lib/matrix-capabilities';
import { cn } from '@/lib/utils';
import { $t } from '@/lib/i18n';

/**
 * 「服务端能力」弹层（方案 v3 B-6）。
 *
 * 位于设置 → 连接的聊天诊断区，说明当前 homeserver 与控制台组合的能力限制。
 *
 * 清单直接读 `matrix-capabilities` 里已有的状态（含全文检索的实测结论），不发
 * 任何请求；这也让折叠时的「几项受限」计数有东西可算。
 */
export function ServerCapabilityPopover() {
  const [open, setOpen] = useState(false);
  const rows = listMatrixCapabilities();
  const degradedCount = rows.filter((row) => row.state !== 'supported').length;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'flex h-7 select-none items-center gap-1.5 rounded-md border border-border px-2',
            'text-xs text-muted-foreground transition-colors',
            'hover:bg-accent hover:text-foreground',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            open && 'bg-accent text-foreground',
          )}
          aria-label={$t('components.dashboard.sections.chat.server-capability-popover.ServerCapabilityPopover.1', degradedCount)}
        >
          <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {$t('components.dashboard.sections.chat.server-capability-popover.ServerCapabilityPopover.2')}
          {degradedCount > 0 && (
            <span className={cn('rounded-full px-1 text-xs font-semibold', statusBadgeClass('waiting'))}>
              {degradedCount}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-80 p-3">
        <p className="text-sm font-semibold">{$t('components.dashboard.sections.chat.server-capability-popover.ServerCapabilityPopover.3')}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {$t('components.dashboard.sections.chat.server-capability-popover.ServerCapabilityPopover.4')}
        </p>
        <ul className="mt-2 space-y-2">
          {rows.map((row) => {
            const presentation = MATRIX_CAPABILITY_PRESENTATION[row.state];
            return (
              <li key={row.key} className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="min-w-0 flex-1 truncate text-sm">{row.label}</span>
                  <Badge variant="outline" className={cn('shrink-0 text-xs', statusBadgeClass(presentation.token))}>
                    {presentation.label}
                  </Badge>
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{row.detail}</p>
                {row.probe && (
                  <p className="mt-0.5 text-xs text-muted-foreground">{$t('components.dashboard.sections.chat.server-capability-popover.ServerCapabilityPopover.5', row.probe.atText)}</p>
                )}
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
