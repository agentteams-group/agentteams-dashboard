export interface WorkflowItem {
  id?: string;
  name?: string;
  title?: string;
  status?: string;
  /** Responsible agent (relay card F1.2: node.assignee / task.assigned_to). */
  assignedTo?: string;
  /** Display names of upstream dependencies (relay card F1.2: derived back from edges, serial chain visualization). */
  dependsOn?: string[];
  /** Task summary (relay card F1.2: tasks_detail.summary, shown when the sub-item is expanded). */
  summary?: string;
  /** Deliverable count (relay card F1.3: aligned with tasks_detail.deliverables, artifact state shown in the expanded area). */
  deliverableCount?: number;
  /** Result file path (F1.3: direct link to the output in the expanded area). */
  resultPath?: string;
  [key: string]: unknown;
}

export interface WorkflowPayload {
  title?: string;
  name?: string;
  status?: string;
  runId?: string;
  run_id?: string;
  subagents?: WorkflowItem[];
  steps?: WorkflowItem[];
  [key: string]: unknown;
}

export function isWorkflowPayload(value: unknown): value is WorkflowPayload {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
