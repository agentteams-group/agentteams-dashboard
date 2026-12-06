'use client';

import { Inbox, MessageSquare, Search } from 'lucide-react';
import { useSectionStore } from '@/lib/section-store';
import { usePendingTally } from '@/hooks/use-pending-tally';
import { hashForSection } from '@/lib/nav-hash';
import { cn } from '@/lib/utils';
import { $t } from '@/lib/i18n';

/**
 * Persistent bottom bar on mobile (plan v3 C-6 "mobile main path").
 *
 * Narrow screens get only three entries — Waiting on me / Spaces / Search; the drawer navigation (mobile-sidebar)
 * remains the full navigation, and neither replaces the other. Counts always use `usePendingTally()`: same measure as
 * the pending banner, my workbench and the drawer badge (C-1); nothing is computed separately here.
 *
 * Navigation only writes `window.location.hash` (single navigation path convention): the hashchange listener of `use-active-section`
 * parses layered hashes uniformly into the store; the component doesn't call setters itself.
 */

interface MobileQuickBarProps {
  /**
   * Open global search (command palette). The wiring reuses an existing mechanism: focus the top bar search box —
   * the onFocus in `header.tsx` opens the palette, the same path as ⌘/Ctrl+K,
   * so no new store is needed for it.
   */
  onSearch: () => void;
}

/** Badge text: 0 is not shown (decided by the caller), >99 collapses to 99+. */
function badgeText(count: number): string {
  return count > 99 ? '99+' : String(count);
}

interface BarButtonProps {
  label: string;
  Icon: typeof Inbox;
  active: boolean;
  /** Pending count; no badge rendered when 0 or undefined. */
  count?: number;
  onClick: () => void;
}

/**
 * A single button in the bar. The hit area is full height (min-h-14 = 56px, ≥44px touch standard),
 * icon + label stacked vertically; selected uses primary, unselected muted-foreground,
 * all via theme variables — light / dark / high-contrast themes follow automatically.
 */
function BarButton({ label, Icon, active, count, onClick }: BarButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'relative flex min-h-14 w-full flex-col items-center justify-center gap-0.5',
        'px-1 py-2 text-xs transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
        active ? 'text-primary font-medium' : 'text-muted-foreground hover:text-foreground'
      )}
    >
      {/* Top indicator for the selected state: aria-current already conveys it; this is only a redundant visual cue. */}
      {active && (
        <span
          aria-hidden="true"
          className="absolute inset-x-5 top-0 h-0.5 rounded-full bg-primary"
        />
      )}
      <Icon className="h-5 w-5" aria-hidden="true" />
      <span className="max-w-full truncate whitespace-nowrap leading-tight" title={label}>{label}</span>
      {typeof count === 'number' && count > 0 && (
        <span
          className={cn(
            'absolute right-1/2 top-1 translate-x-[calc(100%+0.6rem)]',
            'min-w-[18px] rounded-full px-1 py-px text-center text-xs font-semibold',
            'bg-status-waiting/15 text-status-waiting'
          )}
        >
          {badgeText(count)}
        </span>
      )}
    </button>
  );
}

export function MobileQuickBar({ onSearch }: MobileQuickBarProps) {
  const activeSection = useSectionStore((s) => s.activeSection);
  const pendingCount = usePendingTally().total;

  /** Switch section: only write the hash, leave the rest to use-active-section's hashchange parsing. */
  const goTo = (sectionId: string) => {
    window.location.hash = `#${hashForSection(sectionId)}`;
  };

  return (
    <nav
      aria-label={$t('components.dashboard.mobile-quick-bar.MobileQuickBar.1')}
      /*
        z-30 instead of z-50: the drawer navigation (mobile-sidebar) overlay is z-40 and its panel z-50,
        when the drawer is open the bottom bar must be dimmed too and let clicks fall on the overlay, not float above it.
      */
      className="fixed inset-x-0 bottom-0 z-30 md:hidden border-t border-border bg-card/95 backdrop-blur-sm pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="flex items-stretch">
        <li className="flex-1">
          <BarButton
            label={$t('components.dashboard.mobile-quick-bar.MobileQuickBar.2')}
            Icon={Inbox}
            active={false}
            count={pendingCount}
            onClick={() => useSectionStore.getState().setNotificationsOpen(true)}
          />
        </li>
        <li className="flex-1">
          <BarButton
            label={$t('components.dashboard.mobile-quick-bar.MobileQuickBar.3')}
            Icon={MessageSquare}
            active={activeSection === 'chat'}
            onClick={() => goTo('chat')}
          />
        </li>
        <li className="flex-1">
          <BarButton label={$t('components.dashboard.mobile-quick-bar.MobileQuickBar.4')} Icon={Search} active={false} onClick={onSearch} />
        </li>
      </ul>
    </nav>
  );
}
