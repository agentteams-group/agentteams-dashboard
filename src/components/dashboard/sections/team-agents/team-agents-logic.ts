import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';
import { $t } from '@/lib/i18n';

/**
 * Pure logic of the merged "Teams & Agents" page: member ownership, roles, counts, search hits, breakpoints.
 *
 * There is only one member ownership rule (shared by the whole page): when `team.workerNames` is non-empty it wins;
 * when empty, fall back to `worker.team === team.name`. The leader always comes from the Worker list;
 * `TeamResponse.leaderName` is never a Manager name.
 */

/**
 * Initial selection intent of the old `?tab=` / workers / teams deep links (the page no longer renders tabs,
 * it only translates them into a one-time initial selection: teams → first team, agents → standalone Worker).
 */
export type TeamAgentsInitialIntent = 'teams' | 'agents';
/**
 * Three multi-column tiers + single column (container width breakpoints, A2):
 * - triple        ≥1600  three columns: list + topology + Inspector;
 * - triple-compact 1200–1599 three columns (narrower widths);
 * - dual          840–1199  two columns: list + topology, Inspector as a right overlay;
 * - single        <840    single-column drill-down (list → topology → details).
 */
export type TeamAgentsLayout = 'triple' | 'triple-compact' | 'dual' | 'single';
export type TeamMemberRole = 'leader' | 'critic' | 'worker';

export interface TeamAgentMember {
  worker: WorkerResponse;
  role: TeamMemberRole;
}

export interface TeamAgentCounts {
  total: number;
  ready: number;
  sleeping: number;
  abnormal: number;
}

export interface TeamAgentRow {
  team: TeamResponse;
  /** Matched member names (empty array when the team name/description matched), for the list row hint. */
  matchedMembers: string[];
}

/** Page breakpoints (A2, by container width: triple ≥1600 / triple-compact 1200–1599 / dual 840–1199 / single <840). */
export const TRIPLE_MIN_WIDTH = 1600;
export const TRIPLE_COMPACT_MIN_WIDTH = 1200;
export const DUAL_MIN_WIDTH = 840;

const READY_PHASES = new Set(['Running', 'Ready', 'Active']);
const SLEEPING_PHASES = new Set(['Sleeping', 'Stopped']);
const ABNORMAL_PHASES = new Set(['Failed', 'Degraded', 'Error']);

const CRITIC_ROLES = new Set(['critic', 'reviewer', 'review', '评审']);

export const ROLE_LABELS: Record<TeamMemberRole, string> = {
  get leader() { return $t('components.dashboard.sections.team-agents.team-agents-logic.ROLE_LABELS.1'); },
  get critic() { return $t('components.dashboard.sections.team-agents.team-agents-logic.ROLE_LABELS.2'); },
  get worker() { return $t('components.dashboard.sections.team-agents.team-agents-logic.ROLE_LABELS.3'); },
};

/** Worker's display role in a team; the leader is determined by team.leaderName, others by worker.role. */
export function memberRole(
  worker: Pick<WorkerResponse, 'name' | 'role'>,
  leaderName: string | undefined,
): TeamMemberRole {
  if (leaderName && worker.name === leaderName) return 'leader';
  if (worker.role && CRITIC_ROLES.has(worker.role)) return 'critic';
  return 'worker';
}

/**
 * Team members (the only matching rule): `team.workerNames` first, empty array falls back to `worker.team`.
 * If the leader exists in the Worker list but isn't projected into workerNames yet, it is still shown on top — otherwise
 * the topology would show "a leader name but no leader row".
 */
export function teamMemberWorkers(
  team: TeamResponse,
  workers: WorkerResponse[] | undefined,
): WorkerResponse[] {
  const list = workers ?? [];
  const byName = new Map(list.map((worker) => [worker.name, worker]));
  const declared = (team.workerNames ?? []).filter(Boolean);
  const names = declared.length
    ? declared
    : list.filter((worker) => worker.team === team.name).map((worker) => worker.name);

  const ordered = team.leaderName ? [team.leaderName, ...names] : names;
  const seen = new Set<string>();
  const result: WorkerResponse[] = [];
  for (const name of ordered) {
    if (seen.has(name)) continue;
    seen.add(name);
    const worker = byName.get(name);
    if (worker) result.push(worker);
  }
  return result;
}

/** Topology member rows: leader on top, the rest keep workerNames order. */
export function teamMembers(
  team: TeamResponse,
  workers: WorkerResponse[] | undefined,
): TeamAgentMember[] {
  return teamMemberWorkers(team, workers).map((worker) => ({
    worker,
    role: memberRole(worker, team.leaderName),
  }));
}

/** Leader Worker (never look in the Manager list). */
export function leaderWorker(
  team: TeamResponse,
  workers: WorkerResponse[] | undefined,
): WorkerResponse | null {
  if (!team.leaderName) return null;
  return (workers ?? []).find((worker) => worker.name === team.leaderName) ?? null;
}

