import { useCallback, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient, useQueries } from '@tanstack/react-query';
import {
  listProjects,
  getProjectWorkflow,
  pauseProject,
  resumeProject,
  replanProject,
  cancelMainTask,
  cancelProjectTask,
  type ProjectSummary,
  type WorkflowResponse,
} from '@/lib/agentteams-projects-api';
import { apiUrl, requestJson } from '@/lib/api-base';
import { ApiError } from '@/lib/api-error';
import type { BoardProject, BoardTask, TaskStatus } from '@/hooks/use-task-board';

/** Sortable timestamp for an API project. The current controller
 * `ListProjects` (projectSummary) returns NO timestamps (source-verified:
 * the struct carries project_id/title/status/plan_type/team_id/mode only);
 * `created_at`/`updated_at` are declared optional on ProjectSummary and light
 * up automatically once the controller adds them (its lifecycle write API
 * already persists `updated_at` into meta.json). Fallback chain — same
 * semantics as the plugin's projectActivityTs:
 *   updated_at ?? created_at ?? date embedded in project_id (YYYYMMDD) ?? 0.
 * Callers park 0-timestamp entries at the bottom (name-order fallback), so
 * "时间 新→旧" degrades honestly instead of silently sorting by name while
 * claiming to sort by time. */
function projectActivityTs(p: ProjectSummary): number {
  const raw = p.updated_at ?? p.created_at;
  let best = 0;
  if (typeof raw === 'string') best = Date.parse(raw) || 0;
  else if (typeof raw === 'number') best = raw;
  const m = String(p.project_id || '').match(/(20\d{6})/);
  if (m) {
    const approx = new Date(
      Number(m[1].slice(0, 4)),
      Number(m[1].slice(4, 6)) - 1,
      Number(m[1].slice(6, 8)),
    ).getTime();
    if (approx > best) best = approx;
  }
  return best;
}

/**
 * Fetch the AgentTeams project list through the dashboard proxy
 * (`GET /api/agentteams/projects`). The full ProjectListResponse is
 * returned so callers can distinguish a real empty list from a degraded
 * controller (`degraded` / `degradedReason` / `error`).
 */
export function useProjects(enabled = true) {
  return useQuery({
    queryKey: ['agentteams-projects'],
    queryFn: () => listProjects(),
    enabled,
    refetchInterval: 5000,
    retry: 1,
    placeholderData: (previousData) => previousData,
    // Don't take the whole overview / task board down with the section
    // error boundary when a controller hiccup 500s the list endpoint; let
    // useApiTaskBoard's `degraded` fallback (D5) take over instead.
    throwOnError: false,
  });
}

/**
 * Fetch one project's workflow graph (with task detail) through the
 * dashboard proxy (`GET /api/agentteams/projects/{id}/workflow?includeTasks=true`).
 * Disabled until a project id is selected.
 */
export function useProjectWorkflow(projectId: string | null, teamId?: string) {
  return useQuery({
    queryKey: ['agentteams-project-workflow', teamId ?? 'any', projectId ?? 'none'],
    queryFn: () =>
      getProjectWorkflow(projectId as string, {
        includeTasks: true,
        teamId,
      }),
    enabled: !!projectId,
    // Keep the detail fresh while a project is selected — mutations elsewhere
    // (e.g. an agent completing tasks) would otherwise never show up without
    // a manual refresh.
    refetchInterval: 5000,
    retry: 1,
    // Same defensive contract as useProjects: a single detail-fetch failure
    // (404 on a deleted project, 500 on a controller hiccup) used to trip
    // the section error boundary and wipe the project view entirely. Drop
    // the failure to the query state so callers can show a "数据加载失败"
    // badge instead of the "模块遇到了问题" card.
    throwOnError: false,
  });
}

/** Shared cache invalidation for project write mutations (#1172): after a
 * pause/resume/replan the controller returns the refreshed workflow, but we
 * invalidate the queries anyway so list + detail re-sync with the new
 * status (the mutation's onSuccess also updates the detail cache directly). */
