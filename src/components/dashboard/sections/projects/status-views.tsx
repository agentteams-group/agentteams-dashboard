'use client';

import { Badge } from '@/components/ui/badge';
import { CircleAlert } from 'lucide-react';
import { PROJECT_STATUS_COLOR } from '@/lib/status-colors';
import { PROJECT_STATUS_LABEL } from './workflow-config';
import type { ProjectStatus } from '@/lib/agentteams-projects-api';
import { $t } from '@/lib/i18n';

export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  return (
    <Badge className={`text-xs gap-1 border ${PROJECT_STATUS_COLOR[status] ?? PROJECT_STATUS_COLOR.unknown}`}>
      {PROJECT_STATUS_LABEL[status] ?? status}
    </Badge>
  );
}

// ----- Degraded banner (consumes degradedReason from the proxy) -----

export function DegradedBanner({
  degraded,
  degradedReason,
  error,
}: {
  degraded?: boolean;
  degradedReason?: 'api-not-deployed' | 'controller-error';
  error?: string;
}) {
  if (!degraded) return null;
  const message =
    degradedReason === 'controller-error'
      ? $t('components.dashboard.sections.projects.status-views.DegradedBanner.1')
      : $t('components.dashboard.sections.projects.status-views.DegradedBanner.2');
  return (
    <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-700 dark:text-amber-400 flex items-start gap-2">
      <CircleAlert className="h-4 w-4 mt-0.5 shrink-0" />
      <div>
        <p className="font-medium">{$t('components.dashboard.sections.projects.status-views.DegradedBanner.3')}</p>
        <p className="text-xs opacity-80">{message}</p>
        {error && <p className="text-xs opacity-60 mt-1 font-mono">{error}</p>}
      </div>
    </div>
  );
}
