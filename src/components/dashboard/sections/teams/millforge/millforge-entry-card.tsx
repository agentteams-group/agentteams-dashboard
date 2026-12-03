'use client';

// "MillForge" entry card in team settings — the whole card is a button: logo + title + one-line description
// (inject / custom / module update / history) + › on the right; click opens the four-tab dialog.
// disabled + disabledReason: same semantics as the plugin's MillforgeEntryCard
// (when permissions/data aren't ready the whole card is disabled with the reason in title).

import Image from 'next/image';
import { ChevronRight } from 'lucide-react';
import { $t } from '@/lib/i18n';

export function MillforgeEntryCard({
  onClick,
  disabled = false,
  disabledReason,
}: {
  onClick: () => void;
  disabled?: boolean;
  disabledReason?: string;
}) {
  return (
    <section className="min-w-0 rounded-lg border">
      <button
        type="button"
        data-testid="millforge-card"
        aria-label={$t('components.dashboard.sections.teams.millforge.millforge-entry-card.MillforgeEntryCard.1')}
        title={disabled ? disabledReason : undefined}
        aria-disabled={disabled || undefined}
        disabled={disabled}
        onClick={onClick}
        className={`flex min-h-11 w-full items-center gap-2.5 p-2.5 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
          disabled
            ? 'cursor-not-allowed opacity-60'
            : 'cursor-pointer hover:bg-muted/50'
        }`}
      >
        <Image
          src={`${process.env.NEXT_PUBLIC_BASE_PATH || ''}/millforge-logo.svg`}
          alt=""
          width={42}
          height={30}
          unoptimized
          data-testid="millforge-logo"
          className="h-[30px] w-auto max-w-14 shrink-0"
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-xs font-semibold">{$t('components.dashboard.sections.teams.millforge.millforge-entry-card.MillforgeEntryCard.2')}</span>
          <span className="truncate text-xs text-muted-foreground">
            {$t('components.dashboard.sections.teams.millforge.millforge-entry-card.MillforgeEntryCard.3')}
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
    </section>
  );
}
