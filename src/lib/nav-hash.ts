/**
 * Layered hash routes for the Workbench IA (PRD §5.3 / Appendix A).
 *
 * Section ids stay flat ('chat', 'tasks', …) — this module is the only place
 * that maps between flat section ids and the layered `#workbench/*` /
 * `#console/*` hash space. Old flat hashes are normalized on first resolve
 * via history.replaceState so legacy bookmarks keep working without adding
 * history entries (PRD §5.4).
 */

export type NavArea = 'workbench' | 'console';

/** A resolved navigation target: flat section id plus optional deep-link. */
export interface ResolvedHash {
  section: string;
  /** Room id for `#workbench/space/<roomId>` deep links. */
  roomId?: string;
  taskId?: string;
  /** Query params (e.g. `project=<id>` on task deep links). */
  params?: URLSearchParams;
}

/** Resource tab ids reachable via `#console/resources/<tab>` deep links. */
export const RESOURCE_TABS = ['workers', 'teams', 'humans', 'managers'] as const;
export type ResourceTabId = (typeof RESOURCE_TABS)[number];

/** Tabs of the merged "teams and agents" page; old workers/teams routes map by this. */
export const TEAM_AGENTS_TABS = ['teams', 'agents'] as const;
export type TeamAgentsTab = (typeof TEAM_AGENTS_TABS)[number];

/** section id -> canonical layered hash path (without the leading '#'). */
const SECTION_TO_HASH: Record<string, string> = {
  'my-workbench': 'workbench/me',
  chat: 'workbench/space',
  'my-teams': 'workbench/teams',
  tasks: 'workbench/tasks',
  artifacts: 'workbench/tasks/artifacts',
  'coding-runs': 'workbench/tasks/coding-runs',
  loops: 'workbench/loop',
  resources: 'console/resources',
  'team-agents': 'console/resources/team-agents',
  workers: 'console/resources/workers',
  teams: 'console/resources/teams',
  humans: 'console/resources/humans',
  managers: 'console/resources/managers',
  'platform-assistant-settings': 'workbench/assistant/settings',
  skills: 'console/resources/skills',
  models: 'console/resources/models',
  tools: 'console/resources/tools',
  knowledge: 'console/resources/knowledge',
  audit: 'console/governance/audit',
  tracing: 'console/governance/tracing',
  'plugin-route:monitor-panel/monitor': 'console/governance/monitoring',
  overview: 'console/system/overview',
};

/** Tab selected when old workers/teams routes land on the merged page. */
const LEGACY_TEAM_AGENTS_TAB: Record<string, TeamAgentsTab> = {
  workers: 'agents',
  teams: 'teams',
};

/**
 * Legacy flat hashes that must resolve even though the canonical hash is
 * now layered. Keyed by the raw hash fragment (no leading '#'). Plugin
 * routes (`plugin-route:*`) and already-layered hashes are handled
 * separately and never hit this table.
 */
const LEGACY_HASH_TO_SECTION: Record<string, string> = {
  overview: 'overview',
  chat: 'chat',
  'my-teams': 'my-teams',
  tasks: 'tasks',
  artifacts: 'artifacts',
  'coding-runs': 'coding-runs',
  workers: 'workers',
  teams: 'teams',
  humans: 'humans',
  managers: 'platform-assistant-settings',
  skills: 'skills',
  models: 'models',
  tools: 'tools',
  knowledge: 'knowledge',
  audit: 'audit',
  tracing: 'tracing',
  // The standalone projects section was merged into the task board; the
  // alias predates the Workbench IA and keeps resolving.
  projects: 'tasks',
};

/** Prefixes of layered hashes this module understands. */
const LAYERED_PREFIXES = ['workbench', 'console'] as const;

export function isLayeredHash(hash: string): boolean {
  const top = hash.split('/')[0];
  return (LAYERED_PREFIXES as readonly string[]).includes(top);
}

/** Canonical layered hash for a section id (e.g. `workbench/space`). */
export function hashForSection(sectionId: string): string {
  return SECTION_TO_HASH[sectionId] ?? sectionId;
}

/**
 * Deep link for a resource tab, with the leading '#' (`#console/resources/workers`).
 * Producers that want a notification or CTA to land on a specific tab build
 * its target here instead of hand-writing a hash literal.
 */
export function resourceHash(tab: ResourceTabId): string {
  return `#${SECTION_TO_HASH.resources}/${tab}`;
}

