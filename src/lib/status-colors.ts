// Shared status/outcome badge palettes (UI-01): single source for the
// project views so projects-section and tasks-section cannot drift.
//
// Single color track (plan v3 A-1/A-2): only semantic status token names are written here, no concrete colors.
// The six tokens (--status-running/-waiting/-blocked/-done/-failed/-info) are each defined once in
// :root, .dark and .high-contrast of `src/app/globals.css`, so all three themes
// match automatically and the high-contrast theme is no longer bypassed by hardcoded `dark:` branches in components.
//
// This file must stay pure data (no hooks): server components import it, and Next does not allow
// React hooks on that chain. For real colors (charts / canvas) use `@/hooks/use-status-colors`.
import type { ProjectStatus } from '@/lib/agentteams-projects-api';
import type { BoardTask } from '@/hooks/use-task-board';
import { statusBadgeClass } from '@/lib/status-tokens';

export const PROJECT_STATUS_COLOR: Record<ProjectStatus, string> = {
  planning: statusBadgeClass('info'),
  active: statusBadgeClass('running'),
  paused: statusBadgeClass('waiting'),
  completed: statusBadgeClass('done'),
  // Unknown statuses get no color, just neutral: they are none of the six semantics.
  unknown: 'bg-muted text-muted-foreground border-border',
};

export const OUTCOME_COLOR: Record<NonNullable<BoardTask['outcome']>, string> = {
  SUCCESS: statusBadgeClass('done'),
  SUCCESS_WITH_NOTES: statusBadgeClass('info'),
  REVISION_NEEDED: statusBadgeClass('waiting'),
  BLOCKED: statusBadgeClass('blocked'),
};
