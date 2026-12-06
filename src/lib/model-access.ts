import { $t } from '@/lib/i18n';
/**
 * Pure logic for Human CR spec.modelAccess (no React / window dependency).
 *
 * Contract (controller model_access_handler.go + v1beta1 types.go):
 *   scopes = [{ role?, table?, main?, spawn?, codingCli? }]
 *   - role: '' / '*' / 'team_leader' / 'worker' (empty and * both mean all roles);
 *   - (provider, model) must come in pairs; empty role = default scope;
 *   - table (shared table reference) and inline surface are mutually exclusive, inline first (the UI enforces either-or);
 *   - inherit = true for spawn / codingCli means inherit upstream (empty value valid);
 *   - no value = fail-closed (everything locked).
 * Wire form: codingCli is an array [{cli, entries, inherit}], not a map.
 */

export interface ModelAccessPair {
  provider: string;
  model: string;
}

export interface ModelAccessSurfaceDraft {
  entries: ModelAccessPair[];
  inherit?: boolean;
}

export interface ModelAccessCliDraft {
  cli: string;
  entries: ModelAccessPair[];
  inherit?: boolean;
}

export interface ModelAccessScopeDraft {
  role: string;
  table: string;
  main: ModelAccessPair[];
  spawn: ModelAccessSurfaceDraft;
  codingCli: ModelAccessCliDraft[];
}

export interface ModelAccessDraft {
  scopes: ModelAccessScopeDraft[];
}

export interface ModelAccessCapability {
  canEdit: boolean;
  inherit?: boolean;
  inheritedFrom?: string;
  reason?: string;
}

export interface ModelAccessCapabilities {
  main?: ModelAccessCapability;
  spawn?: ModelAccessCapability;
  codingCli?: Record<string, ModelAccessCapability | undefined>;
}

export const MODEL_ACCESS_ROLES = [
  { value: '', get label() { return $t('lib.model-access.MODEL_ACCESS_ROLES.1'); } },
  { value: '*', get label() { return $t('lib.model-access.MODEL_ACCESS_ROLES.2'); } },
  { value: 'team_leader', label: 'team_leader' },
  { value: 'worker', label: 'worker' },
] as const;

function asRecord(x: unknown): Record<string, unknown> | null {
  return x !== null && typeof x === 'object' && !Array.isArray(x)
    ? (x as Record<string, unknown>)
    : null;
}

/** (provider, model) are both non-empty strings. */
export function isCompletePair(value: unknown): value is ModelAccessPair {
  const record = asRecord(value);
  return (
    !!record &&
    typeof record.provider === 'string' &&
    record.provider.trim() !== '' &&
    typeof record.model === 'string' &&
    record.model.trim() !== ''
  );
}

function readPairs(value: unknown): ModelAccessPair[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => {
      const record = asRecord(entry);
      if (!record) return null;
      return {
        provider: typeof record.provider === 'string' ? record.provider : '',
        model: typeof record.model === 'string' ? record.model : '',
      };
    })
    .filter((entry): entry is ModelAccessPair => entry !== null);
}

function readSurface(value: unknown): ModelAccessSurfaceDraft {
  const record = asRecord(value);
  return {
    entries: readPairs(record?.entries),
    inherit: record?.inherit === true ? true : undefined,
  };
}

function readCodingCli(value: unknown): ModelAccessCliDraft[] {
  const out: ModelAccessCliDraft[] = [];
  if (Array.isArray(value)) {
    for (const item of value) {
      const record = asRecord(item);
      if (!record) continue;
      const cli = typeof record.cli === 'string' ? record.cli : '';
      if (!cli) continue;
      out.push({
        cli,
        entries: readPairs(record.entries),
        inherit: record.inherit === true ? true : undefined,
      });
    }
    return out;
  }
  // Compatible with the internal map shape (historical read-side form).
  const map = asRecord(value);
  if (map) {
    for (const [cli, item] of Object.entries(map)) {
      const record = asRecord(item);
      out.push({
        cli,
        entries: readPairs(record?.entries),
        inherit: record?.inherit === true ? true : undefined,
      });
    }
  }
  return out;
}

export function emptyScope(): ModelAccessScopeDraft {
  return {
    role: '',
    table: '',
    main: [],
    spawn: { entries: [] },
    codingCli: [],
  };
}

/** Read the modelAccess draft from a Human CR (flat or {spec:{...}}). */
export function draftFromHumanRecord(record: unknown): ModelAccessDraft {
  const root = asRecord(record);
  const holder = asRecord(root?.spec) ?? root;
  const modelAccess = asRecord(holder?.modelAccess);
  const scopes = modelAccess?.scopes;
  if (!Array.isArray(scopes)) return { scopes: [] };
  const out: ModelAccessScopeDraft[] = [];
  for (const item of scopes) {
    const scope = asRecord(item);
    if (!scope) continue;
    out.push({
      role: typeof scope.role === 'string' ? scope.role : '',
      table: typeof scope.table === 'string' ? scope.table : '',
      main: readPairs(scope.main && asRecord(scope.main)?.entries),
      spawn: readSurface(scope.spawn),
      codingCli: readCodingCli(scope.codingCli),
    });
  }
  return { scopes: out };
}

