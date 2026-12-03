import { $t } from '@/lib/i18n';
/**
 * Artifact three-state model (PRD F1.3 / §7.2).
 *
 * 状态机：draft → pending_review → released（released 可被撤销生成新记录）。
 * M1 数据面：上游任务归一化状态（pending/delegated/in-progress/completed/
 * revision/blocked，PRD §7.2 引用前端口径）+ result_status。放行记录载体
 * （com.agentteams.release 房间状态事件）由 M2 F3.3 落地，M1 的 released
 * 判定只能依据任务完成态 → 带降级说明，UI 徽标 tooltip 透明呈现。
 */

export type ArtifactState = 'draft' | 'pending_review' | 'released';

export interface ArtifactStateInfo {
  state: ArtifactState;
  /** 降级/依据说明：非空时 UI 必须展示（PRD §7.4 降级可见）。 */
  note?: string;
}

interface ReleaseRecordLike {
  action: 'release' | 'revoke';
  actor: string;
  ts: number;
  task_id?: string;
}

/** 上游 result_status（Outcome 口径）里代表"要返工"的取值。 */
const REWORK_OUTCOMES = new Set(['REVISION_NEEDED', 'BLOCKED']);

const COMPLETE_TASK_STATUSES = new Set(['completed', 'success', 'done']);

/**
 * 从任务状态推导其交付物的工件态。
 *
 * @param releases 该空间（或该任务）的放行记录历史（升序；来自
 *   `com.agentteams.release` 房间状态事件）。有记录时以最新为准 ——
 *   release → released（人工放行，事实源充分，无降级说明）；
 *   revoke → 回 draft（附撤销说明）。历史不覆盖，撤销生成新记录。
 * @param taskId 当前任务 id：过滤任务级记录；项目级记录（无 task_id）
 *   对所有任务生效。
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
