'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { artifactStateFromTask } from '@/lib/artifact-state';
import { ArtifactStateBadge } from '@/components/dashboard/sections/projects/artifact-state-badge';
import {
  fetchRoomState,
  latestReleaseForTask,
  parseReleaseRecords,
  sendReleaseRecord,
  type ReleaseRecord,
} from '@/lib/release-record';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useMatrixStore } from '@/lib/matrix-store';
import { $t } from '@/lib/i18n';

interface ReleaseControlsProps {
  roomId?: string;
  projectId: string;
  taskId?: string;
  round?: number;
  /** Normalized task state / acceptance verdict (derives fallback state without release history). */
  taskStatus?: string;
  resultStatus?: string;
  compact?: boolean;
}

/**
 * Release control (PRD F3.3): reads `com.agentteams.release` room state event history,
 * shows current artifact state and release/revoke actions (collaborator and above, Appendix B: observers read-only).
 * Actions write state events via the BFF and record release.* audit; revoke creates a new record rather than overwriting.
 */
export function ReleaseControls({
  roomId,
  projectId,
  taskId,
  round,
  taskStatus,
  resultStatus,
  compact,
}: ReleaseControlsProps) {
  const userLevel = useAgentTeamsStore((s) => s.userLevel);
  const currentUserId = useMatrixStore((s) => s.userId);
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);

  const stateQuery = useQuery({
    queryKey: ['room-release-state', roomId],
    queryFn: () => fetchRoomState(roomId!),
    enabled: Boolean(roomId),
    refetchInterval: 15000,
    staleTime: 5000,
    retry: false,
  });
  const records: ReleaseRecord[] = roomId
    ? parseReleaseRecords(stateQuery.data)
    : [];

  const canAct = Boolean(roomId) && userLevel >= 2;
  const latest = latestReleaseForTask(records, taskId);
  const released = latest?.action === 'release';
  const info = artifactStateFromTask({ status: taskStatus, result_status: resultStatus }, records, taskId);

  const act = async (action: 'release' | 'revoke') => {
    if (!roomId) return;
    setActionError(null);
    try {
      await sendReleaseRecord(roomId, {
        action,
        project_id: projectId,
        ...(taskId ? { task_id: taskId } : {}),
        ...(round ? { round } : {}),
        actor: currentUserId ?? 'unknown',
      });
      await queryClient.invalidateQueries({ queryKey: ['room-release-state', roomId] });
    } catch (err) {
      // Surface the failure: a silent write failure leaves the operator
      // believing the artifact was released while the room state never moved.
      setActionError(err instanceof Error ? err.message : $t('components.dashboard.sections.projects.release-controls.act.1'));
    }
  };

  return (
    <span className="inline-flex items-center gap-1.5 flex-wrap">
      <ArtifactStateBadge info={info} />
      {released && (
        <Badge variant="outline" className="text-xs shrink-0" title={$t('components.dashboard.sections.projects.release-controls.ReleaseControls.1', latest?.actor ?? '')}>
          <CircleCheck className="h-2.5 w-2.5" aria-hidden="true" />
          v{records.filter((r) => r.action === 'release').length}
        </Badge>
      )}
      {canAct && (
        released ? (
          <Button
            variant="ghost"
            size="sm"
            className="h-5 px-1.5 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => void act('revoke')}
            title={$t('components.dashboard.sections.projects.release-controls.ReleaseControls.2')}
          >
            <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
            {$t('components.dashboard.sections.projects.release-controls.ReleaseControls.3')}
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            className="h-5 px-1.5 text-xs"
            onClick={() => void act('release')}
            title={$t('components.dashboard.sections.projects.release-controls.ReleaseControls.4')}
          >
            <CircleCheck className="h-2.5 w-2.5" aria-hidden="true" />
            {$t('components.dashboard.sections.projects.release-controls.ReleaseControls.5')}
          </Button>
        )
      )}
      {actionError && (
        <span role="alert" className="text-xs text-red-600 dark:text-red-400">
          {actionError}
        </span>
      )}
      {!compact && !roomId && info.state === 'released' && (
        <span className="text-xs text-muted-foreground" title={info.note}>
          {$t('components.dashboard.sections.projects.release-controls.ReleaseControls.6')}
        </span>
      )}
    </span>
  );
}