export function memberSessionCount(worker: WorkerResponse): number | undefined {
  // Controller doesn't project sessionCount yet; show it if present (see "if available" in the task brief).
  const value = (worker as WorkerResponse & { sessionCount?: number }).sessionCount;
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

export function teamAgentCounts(members: TeamAgentMember[]): TeamAgentCounts {
  const counts: TeamAgentCounts = { total: members.length, ready: 0, sleeping: 0, abnormal: 0 };
  for (const { worker } of members) {
    if (READY_PHASES.has(worker.phase)) counts.ready += 1;
    else if (SLEEPING_PHASES.has(worker.phase)) counts.sleeping += 1;
    else if (ABNORMAL_PHASES.has(worker.phase)) counts.abnormal += 1;
  }
  return counts;
}

export function isAbnormalPhase(phase: string | undefined): boolean {
  return Boolean(phase && ABNORMAL_PHASES.has(phase));
}

/** Display condition for "start until ready" (「拉起就绪」, plugin lifecycle convention): shown only when phase isn't Running/Ready; empty phase counts as not ready. */
export function shouldShowEnsureReady(phase: string | undefined | null): boolean {
  const p = (phase || '').trim().toLowerCase();
  return p !== 'running' && p !== 'ready';
}

/**
 * Team row sorting (plugin buildTeamRows convention): leader name first (without a leader, the first
 * member name), then falling back to team name, Chinese collation.
 */
export function compareTeamRows(
  a: { team: TeamResponse },
  b: { team: TeamResponse },
  workers: WorkerResponse[] | undefined,
): number {
  const key = (team: TeamResponse): string => {
    const leader = leaderWorker(team, workers);
    const first = teamMemberWorkers(team, workers)[0];
    return (leader?.name || first?.name || team.name || '').toLowerCase();
  };
  return key(a.team).localeCompare(key(b.team), 'zh');
}

/** Team health summary (aggregates member states only, no second member matching rule). */
export function teamHealthLabel(counts: TeamAgentCounts): string {
  if (counts.total === 0) return $t('components.dashboard.sections.team-agents.team-agents-logic.teamHealthLabel.1');
  if (counts.abnormal > 0) return $t('components.dashboard.sections.team-agents.team-agents-logic.teamHealthLabel.2');
  if (counts.ready === counts.total) return $t('components.dashboard.sections.team-agents.team-agents-logic.teamHealthLabel.3');
  if (counts.sleeping === counts.total) return $t('components.dashboard.sections.team-agents.team-agents-logic.teamHealthLabel.4');
  return $t('components.dashboard.sections.team-agents.team-agents-logic.teamHealthLabel.5');
}

function matches(value: string | undefined, query: string): boolean {
  return Boolean(value && value.toLowerCase().includes(query));
}

/**
 * Team list search: a team name/display name/description hit matches the whole row; otherwise keep teams with matching member names
 * and return the matched names (the list row shows "matched members").
 */
export function filterTeamRows(
  teams: TeamResponse[] | undefined,
  workers: WorkerResponse[] | undefined,
  query: string,
): TeamAgentRow[] {
  const list = teams ?? [];
  const q = query.trim().toLowerCase();
  if (!q) return list.map((team) => ({ team, matchedMembers: [] }));

  const rows: TeamAgentRow[] = [];
  for (const team of list) {
    if (matches(team.name, q) || matches(team.teamName, q) || matches(team.description, q)) {
      rows.push({ team, matchedMembers: [] });
      continue;
    }
    const matchedMembers = teamMembers(team, workers)
      .filter(({ worker }) => matches(worker.name, q))
      .map(({ worker }) => worker.name);
    if (matchedMembers.length) rows.push({ team, matchedMembers });
  }
  return rows;
}

export function layoutForWidth(width: number): TeamAgentsLayout {
  if (width >= TRIPLE_MIN_WIDTH) return 'triple';
  if (width >= TRIPLE_COMPACT_MIN_WIDTH) return 'triple-compact';
  if (width >= DUAL_MIN_WIDTH) return 'dual';
  return 'single';
}

/** Content grid column count (excluding the global sidebar): triple / triple-compact 3 / dual 2 / single 1. */
export function contentColumnCount(layout: TeamAgentsLayout): 1 | 2 | 3 {
  if (layout === 'triple' || layout === 'triple-compact') return 3;
  if (layout === 'single') return 1;
  return 2;
}

/**
 * Grid classes (A2, tests assert column definitions per breakpoint to prevent layout drift):
 * triple `[320px_1fr_420px]` / triple-compact `[280px_1fr_360px]` /
 * dual `[300px_1fr]` (Inspector uses the right overlay, taking no grid column) / single `grid-cols-1`.
 */
export function shellGridClass(layout: TeamAgentsLayout): string {
  switch (layout) {
    case 'triple':
      return 'grid-cols-[320px_minmax(0,1fr)_420px]';
    case 'triple-compact':
      return 'grid-cols-[280px_minmax(0,1fr)_360px]';
    case 'dual':
      return 'grid-cols-[300px_minmax(0,1fr)]';
    case 'single':
    default:
      return 'grid-cols-1';
  }
}

/** hash → initial selection intent. `?tab=` takes priority; old workers/teams path aliases are the fallback (default teams). */
export function teamAgentsInitialIntentFromHash(hash: string): TeamAgentsInitialIntent {
  const raw = hash.replace(/^#/, '');
  const [path, query] = raw.split('?');
  const param = new URLSearchParams(query ?? '').get('tab');
  if (param === 'agents' || param === 'teams') return param;
  if (path === 'workers' || path === 'console/resources/workers') return 'agents';
  if (path === 'teams' || path === 'console/resources/teams') return 'teams';
  return 'teams';
}
