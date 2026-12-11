'use client';

import type { ReactNode } from 'react';
import { Info } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

export function MemberPreview({ name, label, onOpen, ariaLabel, children }: {
  name: string; label?: string; onOpen?: () => void; ariaLabel?: string; children: ReactNode;
}) {
  const memberButton = (
    <button type="button" onClick={onOpen}
      className="inline-flex min-w-0 max-w-full items-center rounded-lg border border-transparent bg-muted/50 px-2 py-1 text-xs transition-colors hover:border-emerald-500/25 hover:bg-emerald-500/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={ariaLabel || `查看 ${name} 的主页`}>
      <span className="truncate">{label || name}</span>
    </button>
  );
  return <Popover>
    {onOpen ? (
      <div className="flex min-w-0 items-center gap-0.5">
        {memberButton}
        <PopoverTrigger asChild>
          <button type="button" aria-label={`查看 ${name} 的资料卡`}
            className="inline-grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring">
            <Info className="size-3" aria-hidden="true" />
          </button>
        </PopoverTrigger>
      </div>
    ) : <PopoverTrigger asChild>{memberButton}</PopoverTrigger>}
    <PopoverContent aria-label={`${ariaLabel ? name : label || name} 资料卡`} side="right" align="start" sideOffset={12} collisionPadding={16}
      className="max-h-[var(--radix-popover-content-available-height)] w-[340px] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border-0 bg-card p-0 text-card-foreground shadow-xl">
      {children}
    </PopoverContent>
  </Popover>;
}
