// Pure computation layer of the team settings drawer (no React / no IO, directly covered by unit tests).
//
// Semantics aligned with the workbench plugin's "configure team":
//   · Team members = full replacement of workerMembers (exactly one leader role);
//   · Row model / batch model = PUT written to Worker (only changed rows are sent);
//   · Team-level LLM tuning = same team PUT as basic info, field-level diff;
//   · Skill assignment = PUT /workers {skills} (whole field replaced), independent of team save.

import type { TeamResponse, UpdateTeamRequest, WorkerResponse } from '@/lib/agentteams-api';
import { diffLlmTuning, pickLlmTuning, type LlmTuningRecord } from '@/lib/llm-tuning';

export type TeamMemberRole = 'team_leader' | 'worker';

export interface TeamMemberRow {
  name: string;
  role: TeamMemberRole;
  model: string;
  /** Draft provider (empty = no provider bound); both batch brush and row dialog modify it. */
  provider: string;
  /** Current server value (synced after the row dialog writes directly, used to decide "send changed rows only"). */
  baseModel: string;
  /** Current server value of modelProvider (list projection may omit it). */
  baseProvider?: string;
  missing: boolean;
}

export interface TeamBasicDraft {
  teamName: string;
  description: string;
  leaderResponsibilities: string;
  workerIdleTimeout: string;
  peerMentions?: boolean;
  /** Heartbeat interval (e.g. "10m"); empty = clear back to the Controller default. */
  heartbeatEvery: string;
  /** Default subagent model; empty = inherit each Worker's main model. */
  subagentModel: string;
}

/** Team + live Worker list → member rows (Leader first, missing references flagged red). */
export function buildMemberRows(
  team: TeamResponse,
  workers: WorkerResponse[],
): TeamMemberRow[] {
  const byName = new Map(workers.map((worker) => [worker.name, worker]));
  const rows: TeamMemberRow[] = [];
  const push = (name: string, role: TeamMemberRole) => {
    const worker = byName.get(name);
    const model = worker?.model ?? '';
    rows.push({
      name,
      role,
      model,
      provider: worker?.modelProvider ?? '',
      baseModel: model,
      baseProvider: worker?.modelProvider,
      missing: !worker,
    });
  };
  if (team.leaderName) push(team.leaderName, 'team_leader');
  for (const name of team.workerNames ?? []) {
    if (name && name !== team.leaderName) push(name, 'worker');
  }
  return rows;
}

export function missingMemberNames(rows: TeamMemberRow[]): string[] {
  return rows.filter((row) => row.missing).map((row) => row.name);
}

/** Batch brush: paint only rows of the given role (empty = unchanged); provider is synced to rows too. */
export function applyBatchModel(
  rows: TeamMemberRow[],
  role: TeamMemberRole,
  model: string,
  provider?: string,
): TeamMemberRow[] {
  const next = model.trim();
  if (!next) return rows;
  const nextProvider = provider?.trim();
  return rows.map((row) =>
    row.role === role
      ? { ...row, model: next, ...(nextProvider !== undefined ? { provider: nextProvider } : {}) }
      : row,
  );
}

/**
 * Collect only rows that "really need writing":
 *   · model has a value that differs from the baseline; or
 *   · provider has a value that differs from the baseline (changing only provider also writes model as a pair).
 * modelProvider is carried only when "non-empty and really changed"; unchanged/empty = not sent (controller merge keeps the current value).
 */
export function changedMemberModels(
  rows: TeamMemberRow[],
): Array<{ name: string; model: string; modelProvider?: string }> {
  const changes: Array<{ name: string; model: string; modelProvider?: string }> = [];
  for (const row of rows) {
    const model = row.model.trim();
    if (!model) continue;
    const provider = row.provider.trim();
    const baseProvider = (row.baseProvider ?? '').trim();
    const modelChanged = model !== row.baseModel.trim();
    const providerChanged = Boolean(provider) && provider !== baseProvider;
    if (!modelChanged && !providerChanged) continue;
    changes.push({
      name: row.name,
      model,
      ...(providerChanged ? { modelProvider: provider } : {}),
    });
  }
  return changes;
}

/** Full workerMembers replacement payload: Leader given separately, workerNames deduplicated and excluding the Leader. */
export function buildMemberUpdate(rows: TeamMemberRow[]): {
  leader: { name: string } | null;
  workerNames: string[];
} {
  const leaderRow = rows.find((row) => row.role === 'team_leader');
  const seen = new Set<string>();
  const workerNames: string[] = [];
  for (const row of rows) {
    const name = row.name.trim();
    if (!name || seen.has(name) || row.role !== 'worker') continue;
    seen.add(name);
    workerNames.push(name);
  }
  return {
    leader: leaderRow && leaderRow.name.trim() ? { name: leaderRow.name.trim() } : null,
    workerNames,
  };
}

