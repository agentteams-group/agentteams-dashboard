// AgentTeams Projects API client (frontend side).
//
// These types mirror the AgentTeams controller project API:
//
//   GET /api/v1/projects                               -> ProjectListResponse
//   GET /api/v1/projects/{id}/workflow[?includeTasks]  -> WorkflowResponse
//   GET /api/v1/projects/{id}/tasks/{taskId}/artifact  -> binary stream
//   GET /api/v1/projects/{id}/history[?team]           -> ProjectHistoryResponse
//   GET /api/v1/projects/{id}/history/{ts}[?team]      -> raw meta JSON
//
// All requests go through the Next.js proxy routes under
// `/api/agentteams/projects/*` (which add the SA-token bearer and are
// themselves gated by the Higress-session middleware). The workflow
// payload follows the LangGraph-style shape (nodes/edges/next/interrupts/
// values) agreed in the project-workflow design. Field names/types are verified
// against `project_handler.go` (workflowResponse / workflowInterrupt /
// taskDetail / loopMeta structs) and the API doc
// `docs/zh-cn/usage/project-workflow-api.md` — keep in sync when
// the controller schema changes.

import { ApiError, NetworkError } from '@/lib/api-error';
import { apiUrl, extractErrorDetail, requestJson } from './api-base';
import { $t } from '@/lib/i18n';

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
  /** Timestamps for sorting. Note: the current controller's ListProjects projectSummary
   *  does not return these two fields (confirmed in source: the struct has only 6 fields) — on the controller side
   *  projectMeta already has updated_at (persisted by the lifecycle write API); once added to
   *  projectSummary this takes effect automatically. Entries lacking it sink in each sort, degrading to name order. */
  created_at?: string | number;
  updated_at?: string | number;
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
  /** Task state transition audit trail (#1230 inspection contract; old controllers lack this field). */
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

const PROJECTS_URL = `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/api/agentteams/projects`;

// requestJson / extractErrorDetail now live in ./api-base (shared by all
// agentteams clients — projects, workers — since PR #86 review).

/** List projects via the dashboard proxy route.
 *
 * Returns the full ProjectListResponse so callers can distinguish a real
 * empty list from a degraded controller (`degraded: true` + `error`).
 */
export async function listProjects(): Promise<ProjectListResponse> {
  return requestJson<ProjectListResponse>(PROJECTS_URL);
}

/** Fetch a single project workflow graph via the dashboard proxy route.
 * Pass `{ includeTasks: true }` to attach per-task TaskMeta as tasks_detail. */
export async function getProjectWorkflow(
  projectId: string,
  options: { includeTasks?: boolean; teamId?: string } = {},
): Promise<WorkflowResponse> {
  // (team, project_id) identity: the same id may exist under two
  // teams. Pass ?team= to disambiguate; without it the controller returns
  // 409 Conflict. includeTasks and teamId are independent query params.
  const qsParts: string[] = [];
  if (options.includeTasks) qsParts.push('includeTasks=true');
  if (options.teamId) qsParts.push(`team=${encodeURIComponent(options.teamId)}`);
  const qs = qsParts.length ? `?${qsParts.join('&')}` : '';
  return requestJson<WorkflowResponse>(
    `${PROJECTS_URL}/${encodeURIComponent(projectId)}/workflow${qs}`,
  );
}

/** Build the dashboard proxy URL for downloading one task's result artifact.
 *
 * The artifact is a binary stream (controller GET .../artifact, optional
 * ?path= for a specific deliverable); it is not fetched through requestJson —
 * the frontend uses this URL directly, e.g. `<a href={...}>` or window.open.
 * The controller performs the path whitelist + existence checks.
 */
export function getTaskArtifactUrl(
  projectId: string,
  taskId: string,
  path?: string,
): string {
  const base = `${PROJECTS_URL}/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/artifact`;
  return path ? `${base}?path=${encodeURIComponent(path)}` : base;
}

// ----- human intervention write operations -----
//
// Each POST returns the controller's refreshed workflow JSON (200). The
// controller's 409 conflict reasons (already paused / not paused / replan
// preconditions) are surfaced as ApiError with the upstream status so the
// UI can show the exact reason.

async function requestPost<T>(url: string, body: unknown): Promise<T> {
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
    throw new ApiError($t('lib.agentteams-projects-api.requestPost.1', detail, url), res.status, url);
  }
  return (await res.json()) as T;
}

