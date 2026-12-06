/**
 * Pure logic for Human CR spec.workspaceAccess (no React / window dependency).
 *
 * Contract (controller human_workspace_access.go):
 *   workspaceAccess = {
 *     grants:       [{ team, paths, mode: 'read' | 'readwrite' }],
 *     restrictions: [{ team, paths, mode: 'none' | 'read' }],
 *   }
 * - Default access is derived from membership (accessibleTeams ∪ humanMembers); grant only adds,
 *   restriction narrows and takes priority on the same path;
 * - Paths must be under files/; absolute paths, backslashes, control characters, trailing /, empty segments,
 *   . / .. segments and the reserved top-level names .trash/.sync/.control are forbidden; glob only has * and **;
 * - Teams don't repeat within one list; ≤32 rules per list, 1..16 paths per rule.
 */

export type AccessMode = 'read' | 'readwrite' | 'none';

export interface WorkspaceAccessRule {
  team: string;
  paths: string[];
  mode: AccessMode;
}

export interface WorkspaceAccess {
  grants?: WorkspaceAccessRule[];
  restrictions?: WorkspaceAccessRule[];
}

const GRANT_MODES: AccessMode[] = ['read', 'readwrite'];
const RESTRICTION_MODES: AccessMode[] = ['none', 'read'];
const RESERVED_TOP_LEVEL = ['.trash', '.sync', '.control'];
export const MAX_RULES_PER_LIST = 32;
export const MAX_PATHS_PER_RULE = 16;

function asRecord(x: unknown): Record<string, unknown> | null {
  return x !== null && typeof x === 'object' && !Array.isArray(x)
    ? (x as Record<string, unknown>)
    : null;
}

/** Single path validation; null = valid, otherwise a structured reason code. */
export function validateAccessPath(path: unknown): string | null {
  if (typeof path !== 'string' || path === '') return 'empty';
  if (path.startsWith('/')) return 'absolute';
  if (path.includes('\\')) return 'backslash';
  for (const ch of path) {
    const code = ch.charCodeAt(0);
    if (code < 32 || code === 127) return 'control';
  }
  if (!path.startsWith('files/')) return 'not_files';
  if (path.endsWith('/')) return 'trailing_slash';
  const rel = path.slice('files/'.length);
  for (const segment of rel.split('/')) {
    if (segment === '') return 'empty_segment';
    if (segment === '.' || segment === '..') return 'dot_segment';
  }
  for (const reserved of RESERVED_TOP_LEVEL) {
    if (rel === reserved || rel.startsWith(reserved + '/')) return 'reserved';
  }
  return null;
}

export interface AccessIssue {
  list: 'grants' | 'restrictions';
  /** Rule index; -1 = list-level problem. */
  index: number;
  kind:
    | 'bad_path'
    | 'bad_mode'
    | 'empty_team'
    | 'dup_team'
    | 'unknown_team'
    | 'no_paths'
    | 'too_many_paths'
    | 'too_many_rules';
  detail?: string;
}

function asRule(value: unknown): WorkspaceAccessRule | null {
  const record = asRecord(value);
  if (!record || typeof record.team !== 'string') return null;
  if (!Array.isArray(record.paths) || typeof record.mode !== 'string') return null;
  return {
    team: record.team,
    paths: record.paths.filter((p): p is string => typeof p === 'string'),
    mode: record.mode as AccessMode,
  };
}

function listRules(
  access: WorkspaceAccess | null | undefined,
  list: 'grants' | 'restrictions',
): WorkspaceAccessRule[] {
  const raw = access?.[list];
  if (!Array.isArray(raw)) return [];
  return raw.map(asRule).filter((r): r is WorkspaceAccessRule => r !== null);
}

/**
 * Pure validation (same source for inline red text and the save gate):
 * teams = team name candidates; null/undefined = endpoint unavailable → skip the "team does not exist" check.
 */