function invalidateProjectQueries(
  queryClient: ReturnType<typeof useQueryClient>,
  projectId: string,
  teamId?: string,
) {
  const detailKey = ['agentteams-project-workflow', teamId ?? 'any', projectId];
  queryClient.invalidateQueries({ queryKey: detailKey });
  queryClient.invalidateQueries({ queryKey: ['agentteams-projects'] });
}

/** Pause the currently selected project, then refresh list + detail. */
export function usePauseProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (args: { projectId: string; teamId?: string; reason?: string }) =>
      pauseProject(args.projectId, { reason: args.reason, teamId: args.teamId }),
    // Cache keys must match the subscription keys, which are built from the
    // REQUEST-time teamId (`teamId ?? 'any'`). Using the response's team_id
    // here writes a key nobody subscribes to when the request had no teamId
    // but the controller returns one (panel would lag up to refetchInterval).
    onSuccess: (workflow, args) => {
      queryClient.setQueryData(
        ['agentteams-project-workflow', args.teamId ?? 'any', args.projectId],
        workflow,
      );
      invalidateProjectQueries(queryClient, args.projectId, args.teamId);
    },
  });
}

/** Resume a paused project, then refresh list + detail. */
export function useResumeProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (args: { projectId: string; teamId?: string }) =>
      resumeProject(args.projectId, { teamId: args.teamId }),
    onSuccess: (workflow, args) => {
      queryClient.setQueryData(
        ['agentteams-project-workflow', args.teamId ?? 'any', args.projectId],
        workflow,
      );
      invalidateProjectQueries(queryClient, args.projectId, args.teamId);
    },
  });
}

/** Replace a DAG project's plan (JSON tasks payload from the replan dialog),
 * then refresh list + detail. */
export function useReplanProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (args: { projectId: string; teamId?: string; tasks: unknown[] }) =>
      replanProject(args.projectId, args.tasks, { teamId: args.teamId }),
    onSuccess: (workflow, args) => {
      queryClient.setQueryData(
        ['agentteams-project-workflow', args.teamId ?? 'any', args.projectId],
        workflow,
      );
      invalidateProjectQueries(queryClient, args.projectId, args.teamId);
    },
  });
}

export type TaskCancellationTarget =
  | { taskId: string; teamId?: string }
  | { projectId: string; taskIds: string[]; teamId?: string };

export function useCancelTask(target: TaskCancellationTarget) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (reason: string) => {
      if (!('projectId' in target)) return cancelMainTask(target.taskId, reason, target.teamId);

      const team = target.teamId ? `?team=${encodeURIComponent(target.teamId)}` : '';
      // Project executions share the same workflow revision, so cancel them in order.
      for (const taskId of target.taskIds) {
        const meta = await requestJson<{ submission_id?: string }>(
          apiUrl(`/api/agentteams/tasks/${encodeURIComponent(taskId)}/meta${team}`),
        );
        await cancelProjectTask(target.projectId, taskId, { reason, teamId: target.teamId, submissionId: meta.submission_id });
      }
      return { projection: 'applied' as const };
    },
    onSettled: () => {
      if ('projectId' in target) invalidateProjectQueries(queryClient, target.projectId, target.teamId);
      else void queryClient.invalidateQueries({ queryKey: ['agentteams-project-workflow'] });
      void queryClient.invalidateQueries({ queryKey: ['agentteams-task-index'] });
      void queryClient.invalidateQueries({ queryKey: ['team-tasks'] });
      for (const taskId of 'projectId' in target ? target.taskIds : [target.taskId]) {
        void queryClient.invalidateQueries({ queryKey: ['task-detail', taskId] });
      }
    },
  });
}

// ----- Task board primary source (D5): Controller API over MinIO -----

/** Workflow node status → board TaskStatus. Mirrors the controller's
 * normalizeTaskStatus: revision keeps its own board column (需修订) so the
 * board and the projects section render the same task identically. */