/** Post a project mutation through the dashboard proxy.
 * `teamId` disambiguates (team, project_id) identity. */
function mutationUrl(projectId: string, action: string, teamId?: string): string {
  const base = `${PROJECTS_URL}/${encodeURIComponent(projectId)}/${action}`;
  return teamId ? `${base}?team=${encodeURIComponent(teamId)}` : base;
}

/** Pause an active project (POST .../pause, body { reason }). */
export function pauseProject(
  projectId: string,
  options: { reason?: string; teamId?: string } = {},
): Promise<WorkflowResponse> {
  return requestPost<WorkflowResponse>(
    mutationUrl(projectId, 'pause', options.teamId),
    { reason: options.reason ?? '' },
  );
}

/** Resume a paused project (POST .../resume, empty body). */
export function resumeProject(
  projectId: string,
  options: { teamId?: string } = {},
): Promise<WorkflowResponse> {
  return requestPost<WorkflowResponse>(
    mutationUrl(projectId, 'resume', options.teamId),
    {},
  );
}

/** Replace a DAG project's plan (POST .../replan, body { tasks }).
 * The controller validates the new graph (duplicates / unknown deps /
 * cycles) and normalizes fields; 409 on preconditions (non-dag plan type,
 * not active, tasks executing). */
export function replanProject(
  projectId: string,
  tasks: unknown[],
  options: { teamId?: string } = {},
): Promise<WorkflowResponse> {
  return requestPost<WorkflowResponse>(
    mutationUrl(projectId, 'replan', options.teamId),
    { tasks },
  );
}

/** Cancel a single task in a project (POST .../tasks/{taskId}/cancel).
 * `reason` is required by the controller (400 without it); 409 for terminal
 * tasks, 404 when the task is not part of the project's graph. */
export function cancelProjectTask(
  projectId: string,
  taskId: string,
  options: { reason: string; replacementTaskId?: string; submissionId?: string; teamId?: string },
): Promise<WorkflowResponse> {
  const base = `${PROJECTS_URL}/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/cancel`;
  const url = options.teamId
    ? `${base}?team=${encodeURIComponent(options.teamId)}`
    : base;
  return requestPost<WorkflowResponse>(url, {
    reason: options.reason,
    ...(options.replacementTaskId ? { replacementTaskId: options.replacementTaskId } : {}),
    ...(options.submissionId ? { submissionId: options.submissionId } : {}),
  });
}

export function cancelMainTask(taskId: string, reason: string, teamId?: string) {
  const team = teamId ? `?team=${encodeURIComponent(teamId)}` : '';
  return requestPost<{ projection: 'applied' | 'pending' }>(
    apiUrl(`/api/agentteams/tasks/${encodeURIComponent(taskId)}/cancel${team}`), { reason },
  );
}

// ----- project intervention history -----

export interface ProjectHistorySnapshot {
  /** unixNano filename; string — 19-digit nanoseconds exceed JS safe ints. */
  timestamp: string;
}

export interface ProjectHistoryResponse {
  project_id: string;
  snapshots: ProjectHistorySnapshot[];
}

/**
 * Raw meta.json snapshot returned by GET /projects/{id}/history/{timestamp}.
 * Only the fields the timeline panel renders are typed; the stored meta is
 * otherwise open (the controller persists whatever the workflow had), so
 * consumers must keep defensive reads (null/empty checks).
 */
export interface ProjectHistorySnapshotDetail {
  status?: string;
  title?: string;
  updated_by?: string;
  updated_at?: string;
  pause_reason?: string;
  tasks?: unknown[];
}

/** List a project's intervention timeline (newest first). */
export async function getProjectHistory(
  projectId: string,
  teamId?: string,
  signal?: AbortSignal,
): Promise<ProjectHistoryResponse> {
  const qs = teamId ? `?team=${encodeURIComponent(teamId)}` : '';
  return requestJson<ProjectHistoryResponse>(
    `${PROJECTS_URL}/${encodeURIComponent(projectId)}/history${qs}`,
    signal,
  );
}

/** Fetch one pre-intervention snapshot's raw meta JSON. */
export async function getProjectHistorySnapshot(
  projectId: string,
  timestamp: string,
  teamId?: string,
  signal?: AbortSignal,
): Promise<ProjectHistorySnapshotDetail> {
  const qs = teamId ? `?team=${encodeURIComponent(teamId)}` : '';
  return requestJson<ProjectHistorySnapshotDetail>(
    `${PROJECTS_URL}/${encodeURIComponent(projectId)}/history/${encodeURIComponent(timestamp)}${qs}`,
    signal,
  );
}