export function buildBasicDraft(team: TeamResponse): TeamBasicDraft {
  return {
    teamName: team.teamName || '',
    description: team.description || '',
    leaderResponsibilities: team.leaderResponsibilities ?? '',
    workerIdleTimeout: team.workerIdleTimeout || '',
    peerMentions: typeof team.peerMentions === 'boolean' ? team.peerMentions : undefined,
    heartbeatEvery: team.heartbeatEvery || '',
    subagentModel: team.subagentModel || '',
  };
}

/** Basic info + team LLM tuning → PUT diff (unchanged fields not sent; clearing description/idle timeout is sent). */
export function buildBasicUpdate(
  team: TeamResponse,
  draft: TeamBasicDraft,
  llmDraft: LlmTuningRecord,
): UpdateTeamRequest {
  const data: UpdateTeamRequest = {};
  const teamName = draft.teamName.trim();
  if (teamName && teamName !== (team.teamName || '')) data.teamName = teamName;
  if (draft.description !== (team.description || '')) data.description = draft.description;
  const responsibilities = draft.leaderResponsibilities.trim();
  if (responsibilities !== (team.leaderResponsibilities ?? '')) data.leaderResponsibilities = responsibilities;
  const idle = draft.workerIdleTimeout.trim();
  if (idle !== (team.workerIdleTimeout || '').trim()) data.workerIdleTimeout = idle;
  if (
    typeof team.peerMentions === 'boolean' &&
    typeof draft.peerMentions === 'boolean' &&
    draft.peerMentions !== team.peerMentions
  ) {
    data.peerMentions = draft.peerMentions;
  }
  // Heartbeat interval / default subagent model: same semantics as the plugin doCfg — send after trim, empty = null (clear).
  const heartbeat = draft.heartbeatEvery.trim();
  if (heartbeat !== (team.heartbeatEvery || '').trim()) data.heartbeatEvery = heartbeat;
  const subagent = draft.subagentModel.trim();
  if (subagent !== (team.subagentModel || '').trim()) data.subagentModel = subagent || null;
  return { ...data, ...diffLlmTuning(pickLlmTuning(team), llmDraft) };
}

/** Workers not belonging to any team (team reference set counts leaderName + workerNames). */
export function standaloneWorkers(
  teams: TeamResponse[] | undefined,
  workers: WorkerResponse[] | undefined,
): WorkerResponse[] {
  const referenced = new Set<string>();
  for (const team of teams ?? []) {
    if (team.leaderName) referenced.add(team.leaderName);
    for (const name of team.workerNames ?? []) referenced.add(name);
  }
  return (workers ?? []).filter((worker) => !referenced.has(worker.name));
}

/** Merge in unassigned Workers: keep existing members, append only. */
export function mergeMember(rows: TeamMemberRow[], worker: WorkerResponse): TeamMemberRow[] {
  if (rows.some((row) => row.name === worker.name)) return rows;
  return [
    ...rows,
    {
      name: worker.name,
      role: 'worker',
      model: worker.model || '',
      provider: worker.modelProvider ?? '',
      baseModel: worker.model || '',
      baseProvider: worker.modelProvider,
      missing: false,
    },
  ];
}

export type SkillMatrix = Record<string, string[]>;

export function skillBaseline(workers: WorkerResponse[]): SkillMatrix {
  const baseline: SkillMatrix = {};
  for (const worker of workers) baseline[worker.name] = [...(worker.skills ?? [])];
  return baseline;
}

/** Draft wins; untouched rows use the server baseline. */
export function skillValuesFor(draft: SkillMatrix, baseline: SkillMatrix, name: string): string[] {
  return draft[name] ?? baseline[name] ?? [];
}

/** Matrix columns = catalog ∪ each member's assigned (leftovers deleted from the catalog must stay visible). */
export function skillColumns(catalogNames: string[], draft: SkillMatrix, baseline: SkillMatrix): string[] {
  const all = new Set<string>(catalogNames);
  for (const name of Object.keys(baseline)) {
    for (const skill of baseline[name]) all.add(skill);
  }
  for (const name of Object.keys(draft)) {
    for (const skill of draft[name]) all.add(skill);
  }
  return [...all].sort((a, b) => a.localeCompare(b));
}

/** Output only rows that actually changed (set comparison, order-independent). */
export function diffSkillAssignments(
  baseline: SkillMatrix,
  draft: SkillMatrix,
): Array<{ name: string; skills: string[] }> {
  const changes: Array<{ name: string; skills: string[] }> = [];
  for (const [name, skills] of Object.entries(draft)) {
    const before = baseline[name] ?? [];
    const next = [...new Set(skills)].sort();
    const prev = [...new Set(before)].sort();
    if (next.length === prev.length && next.every((skill, index) => skill === prev[index])) continue;
    changes.push({ name, skills });
  }
  return changes;
}