function workflowStatusToTaskStatus(status?: string): TaskStatus {
  switch (status) {
    case 'pending':
    case 'planned':
    case '':
      return 'pending';
    case 'delegated':
    case 'assigned':
      return 'assigned';
    case 'in-progress':
    case 'in_progress':
      return 'in_progress';
    case 'submitted':
      return 'submitted';
    case 'revision':
      return 'revision';
    case 'completed':
      return 'completed';
    case 'failed':
    case 'error':
      return 'failed';
    case 'cancelled':
    case 'canceled':
      return 'cancelled';
    case 'blocked':
      return 'blocked';
    case 'paused':
      return 'paused';
    default:
      return 'unknown';
  }
}

function resultStatusToOutcome(resultStatus?: string): BoardTask['outcome'] {
  switch (resultStatus) {
    case 'SUCCESS':
      return 'SUCCESS';
    case 'SUCCESS_WITH_NOTES':
      return 'SUCCESS_WITH_NOTES';
    case 'REVISION_NEEDED':
      return 'REVISION_NEEDED';
    case 'BLOCKED':
      return 'BLOCKED';
    default:
      return null;
  }
}

/** Map the Controller projects + workflows to the task-board shapes so the
 * existing board UI renders from the API primary source (D5). Dependencies
 * are rebuilt from workflow edges (edge source → target means target depends
 * on source) — this is also the D8 data-source upgrade for the DAG view. */
export function workflowToBoard(
  projects: ProjectSummary[],
  workflows: Map<string, WorkflowResponse>,
): { tasks: BoardTask[]; projects: BoardProject[] } {
  const boardTasks: BoardTask[] = [];
  const boardProjects: BoardProject[] = [];

  for (const proj of projects) {
    const wf = workflows.get(proj.project_id);
    boardProjects.push({
      runId: proj.project_id,
      name: proj.title,
      status: proj.status,
      roomId: wf?.source_room_id ?? '',
      // Team scoping for the workflow detail panel: keeps useProjectWorkflow's
      // queryKey ('any' fallback) identical to useApiTaskBoard's list query.
      teamId: proj.team_id,
      leader: wf?.requester || undefined,
      workers: [],
      phases: [], // plan.md phases are MinIO-only; the API board renders tasks directly
      // 9/17 round-7 fix: the board's time sort read this and always got 0 →
      // "时间 新→旧" silently degenerated to name order. Derive a real
      // activity timestamp (controller fields when present, else project_id
      // date) so the sort is truthful.
      createdAt: projectActivityTs(proj),
      completedAt: undefined,
      source: 'api',
    });
    if (!wf) continue;

    // Dependencies: edge source -> target means target depends on source.
    const dependsOf = new Map<string, string[]>();
    for (const edge of wf.edges) {
      const list = dependsOf.get(edge.target) ?? [];
      list.push(edge.source);
      dependsOf.set(edge.target, list);
    }

    // Per-task detail (result_status → outcome) when includeTasks was fetched.
    const detailByTask = new Map(
      (wf.tasks_detail ?? []).map((t) => [t.task_id, t]),
    );

    for (const node of wf.nodes) {
      const detail = detailByTask.get(node.id);
      boardTasks.push({
        runId: node.id,
        parentTaskId: node.parent_task_id || detail?.parent_task_id || undefined,
        title: node.name || node.id,
        // Worker metadata remains submitted after Leader acceptance.
        status: workflowStatusToTaskStatus(node.status === 'completed' ? node.status : detail?.status ?? node.status),
        assignedTo: node.assignee ?? '',
        projectId: proj.project_id,
        teamId: proj.team_id,
        roomId: (detail?.source_room_id ?? wf.source_room_id ?? '').replace(/^room:/, ''),
        executionRoomId: detail?.room_id?.replace(/^room:/, ''),
        dependsOn: dependsOf.get(node.id) ?? [],
        createdAt: 0,
        // The workflow API does not expose per-task timestamps; completedAt
        // stays unset until the controller schema adds one.
        completedAt: undefined,
        outcome: resultStatusToOutcome(detail?.result_status),
        spec: detail?.summary || undefined,
        source: 'api',
      });
    }
  }

  return { tasks: boardTasks, projects: boardProjects };
}