// ----- project event stream (task transitions, upstream PR #1233) -----

/**
 * One task state-transition event (controller `projectEvent`).
 * The event stream is the transition engine's history feed: every
 * delegate/ack/submit/report_progress/cancel writes one entry.
 */
export interface ProjectEvent {
  /** ISO timestamp (second precision). */
  ts: string;
  task_id: string;
  /** previous status ("" for created). */
  from: string;
  /** new status (planned/assigned/in_progress/submitted/completed/…). */
  to: string;
  actor?: string;
  /** the MCP tool action that caused the transition. */
  action: string;
  note?: string;
  /** writer-persisted monotonic identity (absent on legacy entries). */
  seq?: number;
}

export interface ProjectEventsResponse {
  project_id: string;
  /** Page of events, oldest first (page 1 = the beginning). */
  events: ProjectEvent[];
  /** Opaque cursor for the next page; absent on the last page. */
  next_cursor?: string;
  /**
   * True when the presented cursor is well-formed but its anchor event
   * no longer resolves (truncated out of the retained 50-entry window,
   * legacy snapshot drift, or pre-seq cursor format). The caller must
   * drop the cursor and reload from the beginning.
   */
  cursor_expired?: boolean;
}

/**
 * Page the task-transition event stream for one project.
 *
 * - `limit` clamped 1..200 by the controller (default 50).
 * - `cursor` is opaque — pass `next_cursor` back verbatim.
 * - `teamId` disambiguates cross-team duplicate project ids
 *   (bare id → 409), same contract as the workflow/history endpoints.
 *
 * 404 passes through as ApiError when the Controller predates #1233 —
 * the panel renders the "active after Controller upgrade" placeholder.
 */
export async function getProjectEvents(
  projectId: string,
  teamId?: string,
  options: { limit?: number; cursor?: string; signal?: AbortSignal } = {},
): Promise<ProjectEventsResponse> {
  const params = new URLSearchParams();
  if (teamId) params.set('team', teamId);
  if (options.limit) params.set('limit', String(options.limit));
  if (options.cursor) params.set('cursor', options.cursor);
  const qs = params.toString();
  return requestJson<ProjectEventsResponse>(
    `${PROJECTS_URL}/${encodeURIComponent(projectId)}/events${qs ? `?${qs}` : ''}`,
    options.signal,
  );
}

// ----- project signal-event feed (upstream #1433) -----

/**
 * One signal event (`signalEvent` in signal_events.go). The 11-field
 * contract has no project_id — the controller attributes the event to the
 * project by `ref` (project-level) or by the task meta's project_id.
 */
export interface ProjectSignalEvent {
  event_id: string;
  /** Empty string for project-level events. */
  task_id: string;
  loop_id?: string | null;
  event_type: string;
  is_signal: boolean;
  source_event: { origin: string; request_id?: string | null };
  ref?: string;
  fingerprint?: string;
  iteration_index?: number | null;
  payload?: Record<string, unknown>;
  occurred_at: string;
}

export interface ProjectSignalEventsResponse {
  project_id: string;
  /** Page of events, oldest first. */
  events: ProjectSignalEvent[];
  count: number;
  /** Present only when more events remain. */
  next_cursor?: string;
}

/**
 * Page the signal-event read surface for one project.
 *
 * - `types` becomes one or more `type` query params (controller accepts
 *   repeatable and comma-separated values).
 * - `since` is an RFC3339 lower bound (inclusive).
 * - `cursor` is opaque (`base64url(occurred_at\0event_id)`) — pass
 *   `next_cursor` back verbatim.
 * - `teamId` disambiguates cross-team duplicate project ids (409
 *   otherwise), same contract as workflow/history/events.
 *
 * 404 passes through as ApiError when the Controller predates #1433 — the
 * panel renders the "active after Controller upgrade" placeholder.
 */