export function validateAccess(
  access: WorkspaceAccess | null | undefined,
  teams?: string[] | null,
): AccessIssue[] {
  const issues: AccessIssue[] = [];
  const checkList = (list: 'grants' | 'restrictions', allowed: AccessMode[]) => {
    const rules = listRules(access, list);
    if (rules.length > MAX_RULES_PER_LIST) {
      issues.push({
        list,
        index: -1,
        kind: 'too_many_rules',
        detail: String(rules.length),
      });
    }
    const seen = new Set<string>();
    rules.forEach((rule, index) => {
      const team = rule.team.trim();
      if (team === '') {
        issues.push({ list, index, kind: 'empty_team' });
      } else {
        if (seen.has(team)) issues.push({ list, index, kind: 'dup_team', detail: team });
        seen.add(team);
        if (teams !== null && teams !== undefined && !teams.includes(team)) {
          issues.push({ list, index, kind: 'unknown_team', detail: team });
        }
      }
      const paths = rule.paths.filter((p) => typeof p === 'string');
      if (paths.length === 0) issues.push({ list, index, kind: 'no_paths' });
      if (paths.length > MAX_PATHS_PER_RULE) {
        issues.push({ list, index, kind: 'too_many_paths', detail: String(paths.length) });
      }
      if (!allowed.includes(rule.mode)) {
        issues.push({ list, index, kind: 'bad_mode', detail: rule.mode });
      }
      for (const path of paths) {
        if (validateAccessPath(path) !== null) {
          issues.push({ list, index, kind: 'bad_path', detail: path });
        }
      }
    });
  };
  checkList('grants', GRANT_MODES);
  checkList('restrictions', RESTRICTION_MODES);
  return issues;
}

/**
 * Editor values → wire payload (always an object):
 * - Valid rules are kept (team non-empty after trim + ≥1 path + mode within the list's range);
 * - Both lists empty → {} (server semantics: empty object = clear both lists).
 */
export function buildWorkspaceAccessPayload(
  access: WorkspaceAccess | null | undefined,
): Record<string, unknown> {
  const clean = (
    rules: WorkspaceAccessRule[] | undefined,
    allowed: AccessMode[],
  ): Record<string, unknown>[] => {
    const out: Record<string, unknown>[] = [];
    for (const rule of rules ?? []) {
      const team = rule.team.trim();
      const paths = (rule.paths ?? []).filter(
        (p): p is string => typeof p === 'string' && p !== '',
      );
      if (!team || paths.length === 0) continue;
      if (!allowed.includes(rule.mode)) continue;
      out.push({ team, paths, mode: rule.mode });
    }
    return out;
  };
  const out: Record<string, unknown> = {};
  const grants = clean(access?.grants, GRANT_MODES);
  if (grants.length) out.grants = grants;
  const restrictions = clean(access?.restrictions, RESTRICTION_MODES);
  if (restrictions.length) out.restrictions = restrictions;
  return out;
}

/** Read workspaceAccess from a human CR (flat or {spec:{...}} shape). */
export function extractWorkspaceAccess(
  record: unknown,
): WorkspaceAccess | null {
  const root = asRecord(record);
  if (!root) return null;
  const holder = asRecord(root.spec) ?? root;
  const raw = asRecord(holder.workspaceAccess);
  if (!raw) return null;
  const out: WorkspaceAccess = {};
  for (const list of ['grants', 'restrictions'] as const) {
    const rules = listRules(raw as WorkspaceAccess, list);
    if (rules.length) out[list] = rules;
  }
  return out;
}

/** Read-back comparison (team/paths/mode set equivalence, order-insensitive); for silent-drop detection. */
export function workspaceAccessEqual(
  a: WorkspaceAccess | null,
  b: WorkspaceAccess | null,
): boolean {
  const normalize = (value: WorkspaceAccess | null) => {
    const pick = (list: 'grants' | 'restrictions') =>
      listRules(value, list)
        .map((rule) =>
          JSON.stringify({
            team: rule.team.trim(),
            paths: [...rule.paths].sort(),
            mode: rule.mode,
          }),
        )
        .sort();
    return { grants: pick('grants'), restrictions: pick('restrictions') };
  };
  return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
}