/** Legacy projects store only execution nodes. Use the project as their board root. */
export function groupLegacyProjectTasks(tasks: BoardTask[], projects: BoardProject[]): BoardTask[] {
  const grouped = [...tasks];
  for (const project of projects) {
    const children = tasks.filter(task => task.projectId === project.runId && task.teamId === project.teamId);
    if (!children.length || children.some(task => task.kind === 'main' || task.parentTaskId || task.runId === project.runId)) continue;
    const rooms = new Set(children.map(task => task.executionRoomId).filter(Boolean));
    const status: TaskStatus = project.status === 'completed' ? 'completed'
      : project.status === 'paused' ? 'blocked'
      : project.status === 'active' ? 'in_progress'
      : project.status === 'planning' ? 'pending' : 'unknown';
    grouped.push({
      runId: project.runId,
      kind: 'project-summary',
      title: project.name,
      assignedTo: project.leader ?? '',
      projectId: project.runId,
      teamId: project.teamId,
      status,
      roomId: project.roomId,
      executionRoomId: rooms.size === 1 ? children.find(task => task.executionRoomId)?.executionRoomId : undefined,
      dependsOn: [],
      createdAt: project.createdAt,
      completedAt: project.completedAt,
      outcome: null,
      source: project.source,
    });
    for (const child of children) {
      grouped[tasks.indexOf(child)] = { ...child, parentTaskId: project.runId };
    }
  }
  return grouped;
}

export interface IndexedTask {
  execution_issue?: BoardTask['executionIssue'];
  persist?: { state?: string };
  task_id: string;
  main_task_id?: string;
  parent_task_id?: string;
  project_id?: string;
  team_id?: string;
  title: string;
  assigned_to?: string;
  status: string;
  depends_on?: string[];
  room_id?: string;
  source_room_id?: string;
  created_at?: string;
}

/** Main Task records override their legacy Project aggregation, with no fake Project. */
export function mergeMainTaskIndex(tasks: BoardTask[], index: IndexedTask[]): BoardTask[] {
  const merged = new Map(tasks.map(task => [`${task.teamId ?? ''}/${task.runId}`, task]));
  for (const task of index) {
    if (!task.main_task_id) continue;
    merged.set(`${task.team_id ?? ''}/${task.task_id}`, {
      runId: task.task_id,
      executionIssue: task.execution_issue,
      kind: task.main_task_id === task.task_id ? 'main' : undefined,
      parentTaskId: task.parent_task_id || (task.main_task_id !== task.task_id ? task.main_task_id : undefined),
      projectId: task.project_id || undefined,
      teamId: task.team_id,
      title: task.title || task.task_id,
      assignedTo: task.assigned_to ?? '',
      status: workflowStatusToTaskStatus(task.status),
      pauseReason: task.status === 'paused' ? task.persist?.state : undefined,
      dependsOn: task.depends_on ?? [],
      roomId: (task.source_room_id ?? '').replace(/^room:/, ''),
      executionRoomId: task.room_id?.replace(/^room:/, ''),
      createdAt: Date.parse(task.created_at ?? '') || 0,
      outcome: null,
      source: 'api',
    });
  }
  return [...merged.values()];
}

export function useTaskIndex({ enabled = true, refetchInterval = 5000 }: { enabled?: boolean; refetchInterval?: number | false } = {}) {
  return useQuery({
    queryKey: ['agentteams-task-index'],
    queryFn: () => requestJson<{ tasks: IndexedTask[] }>(apiUrl('/api/agentteams/tasks')),
    enabled,
    refetchInterval,
    retry: 1,
    throwOnError: false,
  });
}