/** Deep link: merged "teams and agents" page with a tab selected (`#console/resources/team-agents?tab=agents`). */
export function teamAgentsHash(tab?: TeamAgentsTab): string {
  const base = `#${SECTION_TO_HASH['team-agents']}`;
  return tab ? `${base}?tab=${tab}` : base;
}

/**
 * Deep link for a Matrix room, with the leading '#'
 * (`#workbench/space/!abc:hs.example`).
 *
 * Matrix room ids are `!localpart:server` with the localpart already
 * percent-escaped at creation, so they survive a hash fragment untouched.
 */
export function roomHash(roomId: string): string {
  return `#${SECTION_TO_HASH.chat}/${roomId}`;
}

export function platformAssistantSettingsHash(managerName?: string): string {
  const base = `#${SECTION_TO_HASH['platform-assistant-settings']}`;
  return managerName ? `${base}?manager=${encodeURIComponent(managerName)}` : base;
}

/**
 * Deep link: task board with a project selected (`#workbench/tasks?project=<runId>`).
 * The project is the selection unit on the board, so the parameter name matches what `TasksSection` reads.
 */
export function tasksHash(projectRunId?: string): string {
  const base = `#${SECTION_TO_HASH.tasks}`;
  return projectRunId ? `${base}?project=${encodeURIComponent(projectRunId)}` : base;
}

export function taskCollaborationHash(taskId: string, roomId: string): string {
  return `#workbench/tasks/${encodeURIComponent(taskId)}/collaboration?room=${encodeURIComponent(roomId)}`;
}

/** Deep link: loop page with a loop draft selected (`#workbench/loop?loop=<id>`). */
export function loopHash(loopId?: string): string {
  const base = `#${SECTION_TO_HASH.loops}`;
  return loopId ? `${base}?loop=${encodeURIComponent(loopId)}` : base;
}

/** Deep link: audit page filtered by entity type (`#console/governance/audit?entity=worker`). */
export function auditHash(entityType?: string): string {
  const base = `#${SECTION_TO_HASH.audit}`;
  return entityType ? `${base}?entity=${encodeURIComponent(entityType)}` : base;
}

/**
 * Deep-link query parameters on the current hash.
 *
 * The only read entry point for consumers: section components doing their own `split('?')` would drift from the layered parsing here
 * (old flat hashes and `#workbench/space/<roomId>` each have their own forms), so parameters
 * are always parsed once through `resolveLayeredHash` before being handed out.
 */
