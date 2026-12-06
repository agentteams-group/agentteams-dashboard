/**
 * Live refresh for chat workflow cards (round 11, install-verification feedback 9/18 "chat workflow cards need live refresh").
 *
 * Background (confirmed along the data chain):
 *   · workerflow card (payload.type === 'workerflow', runId=run-xxxx) = subagent
 *     fan-out; at runtime the same Matrix event is edited version by version via m.replace: the chat message pipeline
 *     (formatMatrixEvents / mergeTimelineEvents) already aggregates m.replace → the body is already live.
 *   · project workflow card (runId=project id) = a one-time published snapshot: task progress happens only on the
 *     controller side (/api/v1/projects/{id}/workflow), nobody edits the card again → forever stale.
 *
 * This module = authoritative overlay: maps the controller project workflow (same data source as the task board,
 * useProjectWorkflow's getProjectWorkflow) to the card display model, polling every 15s.
 * runId is not a project (404/409/400) → stop probing, card permanently falls back to the snapshot (no UI noise).
 */

import { ApiError } from '@/lib/api-error';
import type { WorkflowResponse } from '@/lib/agentteams-projects-api';
import type { WorkflowItem } from '@/lib/a2ui/workflow';

export interface ChatWorkflowLive {
  status?: string;
  title?: string;
  /** Project id (relay card F1.2: for jumping to the project detail in the task center). */
  projectId?: string;
  /** Project source room (F3.3: release control needs a room state event carrier). */
  sourceRoomId?: string;
  steps: WorkflowItem[];
  subagents: WorkflowItem[];
}

/** WorkflowResponse → card overlay. steps = workflow nodes (status already normalized,
 * same basis as the task board); each step carries assignedTo (node.assignee),
 * dependsOn (upstream display names inferred from edges, serial-chain semantics), summary (tasks_detail
 * aligned by task_id); workers = deduped tasks_detail.assigned_to (stable order).
 * Always returns (status is a required field): projects without a DAG such as planning = pure status overlay,
 * and the card falls back to the snapshot field by field for empty steps/subagents. Only an unsuccessful query (including 404 stop) falls back to the snapshot. */
export function workflowLiveFromProject(wf: WorkflowResponse): ChatWorkflowLive {
  const nodes = wf.nodes ?? [];
  // id → display name: dependency edges store node ids; names are more readable when rendered.
  const nameById = new Map(nodes.map((n) => [n.id, n.name] as const));
  // node id → list of upstream display names (deduped in edges order → serial chain / parallel siblings distinguishable).
  const depsByNodeId = new Map<string, string[]>();
  for (const e of wf.edges ?? []) {
    const list = depsByNodeId.get(e.target) ?? [];
    const upstream = nameById.get(e.source) ?? e.source;
    if (!list.includes(upstream)) list.push(upstream);
    depsByNodeId.set(e.target, list);
  }
  // Task summaries/artifacts aligned by task_id === node.id (unmatched nodes are silently omitted).
  const summaryByTaskId = new Map<string, string>();
  const deliverableCountByTaskId = new Map<string, number>();
  const resultPathByTaskId = new Map<string, string>();
  for (const t of wf.tasks_detail ?? []) {
    const s = String(t.summary ?? '').trim();
    if (s) summaryByTaskId.set(t.task_id, s);
    const deliverables = Array.isArray(t.deliverables)
      ? t.deliverables.filter((d): d is string => typeof d === 'string')
      : [];
    if (deliverables.length > 0) deliverableCountByTaskId.set(t.task_id, deliverables.length);
    if (t.result_path) resultPathByTaskId.set(t.task_id, t.result_path);
  }
  const steps: WorkflowItem[] = nodes.map((n) => {
    const dependsOn = depsByNodeId.get(n.id);
    const summary = summaryByTaskId.get(n.id);
    const deliverableCount = deliverableCountByTaskId.get(n.id);
    const resultPath = resultPathByTaskId.get(n.id);
    return {
      id: n.id,
      name: n.name,
      status: n.status,
      ...(n.assignee ? { assignedTo: n.assignee } : {}),
      ...(dependsOn ? { dependsOn } : {}),
      ...(summary ? { summary } : {}),
      ...(deliverableCount ? { deliverableCount } : {}),
      ...(resultPath ? { resultPath } : {}),
    };
  });
  const seen = new Set<string>();
  const subagents: WorkflowItem[] = [];
  for (const t of wf.tasks_detail ?? []) {
    const a = String(t.assigned_to ?? '').trim();
    if (!a || seen.has(a)) continue;
    seen.add(a);
    subagents.push({ id: a, name: a });
  }
  return {
    status: wf.status,
    title: wf.title,
    projectId: wf.project_id,
    ...(wf.source_room_id ? { sourceRoomId: wf.source_room_id } : {}),
    steps,
    subagents,
  };
}

/** runId is not a project (404 no such project / 409 cross-team ambiguity / 400 invalid id) → stop probing.
 * 5xx / network errors = transient → keep polling (the caller decides refetchInterval from this). */
export function isProjectMiss(err: unknown): boolean {
  return (
    err instanceof ApiError && (err.status === 404 || err.status === 409 || err.status === 400)
  );
}