export function capabilitiesFromHumanRecord(
  record: unknown,
): ModelAccessCapabilities | null {
  const root = asRecord(record);
  const holder = asRecord(root?.spec) ?? root;
  const modelAccess = asRecord(holder?.modelAccess);
  const capabilities = asRecord(modelAccess?.capabilities);
  if (!capabilities) return null;
  const isCapability = (value: unknown): value is ModelAccessCapability => {
    const record = asRecord(value);
    return !!record && typeof record.canEdit === 'boolean';
  };
  const out: ModelAccessCapabilities = {};
  if (isCapability(capabilities.main)) out.main = capabilities.main;
  if (isCapability(capabilities.spawn)) out.spawn = capabilities.spawn;
  const cli = asRecord(capabilities.codingCli);
  if (cli) {
    const map: Record<string, ModelAccessCapability> = {};
    for (const [name, value] of Object.entries(cli)) {
      if (isCapability(value)) map[name] = value;
    }
    if (Object.keys(map).length) out.codingCli = map;
  }
  return out.main || out.spawn || out.codingCli ? out : null;
}

export function allSurfacesLocked(
  capabilities: ModelAccessCapabilities | null | undefined,
): boolean {
  if (!capabilities) return false;
  if (capabilities.main?.canEdit !== false) return false;
  if (capabilities.spawn?.canEdit !== false) return false;
  const cli = capabilities.codingCli;
  if (cli && Object.keys(cli).length) {
    return Object.values(cli).every((cap) => !!cap && cap.canEdit === false);
  }
  return true;
}

export interface PairIssue {
  scope: number;
  surface: 'main' | 'spawn' | 'codingCli';
  cli?: string;
  index: number;
}

/** Incomplete (provider, model) rows (inline red text + save gate). */
export function findPairIssues(draft: ModelAccessDraft): PairIssue[] {
  const issues: PairIssue[] = [];
  draft.scopes.forEach((scope, scopeIndex) => {
    if (scope.table.trim()) return; // Shared table mode: inline content is ignored
    const check = (
      entries: ModelAccessPair[],
      surface: PairIssue['surface'],
      cli?: string,
    ) => {
      entries.forEach((entry, index) => {
        if (!isCompletePair(entry)) {
          issues.push({ scope: scopeIndex, surface, ...(cli ? { cli } : {}), index });
        }
      });
    };
    check(scope.main, 'main');
    if (!scope.spawn.inherit) check(scope.spawn.entries, 'spawn');
    for (const cli of scope.codingCli) {
      if (!cli.inherit) check(cli.entries, 'codingCli', cli.cli);
    }
  });
  return issues;
}

function cleanPairs(entries: ModelAccessPair[]): ModelAccessPair[] {
  return entries
    .filter(isCompletePair)
    .map((entry) => ({ provider: entry.provider.trim(), model: entry.model.trim() }));
}

/** One scope → wire payload; empty scope → null. */
export function serializeScope(
  scope: ModelAccessScopeDraft,
): Record<string, unknown> | null {
  const out: Record<string, unknown> = {};
  const role = scope.role.trim();
  if (role) out.role = role;
  const table = scope.table.trim();
  if (table) {
    // Shared table and inline grants are mutually exclusive; table mode writes only table.
    out.table = table;
    return out;
  }

  const mainEntries = cleanPairs(scope.main);
  if (mainEntries.length) out.main = { entries: mainEntries };

  const spawnEntries = cleanPairs(scope.spawn.entries);
  if (scope.spawn.inherit) out.spawn = { inherit: true };
  else if (spawnEntries.length) out.spawn = { entries: spawnEntries };

  const codingCli: Record<string, unknown>[] = [];
  for (const cli of scope.codingCli) {
    const name = cli.cli.trim();
    if (!name) continue;
    const one: Record<string, unknown> = { cli: name };
    if (cli.inherit) one.inherit = true;
    else {
      const entries = cleanPairs(cli.entries);
      if (entries.length) one.entries = entries;
    }
    if (Object.keys(one).length > 1) codingCli.push(one);
  }
  if (codingCli.length) out.codingCli = codingCli;

  return Object.keys(out).length ? out : null;
}

/** Draft → wire payload; null = no effective scope (on save, clears as empty scopes = fail-closed). */
export function buildModelAccessPayload(
  draft: ModelAccessDraft,
): Record<string, unknown> | null {
  const scopes: Record<string, unknown>[] = [];
  for (const scope of draft.scopes) {
    const wire = serializeScope(scope);
    if (wire) scopes.push(wire);
  }
  return scopes.length ? { scopes } : null;
}
