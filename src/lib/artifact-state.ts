import { $t } from '@/lib/i18n';
/**
 * Artifact three-state model (PRD F1.3 / §7.2).
 *
 * State machine: draft → pending_review → released (released can be revoked, creating a new record).
 * M1 data plane: normalized upstream task status (pending/delegated/in-progress/completed/
 * revision/blocked, PRD §7.2 references the frontend basis) + result_status. The release record carrier
 * (com.agentteams.release room state event) lands in M2 F3.3; M1's released
 * determination can only rely on task completion → includes a degradation note, shown transparently in the UI badge tooltip.
 */

export type ArtifactState = 'draft' | 'pending_review' | 'released';

export interface ArtifactStateInfo {
  state: ArtifactState;
  /** Degradation/basis note: when non-empty the UI must show it (PRD §7.4 visible degradation). */
  note?: string;
}

interface ReleaseRecordLike {
  action: 'release' | 'revoke';
  actor: string;
  ts: number;
  task_id?: string;
}

/** Values of upstream result_status (Outcome basis) that mean "needs rework". */
const REWORK_OUTCOMES = new Set(['REVISION_NEEDED', 'BLOCKED']);

const COMPLETE_TASK_STATUSES = new Set(['completed', 'success', 'done']);

/**
 * Derive the artifact state of a task's deliverable from the task status.
 *
 * @param releases release record history for the space (or task) (ascending; from
 *   `com.agentteams.release` room state events). If records exist the latest wins —
 *   release → released (manual release, sufficient source of truth, no degradation note);
 *   revoke → back to draft (with revocation note). History isn't overwritten; revocation creates a new record.
 * @param taskId current task id: filters task-level records; project-level records (no task_id)
 *   apply to all tasks.
 */
export function artifactStateFromTask(
  task: {
    status?: string;
    result_status?: string;
  },
  releases?: ReleaseRecordLike[],
  taskId?: string
): ArtifactStateInfo {
  if (releases && releases.length > 0) {
    const scoped = releases.filter((r) => (taskId ? !r.task_id || r.task_id === taskId : true));
    const latest = scoped[scoped.length - 1];
    if (latest) {
      if (latest.action === 'release') {
        return { state: 'released', note: $t('lib.artifact-state.artifactStateFromTask.1', latest.actor) };
      }
      return { state: 'draft', note: $t('lib.artifact-state.artifactStateFromTask.2', latest.actor) };
    }
  }

  const status = (task.status ?? '').toLowerCase();
  const outcome = (task.result_status ?? '').toUpperCase();

  if (COMPLETE_TASK_STATUSES.has(status) && !REWORK_OUTCOMES.has(outcome)) {
    return {
      state: 'released',
      note: $t('lib.artifact-state.artifactStateFromTask.3'),
    };
  }
  if (REWORK_OUTCOMES.has(outcome)) {
    return { state: 'draft', note: $t('lib.artifact-state.artifactStateFromTask.4', outcome) };
  }
  return { state: 'draft' };
}

export const ARTIFACT_STATE_LABELS: Record<ArtifactState, string> = {
  get draft() { return $t('lib.artifact-state.ARTIFACT_STATE_LABELS.1'); },
  get pending_review() { return $t('lib.artifact-state.ARTIFACT_STATE_LABELS.2'); },
  get released() { return $t('lib.artifact-state.ARTIFACT_STATE_LABELS.3'); },
};
