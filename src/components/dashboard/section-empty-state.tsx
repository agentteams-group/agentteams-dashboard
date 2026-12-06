'use client';

import type { LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * Section-level empty state (the last state missed from the "four-state spec" of plan v3 A-4).
 *
 * Why this component exists: before it, every section wrote its own "暂无…" line — four icon sizes w-7 /
 * w-8 / w-10 / w-12, four spacings py-4 / py-6 / p-8 / p-12, and worse, no primary action:
 * users were left on a blank card, knowing "there are no Workers" but not where to click next (the create entry is actually
 * at the top of the same page, but the empty state did not mention it, so newcomers got stuck). Loading skeletons (section-skeleton),
 * error states (api-error-state) and offline (connection-banner) already had shared components; only the empty state was not consolidated.
 *
 * Colors use this repo's single-track tokens: text uses semantic names only (`text-muted-foreground` /
 * `text-card-foreground`), the icon background is a 15% tint of the status color `status-info` — values are
 * defined once each in :root / .dark / .high-contrast in globals.css; no concrete color appears in the component,
 * so all three themes stay in sync automatically (contrast is guarded by src/lib/theme/contrast.test.ts).
 */

interface SectionEmptyStateProps {
  /** Decorative icon, already aria-hidden; if omitted, the icon layer is not rendered (more compact in small panels). */
  icon?: LucideIcon;
  title: string;
  description?: string;
  /**
   * Primary action. **Pass it only when something can really be done right here** (create a project, register an MCP, upload a skill):
   * when a pure list is empty, or the next step is on another page, do not force a button; that only dilutes its effect.
   */
  action?: { label: string; onClick: () => void };
  className?: string;
}

export function SectionEmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: SectionEmptyStateProps) {
  return (
    <div
      // role="status" (polite live region): when filtering empties the list, or the first data arrives,
      // screen readers announce the change; without it users can only stare at blank space guessing "not loaded, or really nothing?"
      role="status"
      className={cn('flex flex-col items-center justify-center px-4 py-10 text-center', className)}
    >
      {Icon ? (
        <span
          className="mb-3 flex size-11 shrink-0 items-center justify-center rounded-full bg-status-info/15"
          aria-hidden="true"
        >
          <Icon className="h-5 w-5 text-status-info" />
        </span>
      ) : null}

      <p className="text-sm font-medium text-card-foreground">{title}</p>

      {description ? (
        <p className="mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">{description}</p>
      ) : null}

      {action ? (
        <Button size="sm" className="mt-4" onClick={action.onClick}>
          {action.label}
        </Button>
      ) : null}
    </div>
  );
}