export function currentHashParams(): URLSearchParams | null {
  if (typeof window === 'undefined') return null;
  return resolveLayeredHash(window.location.hash.replace(/^#/, ''))?.params ?? null;
}

/**
 * Canonical hash for an active section while preserving a valid
 * `#console/resources/<tab>` deep link and the deep-link query of the page
 * we are staying on.
 *
 * `hashForSection('resources')` collapses to `console/resources`, which would
 * silently reset the tab on mount. The third segment is reserved for resource
 * tabs, so keep it when it names a known tab.
 *
 * The query segment is kept only when the current hash already sits under the
 * target section (`workbench/tasks?project=…`, `workbench/space/!room?q=…`):
 * the shell rewrites the hash on every section change, and dropping a query
 * that belongs to the page we land on is what killed the C-2 / B-1 deep links
 * on reload. A query from a different section is dropped instead of drifting
 * onto an unrelated surface.
 */
export function hashForActiveSection(sectionId: string, currentHash: string): string {
  const canonical = hashForSection(sectionId);
  const raw = currentHash.replace(/^#/, '');
  const sep = raw.indexOf('?');
  const path = sep === -1 ? raw : raw.slice(0, sep);
  const query = sep === -1 ? '' : raw.slice(sep);
  // Preserve resource selection while normalizing old merged-page bookmarks.
  const resolved = resolveHash(raw, () => true);
  if (sectionId === 'tasks' && resolved?.taskId) return canonical;
  if (['workers', 'teams', 'platform-assistant-settings'].includes(sectionId) && resolved?.section === sectionId) {
    const params = new URLSearchParams(resolved.params);
    params.delete('tab');
    return canonical + (params.size ? `?${params}` : '');
  }
  const keep = query && (path === canonical || path.startsWith(`${canonical}/`)) ? query : '';

  if (sectionId === 'team-agents') {
    // Legacy workers/teams hashes must keep their page tab when the shell
    // rewrites the URL to the canonical merged route (otherwise a
    // notification pointing at `#console/resources/workers` would land on
    // the teams tab).
    const legacyTab =
      LEGACY_TEAM_AGENTS_TAB[path] ??
      LEGACY_TEAM_AGENTS_TAB[/^console\/resources\/(workers|teams)$/.exec(path)?.[1] ?? ''];
    const tab = (new URLSearchParams(query).get('tab') ?? legacyTab) as TeamAgentsTab | undefined;
    return tab && TEAM_AGENTS_TABS.includes(tab) ? `${canonical}?tab=${tab}` : canonical;
  }

  if (sectionId !== 'resources') return canonical + keep;

  const match = /^console\/resources\/([^/]+)$/.exec(path);
  return match && (RESOURCE_TABS as readonly string[]).includes(match[1])
    ? path + keep
    : canonical + keep;
}

/**
 * Resolve a raw hash fragment (no leading '#') to a navigation target.
 * Accepts layered hashes, legacy flat hashes and plugin route hashes.
 * Returns null for unknown hashes so callers can apply their own fallback.
 */
export function resolveHash(
  hash: string,
  isKnownSection: (_section: string) => boolean
): ResolvedHash | null {
  if (!hash) return null;

  // Plugin routes keep their flat `plugin-route:<pluginId>/<routeId>` form —
  // plugin ids look like hash fragments already and survive the round trip.
  if (hash.startsWith('plugin-route:')) {
    return isKnownSection(hash) ? { section: hash } : null;
  }

  if (isLayeredHash(hash)) {
    return resolveLayeredHash(hash);
  }

  const legacy = LEGACY_HASH_TO_SECTION[hash];
  if (legacy && isKnownSection(legacy)) {
    return { section: legacy };
  }
  return null;
}

function resolveLayeredHash(hash: string): ResolvedHash | null {
  const [path, query] = hash.split('?');
  const segments = path.split('/').filter(Boolean);
  const params = query ? new URLSearchParams(query) : undefined;
  let roomId = segments[2];
  try {
    if (roomId) roomId = decodeURIComponent(roomId);
  } catch {
    return null;
  }

  // Workbench: space (chat) / tasks (+ artifacts, coding-runs) / loop
  if (segments[0] === 'workbench') {
    if (path === 'workbench/assistant/settings') return { section: 'platform-assistant-settings', params };
    if (segments[1] === 'me') return { section: 'my-workbench' };
    if (segments[1] === 'teams') return { section: 'my-teams', roomId, params };
    if (segments[1] === 'space') {
      // `workbench/space` or `workbench/space/<roomId>`
      return { section: 'chat', roomId, params };
    }
    if (segments[1] === 'tasks') {
      if (segments.length === 4 && segments[3] === 'collaboration' && roomId && params?.get('room')) {
        return { section: 'chat', taskId: roomId, roomId: params.get('room')!, params };
      }
      if (segments[2] === 'artifacts') return { section: 'artifacts', params };
      if (segments[2] === 'coding-runs') return { section: 'coding-runs', params };
      return { section: 'tasks', params };
    }
    // P1 loop: official section (F5.2-F5.5 author canvas/template library).
    if (segments[1] === 'loop') return { section: 'loops', params };
    return null;
  }

  // Console: resources / governance / system
  if (segments[0] === 'console') {
    // Old merged-page links keep the selected resource on the separate pages.
    if (path === 'console/resources/team-agents') {
      const section = params?.has('manager') ? 'platform-assistant-settings'
        : params?.get('tab') === 'agents' || params?.has('agent') ? 'workers' : 'teams';
      return { section, params };
    }
    const consoleMap: Record<string, string> = {
      'resources': 'workers',
      'resources/workers': 'workers',
      'resources/teams': 'teams',
      'resources/humans': 'humans',
      'resources/managers': 'platform-assistant-settings',
      'resources/skills': 'skills',
      'resources/models': 'models',
      'resources/tools': 'tools',
      'resources/knowledge': 'knowledge',
      'governance/audit': 'audit',
      'governance/tracing': 'tracing',
      'governance/monitoring': 'plugin-route:monitor-panel/monitor',
      'system/overview': 'overview',
    };
    const sub = segments.slice(1).join('/');
    const section = consoleMap[sub];
    if (!section) return null;
    return { section, params };
  }

  return null;
}

/**
 * True when the stored section id predates the layered hash scheme and
 * therefore needs a one-time URL normalization (replaceState).
 */
export function needsHashNormalization(hash: string): boolean {
  if (!hash) return false;
  if (hash.startsWith('plugin-route:')) return false;
  return !isLayeredHash(hash);
}
