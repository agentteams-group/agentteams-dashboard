'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { getTaskArtifactUrl, type WorkflowTaskDetail } from '@/lib/agentteams-projects-api';
import {
  NODE_STATUS_COLOR,
  NODE_STATUS_LABEL,
  normalizeNodeStatus,
  UNCANCELLABLE_STATUSES,
} from './workflow-config';
import { ArtifactLink } from './artifact-link';
import { MetaEditorEntry } from './meta-editor';
import { ReleaseControls } from './release-controls';
import { TaskCancelAction } from '../task-cancel-action';
import { $t } from '@/lib/i18n';

/** One task's TaskMeta row: status/assignee/result + artifact download
 *  links (result_path + each deliverable, via the artifact proxy). */
export function TaskDetailRow({
  task,
  projectId,
  teamId,
  roomId,
  onMetaSaved,
}: {
  task: WorkflowTaskDetail;
  projectId: string;
  teamId?: string;
  /** Project source room (workflow.source_room_id): when present, release controls are offered. */
  roomId?: string;
  /** meta saved successfully → refresh the workflow (the detail row is provided by the detail panel). */
  onMetaSaved?: () => void;
}) {
  const deliverables = Array.isArray(task.deliverables)
    ? task.deliverables.filter((d): d is string => typeof d === 'string')
    : [];
  const cancellable =
    !!task.status && !UNCANCELLABLE_STATUSES.has(task.status);
  // Task-level inspection (#1230): spec / status transition audit / tracing filter hint — expandable block,
  // all data from tasks_detail with includeTasks (history is written to task meta by the transition engine).
  const [expanded, setExpanded] = useState(false);
  const history = Array.isArray(task.history) ? task.history : [];
  const hasExtra = !!task.spec_path || history.length > 0;
  return (
    <div className="rounded-lg border bg-background/40 p-2 text-xs">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="font-mono text-xs text-muted-foreground">{task.task_id}</span>
        <MetaEditorEntry
          kind="task"
          id={task.task_id}
          title={task.summary ?? task.task_id}
          teamId={teamId}
          onSaved={onMetaSaved}
        />
        {task.status && (
          <Badge className={`text-xs border ${NODE_STATUS_COLOR[normalizeNodeStatus(task.status)]}`}>
            {NODE_STATUS_LABEL[normalizeNodeStatus(task.status)]}
          </Badge>
        )}
        {task.assigned_to && (
          <span className="text-xs text-muted-foreground">{task.assigned_to}</span>
        )}
        {task.result_status && (
          <span className="text-xs text-muted-foreground">{$t('components.dashboard.sections.projects.task-detail.TaskDetailRow.1', task.result_status)}</span>
        )}
        {task.summary && (
          <span className="text-muted-foreground truncate max-w-[300px]" title={task.summary}>
            {task.summary}
          </span>
        )}
        {cancellable && (
          <TaskCancelAction title={task.summary ?? task.task_id} target={{ projectId, taskIds: [task.task_id], teamId }} compact />
        )}
        {hasExtra && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="text-muted-foreground hover:text-foreground transition-colors"
            title={expanded ? $t('components.dashboard.sections.projects.task-detail.TaskDetailRow.2') : $t('components.dashboard.sections.projects.task-detail.TaskDetailRow.3')}
          >
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${expanded ? 'rotate-180' : ''}`} />
          </button>
        )}
      </div>
      {expanded && hasExtra && (
        <div className="pt-1.5 mt-1.5 border-t space-y-1.5">
          {task.spec_path ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground shrink-0">{$t('components.dashboard.sections.projects.task-detail.TaskDetailRow.4')}</span>
              <ArtifactLink
                href={getTaskArtifactUrl(projectId, task.task_id, task.spec_path)}
                label={task.spec_path.split('/').pop() || task.spec_path}
              />
            </div>
          ) : null}
          {history.length > 0 && (
            <div>
              <p className="text-xs text-muted-foreground mb-1">
                {$t('components.dashboard.sections.projects.task-detail.TaskDetailRow.5', history.length)}
              </p>
              <div className="space-y-0.5 max-h-40 overflow-y-auto">
                {[...history].reverse().map((h, i) => (
                  <div key={h.seq ?? i} className="flex gap-1.5 items-baseline font-mono text-xs">
                    <span className="text-muted-foreground shrink-0">
                      {String(h.ts).replace('T', ' ').slice(5, 16)}
                    </span>
                    <span>
                      {h.from || '∅'} → <b>{h.to}</b>
                    </span>
                    <span className="text-muted-foreground shrink-0">{h.action}</span>
                    {h.actor ? (
                      <span className="text-muted-foreground/70 shrink-0">{$t('components.dashboard.sections.projects.task-detail.TaskDetailRow.6', h.actor)}</span>
                    ) : null}
                    {h.note ? (
                      <span
                        className="text-muted-foreground/70 truncate max-w-[220px]"
                        title={h.note}
                      >
                        {h.note}
                      </span>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          )}
          <p className="text-xs font-mono text-muted-foreground/80 break-all">
            {$t('components.dashboard.sections.projects.task-detail.TaskDetailRow.7', projectId, task.task_id)}
          </p>
        </div>
      )}
      {(task.result_path || deliverables.length > 0) && (
        <div className="flex items-center gap-2 flex-wrap pt-1">
          <span className="text-xs text-muted-foreground shrink-0">{$t('components.dashboard.sections.projects.task-detail.TaskDetailRow.8')}</span>
          {/* Artifact tri-state + release control (F1.3/F3.3): with release history the latest record wins,
              otherwise derived from task status (reflected immediately by the 15s source-of-truth polling) */}
          <ReleaseControls
            roomId={roomId}
            projectId={projectId}
            taskId={task.task_id}
            taskStatus={task.status}
            resultStatus={task.result_status}
            compact
          />
          {task.result_path ? (
            <ArtifactLink
              href={getTaskArtifactUrl(projectId, task.task_id)}
              label={$t('components.dashboard.sections.projects.task-detail.TaskDetailRow.9')}
              roomId={roomId}
              assignee={task.assigned_to}
            />
          ) : null}
          {deliverables.map((d) => (
            <ArtifactLink
              key={d}
              href={getTaskArtifactUrl(projectId, task.task_id, d)}
              label={d.split('/').pop() || d}
              roomId={roomId}
              assignee={task.assigned_to}
            />
          ))}
        </div>
      )}
    </div>
  );
}