export async function getProjectSignalEvents(
  projectId: string,
  teamId?: string,
  options: {
    types?: string[];
    taskId?: string;
    since?: string;
    limit?: number;
    cursor?: string;
    signal?: AbortSignal;
  } = {},
): Promise<ProjectSignalEventsResponse> {
  const params = new URLSearchParams();
  if (teamId) params.set('team', teamId);
  for (const type of options.types ?? []) {
    if (type) params.append('type', type);
  }
  if (options.taskId) params.set('task', options.taskId);
  if (options.since) params.set('since', options.since);
  if (options.limit) params.set('limit', String(options.limit));
  if (options.cursor) params.set('cursor', options.cursor);
  const qs = params.toString();
  return requestJson<ProjectSignalEventsResponse>(
    `${PROJECTS_URL}/${encodeURIComponent(projectId)}/signal-events${qs ? `?${qs}` : ''}`,
    options.signal,
  );
}

// ----- project attention aggregate (upstream #1434) -----

export interface ProjectAttentionOption {
  id: string;
  label: string;
}

/**
 * One in-flight human attention request aggregated from a task meta's
 * `attention` list (`attentionItem` in attention_read.go). Read-only: the
 * answer still goes to the task's Matrix room.
 */
export interface ProjectAttentionItem {
  task_id: string;
  task_title: string;
  task_status: string;
  /** Task-level Matrix room binding — where the ping and the answer live. */
  room_id?: string;
  kind: string;
  question: string;
  attempt: number;
  requested_at: string;
  resolved: boolean;
  event_id?: string;
  options?: ProjectAttentionOption[];
  suggested?: string;
  /** S0 deadline (TeamHarness writes `timeoutAt`; design alias `expiresAt`). */
  expires_at?: string;
}

export interface ProjectAttentionResponse {
  project_id: string;
  items: ProjectAttentionItem[];
  count: number;
}

/**
 * Fetch the unresolved attention requests across a project's graph tasks.
 *
 * - `includeResolved` also returns resolved records (controller `1` flag).
 * - `limit` clamped 1..500 by the controller (default 200).
 * - `teamId` disambiguates cross-team duplicate project ids (409 otherwise).
 *
 * 404 passes through as ApiError when the Controller predates #1434 — the
 * panel renders the "active after Controller upgrade" placeholder.
 */
export async function getProjectAttention(
  projectId: string,
  teamId?: string,
  options: { includeResolved?: boolean; limit?: number; signal?: AbortSignal } = {},
): Promise<ProjectAttentionResponse> {
  const params = new URLSearchParams();
  if (teamId) params.set('team', teamId);
  if (options.includeResolved) params.set('include_resolved', '1');
  if (options.limit) params.set('limit', String(options.limit));
  const qs = params.toString();
  return requestJson<ProjectAttentionResponse>(
    `${PROJECTS_URL}/${encodeURIComponent(projectId)}/attention${qs ? `?${qs}` : ''}`,
    options.signal,
  );
}

// ----- project spawn subagent sessions (controller /spawns) -----
//
// Controller contract (`project_handler.go`, spawn aggregation): the TeamHarness
// meta only tracks team-level task state, so the spawn tree is aggregated from
// each worker's chats.json:
//
//   GET /api/v1/projects/{id}/spawns                       -> projectSpawnsResponse
//   GET /api/v1/projects/{id}/spawns/{sessionId}/messages  -> spawnMessagesResponse
//
// Parent linkage comes from `root_session_id` (QwenPaw 2.1+); on 2.0.1 workers
// it is null and callers degrade to a flat list. The tool/skill whitelists are
// only persisted by 2.1+ (`subagent_allowed_tools` / `subagent_skills`).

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

export interface ProjectWorkerSpawns {
  worker: string;
  spawns: SpawnNode[];
}

export interface ProjectSpawnsResponse {
  project_id: string;
  workers: ProjectWorkerSpawns[];
}

export interface SpawnMessage {
  seq?: number;
  kind?: string;
  role?: string;
  name?: string;
  content?: string;
  tool_state?: string;
  headline?: string;
  /** RFC3339. */
  created_at?: string;
}

export interface SpawnMessagesResponse {
  session_id?: string;
  /** First user message (the spawn's task text); may be absent. */
  task?: string;
  messages: SpawnMessage[];
  /** true = older messages were truncated by `limit`. */
  has_more: boolean;
}

/** Controller cap for the messages `limit` (project_handler.go). */
const MAX_SPAWN_MESSAGES_LIMIT = 50;

function normalizeSpawnStatus(value: unknown): SpawnStatus {
  return value === 'running' || value === 'done' ? value : 'idle';
}

