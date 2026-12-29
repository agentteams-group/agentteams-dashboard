import type { IndexedTask } from '@/hooks/use-projects';
import { ApiError, NetworkError } from '@/lib/api-error';
import { apiUrl, extractErrorDetail, requestJson } from './api-base';

export type ProjectStatus = 'planning' | 'active' | 'paused' | 'completed' | 'unknown';

export type WorkflowNodeStatus =
  | 'pending'
  | 'delegated'
  | 'in-progress'
  | 'completed'
  | 'revision'
  | 'blocked';

export interface ProjectSummary {
  project_id: string;
  title: string;
  status: ProjectStatus;
  plan_type?: 'dag' | 'loop';
  team_id?: string;
  mode?: 'project' | 'quick';
  /** 排序用时间戳。注意：当前 controller 的 ListProjects projectSummary
   *  并不返回这两个字段（源码实锤：struct 仅 6 字段）——controller 侧
   *  projectMeta 已有 updated_at（lifecycle 写 API 落盘），补进
   *  projectSummary 后即自动生效。缺省条目由各排序处垫底退化为名称序。 */
  created_at?: string | number;
  updated_at?: string | number;
  rows?: IndexedTask[];
}

export interface WorkflowNode {
  id: string;
  parent_task_id?: string;
  name: string;
  status: WorkflowNodeStatus;
  assignee?: string;
}

export interface WorkflowEdge {
  source: string;
  target: string;
  conditional?: boolean;
}

/** Mirrors workflowInterrupt + interruptActionRequest + interruptConfig.
 * A paused project surfaces as an interrupt with action_request
 * { action: 'resume', args: { project_id } } and config.allow_accept=true,
 * so a dashboard can render a "Resume" button directly. */
export interface WorkflowInterrupt {
  id: string;
  value: string;
  action_request?: InterruptActionRequest;
  config?: InterruptConfig;
  description?: string;
}

export interface InterruptActionRequest {
  action: string;
  args?: Record<string, unknown>;
}

export interface InterruptConfig {
  allow_ignore: boolean;
  allow_respond: boolean;
  allow_edit: boolean;
  allow_accept: boolean;
}

export interface WorkflowValues {
  project_id: string;
  title: string;
  status: ProjectStatus;
  plan_type?: 'dag' | 'loop';
  team_id?: string;
  mode?: 'project' | 'quick';
  /** Task counts per normalized status, e.g. { "pending": 2, "delegated": 1 }. */
  task_count?: Record<string, number>;
}

/** Mirrors loopMeta (project_handler.go). */
export interface WorkflowLoop {
  goal?: string;
  stop_condition?: string;
  iteration_template?: string;
  current_iteration?: number;
  max_iterations?: number;
  status?: string;
  /** Additive pause gate (#1402/#1431). Non-empty while any source ("user"
   * or "project") holds the loop paused; the worker-side dispatcher reads
   * this exact key. Absent on old Controllers. */
  pause_sources?: string[];
  tasks?: WorkflowLoopTask[];
  history?: unknown[];
}

/** Mirrors projectTaskMeta (the loop's executable graph). */
export interface WorkflowLoopTask {
  task_id: string;
  title: string;
  assigned_to?: string;
  depends_on?: string[];
  status?: string;
}

/** Mirrors taskTransition: one auditable task state change from the task
 *  meta `history` array (written by the TeamHarness transition engine). */
export interface TaskTransition {
  ts: string;
  from?: string;
  to: string;
  action: string;
  actor?: string;
  note?: string;
  seq?: number;
}

/** Mirrors taskDetail, returned when ?includeTasks=true. */
export interface WorkflowTaskDetail {
  task_id: string;
  parent_task_id?: string;
  project_id?: string;
  /** Matrix execution room, distinct from the conversation that requested it. */
  room_id?: string;
  source_room_id?: string;
  status?: string;
  spec_path?: string;
  assigned_to?: string;
  summary?: string;
  result_status?: string;
  deliverables?: unknown[];
  result_path?: string;
  cancel_reason?: string;
  /** 任务状态转换审计轨迹（#1230 巡检契约；旧版 controller 无此字段）。 */
  history?: TaskTransition[];
}

export interface WorkflowResponse {
  project_id: string;
  title: string;
  status: ProjectStatus;
  plan_type?: 'dag' | 'loop';
  team_id?: string;
  mode?: 'project' | 'quick';
  source?: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  next: string[];
  interrupts: WorkflowInterrupt[];
  values?: WorkflowValues;
  loop?: WorkflowLoop;
  requester?: string;
  requester_report?: Record<string, unknown>;
  reply_route?: Record<string, unknown>;
  source_room_id?: string;
  /** Populated only when ?includeTasks=true. */
  tasks_detail?: WorkflowTaskDetail[];
  /** Human-intervention audit fields. */
  updated_by?: string;
  updated_at?: string;
  pause_reason?: string;
}