/** Primary task-board source: Controller projects + per-project workflow
 * (cap 20), mapped to the board shapes. Falls back to the MinIO board when
 * the API is degraded (list 404 = not deployed / 500 = controller error). */
export function useApiTaskBoard() {
  const listQuery = useProjects();
  const taskIndex = useTaskIndex();
  const queryClient = useQueryClient();

  const projects = useMemo(
    () => (listQuery.data?.projects ?? []).slice(0, 20),
    [listQuery.data?.projects],
  );

  // Degraded = list endpoint responded with a degraded payload (404 API not
  // deployed / 500 controller error) OR the request failed entirely (network
  // / proxy down). In both cases the caller falls back to the MinIO board —
  // otherwise the board would render blank on a proxy outage.
  const taskIndexUnavailable = taskIndex.isError && !(taskIndex.error instanceof ApiError && taskIndex.error.status === 404);
  const degraded = listQuery.data?.degraded === true || listQuery.isError === true || taskIndexUnavailable;

  const workflowQueries = useQueries({
    queries: projects.map((p) => ({
      queryKey: ['agentteams-project-workflow', p.team_id ?? 'any', p.project_id],
      queryFn: () =>
        getProjectWorkflow(p.project_id, { includeTasks: true, teamId: p.team_id }),
      enabled: !degraded,
      retry: 1,
      staleTime: 5000,
      refetchInterval: 5000,
      // Per-project workflow fetches failing (one stale runId, one
      // proxy hiccup, …) used to bubble up through useQueries and trip
      // the section error boundary — the whole overview / task board
      // would render the "module error" card and the operator would lose
      // every other section too. Drop the failure on the floor here; the
      // workflowToBoard mapper already skips projects with no workflow
      // payload, so the board just shows one fewer project instead of
      // crashing.
      throwOnError: false,
    })),
  });

  // Pure mapping, recomputed per render: <20 projects / ~100 tasks makes
  // this O(n) trivially cheap, and avoiding memo dependencies on the
  // useQueries results array (whose reference stability is not guaranteed)
  // removes a whole class of stale-memo bugs.
  const workflows = new Map<string, WorkflowResponse>();
  workflowQueries.forEach((q, i) => {
    if (q.data && projects[i]) workflows.set(projects[i].project_id, q.data);
  });
  const board = workflowToBoard(projects, workflows);
  board.tasks = groupLegacyProjectTasks(mergeMainTaskIndex(board.tasks, taskIndex.data?.tasks ?? []), board.projects);

  // Refresh must re-pull the per-project workflows too — the list query
  // alone would leave stale workflow data behind (staleTime 5s).
  // Stable identity: re-creating the refetch arrow on every render made
  // the consumer's useMemo chain re-evaluate every parent re-render,
  // which combined with the render-time setState in the dashboard shell
  // pushed React 19 past its max-update-depth.
  const refetch = useCallback(() => {
    void queryClient.invalidateQueries({
      queryKey: ['agentteams-project-workflow'],
    });
    void listQuery.refetch();
    void taskIndex.refetch();
  }, [queryClient, listQuery, taskIndex]);

  // Memoize the consumer-facing object so a parent re-render with the
  // same source data returns the same reference (OverviewSection
  // consumes this and passes pieces into useMemos downstream).
  return useMemo(
    () => ({
      ...board,
      degraded,
      degradedReason: listQuery.data?.degradedReason,
      isLoading: listQuery.isLoading || taskIndex.isLoading,
      isRefetching: listQuery.isRefetching || taskIndex.isRefetching,
      refetch,
    }),
    // `board` is a pure projection of `projects` and `workflowQueries`;
    // depending on them keeps the memo stable across renders where neither
    // changed.
    [board, degraded, listQuery.data?.degradedReason, listQuery.isLoading, listQuery.isRefetching, taskIndex.isLoading, taskIndex.isRefetching, refetch]
  );
}