/** String list from the controller (non-array / blank entries dropped). */
function spawnStringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out = value.filter((item): item is string => typeof item === 'string' && item !== '');
  return out.length ? out : undefined;
}

/** Raw spawnInfo → SpawnNode (defensive: unknown fields never throw). */
function normalizeSpawnNode(raw: unknown): SpawnNode | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const sessionId = typeof o.session_id === 'string' ? o.session_id : '';
  if (!sessionId) return null;
  const str = (v: unknown): string | undefined =>
    typeof v === 'string' && v !== '' ? v : undefined;
  return {
    session_id: sessionId,
    name: str(o.name),
    status: normalizeSpawnStatus(o.status),
    last_activity: str(o.updated_at),
    created_at: str(o.created_at),
    root_session_id: str(o.root_session_id) ?? null,
    allowedTools: spawnStringList(o.subagent_allowed_tools),
    skills: spawnStringList(o.subagent_skills),
  };
}

/**
 * Fetch one project's spawn tree, grouped by worker.
 *
 * - `teamId` disambiguates cross-team duplicate project ids (409 otherwise).
 * - 404/405 passes through as ApiError: Controllers without the spawn routes
 *   (or a project with no readable workers) — the panel hides the block.
 */
export async function getProjectSpawns(
  projectId: string,
  teamId?: string,
  signal?: AbortSignal,
): Promise<ProjectSpawnsResponse> {
  const qs = teamId ? `?team=${encodeURIComponent(teamId)}` : '';
  const raw = await requestJson<{
    project_id?: unknown;
    workers?: unknown;
  }>(`${PROJECTS_URL}/${encodeURIComponent(projectId)}/spawns${qs}`, signal);
  const workers = Array.isArray(raw.workers) ? raw.workers : [];
  return {
    project_id: typeof raw.project_id === 'string' ? raw.project_id : projectId,
    workers: workers
      .map((entry): ProjectWorkerSpawns | null => {
        if (!entry || typeof entry !== 'object') return null;
        const o = entry as Record<string, unknown>;
        const worker = typeof o.worker === 'string' ? o.worker : '';
        if (!worker) return null;
        const spawns = (Array.isArray(o.spawns) ? o.spawns : [])
          .map(normalizeSpawnNode)
          .filter((node): node is SpawnNode => node !== null);
        return { worker, spawns };
      })
      .filter((entry): entry is ProjectWorkerSpawns => entry !== null),
  };
}

/** One message row (defensive normalization; `content` defaults to ""). */
function normalizeSpawnMessage(raw: unknown): SpawnMessage {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const str = (v: unknown): string | undefined =>
    typeof v === 'string' && v !== '' ? v : undefined;
  return {
    seq: typeof o.seq === 'number' && Number.isFinite(o.seq) ? o.seq : undefined,
    kind: str(o.kind),
    role: str(o.role),
    name: str(o.name),
    content: typeof o.content === 'string' ? o.content : '',
    tool_state: str(o.tool_state),
    headline: str(o.headline),
    created_at: str(o.created_at),
  };
}

/**
 * Read a spawn session's recent messages (lazy detail under one node).
 *
 * - `limit` defaults to the controller maximum (50); values above the cap are
 *   clamped client-side so `has_more` stays meaningful.
 * - Errors keep their status: 404 (session not in this project / no history
 *   mirror) is the empty state, 403 the no-permission state, the rest retryable.
 */
export async function getSpawnMessages(
  projectId: string,
  sessionId: string,
  options: { limit?: number; signal?: AbortSignal } = {},
): Promise<SpawnMessagesResponse> {
  const requested = options.limit && options.limit > 0
    ? Math.min(Math.floor(options.limit), MAX_SPAWN_MESSAGES_LIMIT)
    : MAX_SPAWN_MESSAGES_LIMIT;
  const raw = await requestJson<{
    session_id?: unknown;
    task?: unknown;
    messages?: unknown;
    has_more?: unknown;
  }>(
    `${PROJECTS_URL}/${encodeURIComponent(projectId)}/spawns/${encodeURIComponent(sessionId)}/messages?limit=${requested}`,
    options.signal,
  );
  return {
    session_id: typeof raw.session_id === 'string' ? raw.session_id : undefined,
    task: typeof raw.task === 'string' && raw.task !== '' ? raw.task : undefined,
    messages: (Array.isArray(raw.messages) ? raw.messages : []).map(normalizeSpawnMessage),
    has_more: raw.has_more === true,
  };
}