export interface ProjectListResponse {
  projects: ProjectSummary[];
  total: number;
  /** Set when the controller API is not yet available (degraded empty list). */
  error?: string;
  degraded?: boolean;
  /** Why the list degraded: 'api-not-deployed' (404 — the project API is not
   * deployed yet) vs 'controller-error' (500+ — endpoint exists
   * but failed, e.g. MinIO unreachable). */
  degradedReason?: 'api-not-deployed' | 'controller-error';
}

export async function requestPost<T>(url: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body ?? {}),
      cache: 'no-store',
    });
  } catch {
    throw new NetworkError(url);
  }
  if (!res.ok) {
    const detail = await extractErrorDetail(res, `HTTP ${res.status}`);
    throw new ApiError(`${detail} from ${url}`, res.status, url);
  }
  return (await res.json()) as T;
}

export function cancelMainTask(taskId: string, reason: string, teamId?: string) {
  const team = teamId ? `?team=${encodeURIComponent(teamId)}` : '';
  return requestPost<{ projection: 'applied' | 'pending' }>(
    apiUrl(`/api/agentteams/tasks/${encodeURIComponent(taskId)}/cancel${team}`), { reason },
  );
}

export type SpawnStatus = 'idle' | 'running' | 'done';

/** One spawn subagent session (`spawnInfo`). */
export interface SpawnNode {
  session_id: string;
  name?: string;
  status: SpawnStatus;
  /** RFC3339 last activity (`updated_at`). */
  last_activity?: string;
  /** RFC3339 creation time (`created_at`); absent on legacy workers. */
  created_at?: string;
  /** Parent session id; null/absent on QwenPaw 2.0.1 workers. */
  root_session_id?: string | null;
  /** Spawn tool whitelist (2.1+ only). */
  allowedTools?: string[];
  /** Spawn skill whitelist (2.1+ only). */
  skills?: string[];
  /** Children linked client-side from root_session_id (never sent upstream). */
  children?: SpawnNode[];
}


export async function listTaskRows() {
  const tasks: IndexedTask[] = [];
  let from = 0;
  for (;;) {
    const page = await requestJson<{ tasks: IndexedTask[]; has_more?: boolean; next_from?: number }>(
      apiUrl('/api/agentteams/tasks?from=' + from));
    tasks.push(...page.tasks);
    if (!page.has_more) return { tasks };
    if (typeof page.next_from !== 'number' || !Number.isSafeInteger(page.next_from) || page.next_from <= from) {
      throw new Error('任务分页信息无效');
    }
    from = page.next_from;
  }
}

// The existing graph renderer uses project_id as its grouping key.
export function taskGraph(root: IndexedTask, rows: IndexedTask[]): WorkflowResponse {
  const nodes = rows.map(row => ({
    id: row.task_id, parent_task_id: row.parent_task_id, name: row.title || row.task_id,
    assignee: row.assigned_to, status: row.status as WorkflowNodeStatus,
  }));
  return {
    project_id: root.task_id, team_id: root.team_id, title: root.title, source_room_id: root.source_room_id,
    status: root.status === 'completed' ? 'completed' : root.status === 'paused' ? 'paused' : 'active',
    nodes, edges: rows.flatMap(row => (row.depends_on ?? []).map(source => ({ source, target: row.task_id }))),
    tasks_detail: rows, next: [], interrupts: [],
  };
}

export function groupTasks(tasks: IndexedTask[]) {
  const groups = new Map<string, IndexedTask[]>();
  for (const row of tasks) {
    const key = JSON.stringify([row.team_id, row.main_task_id || row.task_id]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  return [...groups.values()].flatMap(rows => {
    const root = rows.find(row => !row.main_task_id || row.task_id === row.main_task_id);
    return root ? [{ root, rows }] : [];
  });
}

export async function listTaskGroups(): Promise<ProjectListResponse> {
  const projects = groupTasks((await listTaskRows()).tasks).map(({root, rows}) => ({
    project_id: root.task_id, title: root.title, team_id: root.team_id,
    status: taskGraph(root, rows).status, created_at: root.created_at, rows,
  }));
  return { projects, total: projects.length };
}

export async function getTaskGraph(id: string, options: { teamId?: string; includeTasks?: boolean }) {
  const matches = groupTasks((await listTaskRows()).tasks).filter(({root}) =>
    root.task_id === id && (!options.teamId || root.team_id === options.teamId));
  if (matches.length !== 1) throw new ApiError('找不到唯一的任务', 404, id);
  return taskGraph(matches[0].root, matches[0].rows);
}

export function getTaskArtifactUrl(_root: string, id: string, path?: string, team?: string) {
  const query = new URLSearchParams();
  if (team) query.set('team', team);
  if (path) query.set('name', path.split('/').pop() || path);
  return apiUrl('/api/agentteams/tasks/' + encodeURIComponent(id) + '/files?' + query);
}
