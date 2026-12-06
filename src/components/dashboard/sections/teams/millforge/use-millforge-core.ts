'use client';

// Shared state for the Millforge dialog: the four tabs (inject / custom team / module updates /
// injection history) each hold the same instance: source config → import pack → template spec → compile preview →
// inject → LLM second-pass generation → injection history. Contract aligned with the workbench plugin's useMillforgeCore
// (agentteams_connector/millforge_api.py); the dashboard side only does UI adaptation.

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  agentteamsApi,
  type MillforgeBuildResult,
  type MillforgeInjectionRec,
  type MillforgeInjectRequest,
  type MillforgeInjectResult,
  type MillforgePack,
  type MillforgePackIndex,
  type MillforgeParseResult,
  type MillforgePreflightTarget,
  type MillforgeSource,
  type MillforgeTemplateSpec,
  type TeamResponse,
  type WorkerResponse,
} from '@/lib/agentteams-api';
import { ApiError } from '@/lib/api-error';
import { $t } from '@/lib/i18n';

/** Source Segmented three states (custom = custom_url non-empty; kind keeps the last real value). */
export type MillforgeSourceSeg = 'github' | 'gitcode' | 'custom';

/** Injection mode: mapping = update selected Workers / create = create new Workers and inject. */
export type MillforgeInjectMode = 'mapping' | 'create';

/** create mode row (role_id fixed by the build role; name/role/model editable). */
export interface MillforgeCreateRow {
  key: string;
  role_id: string;
  name: string;
  role: 'team_leader' | 'worker';
  model: string;
}

/** Custom team (describe requirements) form + prompt + LLM JSON validation state. */
export interface MillforgeCustomState {
  members: string;
  task_types: string;
  runtime: string;
  pains: string;
  team_name: string;
  prompt: string;
  promptBusy: boolean;
  promptError: string;
  jsonText: string;
  parseBusy: boolean;
  parseError: string;
  parseResult: MillforgeParseResult | null;
}

const EMPTY_CUSTOM: MillforgeCustomState = {
  members: '',
  task_types: '',
  runtime: '',
  pains: '',
  team_name: '',
  prompt: '',
  promptBusy: false,
  promptError: '',
  jsonText: '',
  parseBusy: false,
  parseError: '',
  parseResult: null,
};

const EMPTY_SPEC: MillforgeTemplateSpec = {
  industry: '',
  domains: [],
  members: { leader: 1, workers: 2, critic: 0 },
};

/**
 * Millforge endpoint error text: when an old Controller lacks these routes (404/405), honestly degrade to
 * "not supported by the controller"; otherwise keep the upstream error body as-is (no detail swallowed).
 */
export function millforgeErrorText(error: unknown): string {
  if (error instanceof ApiError && (error.status === 404 || error.status === 405)) {
    return $t('components.dashboard.sections.teams.millforge.use-millforge-core.millforgeErrorText.1');
  }
  return error instanceof Error ? error.message : String(error);
}

const errText = millforgeErrorText;

/**
 * Compile error prettifying: ApiError messages look like `API Error 422: {…json…}` (assembled by
 * proxyRequest); the 422 detail is the compiler failure object (stage/error/stderr_tail) → readable in sections.
 */
export function formatCompileError(error: unknown): string {
  const raw = errText(error);
  const match = /^(?:API Error|HTTP) \d{3}:\s*([\s\S]*)$/.exec(raw);
  const body = (match ? match[1] : raw).trim();
  if (body.startsWith('{')) {
    try {
      const detail = JSON.parse(body) as Record<string, unknown>;
      const stage = String(detail.stage || '');
      const message = String(detail.error || detail.detail || '');
      const tail = String(detail.stderr_tail || '').trim();
      let out = $t('components.dashboard.sections.teams.millforge.use-millforge-core.formatCompileError.3', stage ? $t('components.dashboard.sections.teams.millforge.use-millforge-core.formatCompileError.1', stage) : '', message ? $t('components.dashboard.sections.teams.millforge.use-millforge-core.formatCompileError.2', message) : '');
      if (tail) out += `\n${tail.slice(-600)}`;
      return out;
    } catch {
      /* Not JSON: return as-is */
    }
  }
  return raw;
}

export type MillforgeCompileOutcome = {
  build: MillforgeBuildResult | null;
  error: string;
};

/** Function signature of doInject (the ref is used for the second call after overwrite confirmation). */
type MillforgeDoInject = (
  _targetTeam: string,
  _overwrite?: boolean,
) => Promise<MillforgeInjectResult | null>;

interface TeamMember {
  name: string;
  role: string;
}

/** Team members (the team CR's leaderName + workerNames; roles taken from the Worker projection). */
function teamMembers(team: TeamResponse, workers: WorkerResponse[]): TeamMember[] {
  const byName = new Map(workers.map((worker) => [worker.name, worker] as const));
  const names = (team.workerNames ?? []).filter((name) => !team.leaderName || name !== team.leaderName);
  const members: TeamMember[] = [];
  if (team.leaderName) {
    members.push({
      name: team.leaderName,
      role: byName.get(team.leaderName)?.role || 'team_leader',
    });
  }
  for (const name of names) {
    members.push({ name, role: byName.get(name)?.role || 'worker' });
  }
  return members;
}

/** Prefill mapping by role: leader role → team_leader member, others → worker members (in order). */
export function buildMapping(
  roles: { role: string; kind: string }[],
  members: TeamMember[],
): Record<string, string> {
  const leaders = members.filter((member) => member.role === 'team_leader');
  const others = members.filter((member) => member.role !== 'team_leader');
  let leaderIndex = 0;
  let workerIndex = 0;
  const mapping: Record<string, string> = {};
  for (const role of roles) {
    if (role.kind === 'leader') {
      const member = leaders[leaderIndex];
      if (member) mapping[role.role] = member.name;
      leaderIndex += 1;
    } else {
      const member = others[workerIndex];
      if (member) mapping[role.role] = member.name;
      workerIndex += 1;
    }
  }
  return mapping;
}

interface UseMillforgeCoreOptions {
  team: TeamResponse;
  workers: WorkerResponse[];
  /** After injection completes (including partial failure; the read-back state is persisted), refresh the team drawer data. */
  onInjected?: () => void;
}

export function useMillforgeCore({ team, workers, onInjected }: UseMillforgeCoreOptions) {
  const teamName = team.name;

  // ── Source config (Segmented switch persists via PUT immediately; text inputs persist on blur) ──
  const [source, setSource] = useState<MillforgeSource | null>(null);
  const [sourceError, setSourceError] = useState('');
  const [ref, setRef] = useState('main');
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const loadSource = useCallback(async () => {
    setSourceError('');
    try {
      setSource(await agentteamsApi.getMillforgeSource());
    } catch (error) {
      setSourceError(errText(error));
    }
  }, []);
  useEffect(() => {
    void loadSource();
  }, [loadSource]);

  // Segmented "user intent": custom takes effect only in local state (can stay even with empty custom_url),
  // and returns to the derived value after a successful persist.
  const [segIntent, setSegIntent] = useState<MillforgeSourceSeg | null>(null);

  const persistSource = useCallback(
    async (patch: { kind?: string; repo?: string; custom_url?: string }) => {
      setSourceError('');
      try {
        setSource(await agentteamsApi.putMillforgeSource(patch));
        setSegIntent(null);
      } catch (error) {
        setSourceError(errText(error));
      }
    },
    [],
  );

  const seg: MillforgeSourceSeg = segIntent
    ?? (source ? (source.custom_url ? 'custom' : source.kind === 'gitcode' ? 'gitcode' : 'github') : 'github');

  const changeSeg = useCallback(
    (next: MillforgeSourceSeg) => {
      if (!source) return;
      if (next === 'custom') {
        // Only switch local intent: with empty custom_url it can still stay on "custom" and show the URL input.
        setSegIntent('custom');
        return;
      }
      void persistSource({ kind: next, custom_url: '' });
    },
    [source, persistSource],
  );

  const persistRepo = useCallback(
    (repo: string) => {
      if (!source) return;
      void persistSource({ kind: source.kind, repo, custom_url: '' });
    },
    [source, persistSource],
  );

  const persistCustomUrl = useCallback(
    (url: string) => {
      if (!source) return;
      // Empty string = clear custom (back to kind+repo derivation): send kind to avoid 400 (current repo value as fallback).
      void persistSource({ kind: source.kind, repo: source.repo, custom_url: url });
    },
    [source, persistSource],
  );

  // ── Import / pack list ──
  const [packs, setPacks] = useState<MillforgePack[]>([]);
  const [packsLoading, setPacksLoading] = useState(true);
  const [packsError, setPacksError] = useState('');
  const [pack, setPack] = useState('');

  const loadPacks = useCallback(async () => {
    setPacksLoading(true);
    setPacksError('');
    try {
      const data = await agentteamsApi.getMillforgePacks();
      setPacks(data.packs ?? []);
    } catch (error) {
      setPacksError(errText(error));
    } finally {
      setPacksLoading(false);
    }
  }, []);
  useEffect(() => {
    void loadPacks();
  }, [loadPacks]);

  // Nothing selected (or the selection was deleted) → auto-select the first (preferring one with a parseable INDEX).
  useEffect(() => {
    setPack((current) => {
      if (packs.length === 0) return '';
      if (packs.some((candidate) => candidate.pack === current)) return current;
      return (packs.find((candidate) => candidate.index && !candidate.parse_error) || packs[0]).pack;
    });
  }, [packs]);

  const activePack: MillforgePack | null = packs.find((candidate) => candidate.pack === pack) ?? null;
  const index: MillforgePackIndex | null = activePack?.index ?? null;

  const doImport = useCallback(async (): Promise<boolean> => {
    setImporting(true);
    setImportMsg(null);
    setSourceError('');
    try {
      const data = await agentteamsApi.importMillforgePack(ref.trim() || 'main');
      setImportMsg({
        ok: true,
        text: $t('components.dashboard.sections.teams.millforge.use-millforge-core.useMillforgeCore.2', data.pack, data.files, String(data.commit || '').slice(0, 7), data.has_compiler ? '' : $t('components.dashboard.sections.teams.millforge.use-millforge-core.useMillforgeCore.1')),
      });
      await loadPacks();
      setPack(data.pack);
      return true;
    } catch (error) {
      const text = errText(error);
      setImportMsg({ ok: false, text });
      setSourceError(text);
      return false;
    } finally {
      setImporting(false);
    }
  }, [ref, loadPacks]);

  // ── Template spec (industry single-select + domains multi-select + whole-team combos + members + lang) ──
  const [spec, setSpec] = useState<MillforgeTemplateSpec>(EMPTY_SPEC);
  const [lang, setLang] = useState<'zh' | 'en'>('zh');
  const [comboWarning, setComboWarning] = useState('');

  const pickCombo = useCallback(
    (comboId: string) => {
      const combo = index?.teams.find((candidate) => candidate.id === comboId) || null;
      if (!combo) {
        setComboWarning('');
        setSpec((previous) => ({ ...previous, team_combo: '' }));
        return;
      }
      const num = (value: string, fallback: number) => {
        const parsed = Number.parseInt(String(value).replace(/\D/g, ''), 10);
        return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
      };
      // Cascade: a combo's domains must belong to the (combo-provided/currently selected) industry;
      // skip validation when INDEX has no industry field (old packs): honest degradation.
      const nextIndustry = combo.industry || spec.industry || '';
      let domains = combo.domains
        ? combo.domains.split(',').map((entry) => entry.trim()).filter(Boolean)
        : spec.domains || [];
      let warning = '';
      const domainEntries = (index?.domain ?? []).filter((entry) => entry.id);
      const hasIndustryInfo = domainEntries.some((entry) => entry.industry);
      if (nextIndustry && hasIndustryInfo && domains.length) {
        const belonging = new Set(
          domainEntries.filter((entry) => entry.industry === nextIndustry).map((entry) => entry.id),
        );
        if (!domains.every((domain) => belonging.has(domain))) {
          domains = [];
          warning = $t('components.dashboard.sections.teams.millforge.use-millforge-core.useMillforgeCore.3');
        }
      }
      setComboWarning(warning);
      setSpec({
        team_combo: combo.id,
        industry: nextIndustry,
        domains,
        members: {
          leader: num(combo.members.leader, spec.members?.leader || 1),
          workers: num(combo.members.workers, spec.members?.workers || 2),
          critic: num(combo.members.critic, spec.members?.critic || 0),
        },
      });
    },
    [index, spec],
  );

  // ── Compile preview ──
  const [build, setBuild] = useState<MillforgeBuildResult | null>(null);
  const [compiling, setCompiling] = useState(false);
  const [compileError, setCompileError] = useState('');

  const compileWithTemplate = useCallback(
    async (targetTeam: string): Promise<MillforgeCompileOutcome> => {
      if (!pack) return { build: null, error: $t('components.dashboard.sections.teams.millforge.use-millforge-core.useMillforgeCore.4') };
      setCompiling(true);
      setCompileError('');
      try {
        const result = await agentteamsApi.compileMillforge({
          pack,
          team: targetTeam,
          lang,
          template: {
            team_combo: spec.team_combo || undefined,
            industry: spec.industry || undefined,
            domains: spec.domains || [],
            members: spec.members || EMPTY_SPEC.members,
          },
        });
        setBuild(result);
        return { build: result, error: '' };
      } catch (error) {
        const message = formatCompileError(error);
        setBuild(null);
        setCompileError(message);
        return { build: null, error: message };
      } finally {
        setCompiling(false);
      }
    },
    [pack, lang, spec],
  );

  const compileWithTeamJson = useCallback(
    async (targetTeam: string, teamJson: Record<string, unknown>): Promise<MillforgeCompileOutcome> => {
      if (!pack) return { build: null, error: $t('components.dashboard.sections.teams.millforge.use-millforge-core.useMillforgeCore.5') };
      setCompiling(true);
      setCompileError('');
      try {
        const result = await agentteamsApi.compileMillforge({
          pack,
          team: targetTeam,
          lang,
          team_json: teamJson,
        });
        setBuild(result);
        return { build: result, error: '' };
      } catch (error) {
        const message = formatCompileError(error);
        setBuild(null);
        setCompileError(message);
        return { build: null, error: message };
      } finally {
        setCompiling(false);
      }
    },
    [pack, lang],
  );

  // ── Inject (mapping / create; per-item results + partial) ──
  const [injectMode, setInjectMode] = useState<MillforgeInjectMode>('mapping');
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [createRows, setCreateRows] = useState<MillforgeCreateRow[]>([]);
  const [applySoul, setApplySoul] = useState(true);
  const [injecting, setInjecting] = useState(false);
  const [injectError, setInjectError] = useState('');
  const [injectResult, setInjectResult] = useState<MillforgeInjectResult | null>(null);
  const [soulConflicts, setSoulConflicts] = useState<MillforgePreflightTarget[] | null>(null);
  const [pendingInjectTeam, setPendingInjectTeam] = useState('');

  const membersRef = useRef<TeamMember[]>([]);
  membersRef.current = teamMembers(team, workers);

  // New build output → initialize mapping by role (prefilled from current team members) / createRows (names left blank).
  useEffect(() => {
    if (!build) {
      setMapping({});
      setCreateRows([]);
      return;
    }
    setMapping(buildMapping(build.roles, membersRef.current));
    setCreateRows(
      build.roles.map((role) => ({
        key: role.role,
        role_id: role.role,
        name: '',
        role: role.kind === 'leader' ? 'team_leader' : 'worker',
        model: '',
      })),
    );
    setInjectResult(null);
    setInjectError('');
  }, [build]);

  const lastInjectedRef = useRef<MillforgeInjectResult | null>(null);
  useEffect(() => {
    if (injectResult && injectResult !== lastInjectedRef.current) {
      lastInjectedRef.current = injectResult;
      onInjected?.();
    }
  }, [injectResult, onInjected]);

  const doInjectRef = useRef<MillforgeDoInject | null>(null);

  const confirmSoulOverwrite = useCallback(async () => {
    const targetTeam = pendingInjectTeam;
    setSoulConflicts(null);
    if (targetTeam) await doInjectRef.current?.(targetTeam, true);
  }, [pendingInjectTeam]);

  const cancelSoulOverwrite = useCallback(() => {
    setSoulConflicts(null);
    setPendingInjectTeam('');
  }, []);

  const rollbackSoul = useCallback(async (worker: string): Promise<boolean> => {
    try {
      const result = await agentteamsApi.rollbackMillforgeSoul(worker);
      return Boolean(result?.verified);
    } catch (error) {
      setInjectError(errText(error));
      return false;
    }
  }, []);

  const doInject = useCallback(
    async (targetTeam: string, overwrite = false): Promise<MillforgeInjectResult | null> => {
      if (!build) return null;
      const coreSkill = false; // Since AgentTeams 1.2.6 core is integrated into TeamHarness; only SOUL is injected
      if (injectMode === 'mapping') {
        const selected: Record<string, string> = {};
        for (const [roleId, worker] of Object.entries(mapping)) {
          const trimmed = (worker || '').trim();
          if (trimmed) selected[roleId] = trimmed;
        }
        if (Object.keys(selected).length === 0) {
          setInjectError($t('components.dashboard.sections.teams.millforge.use-millforge-core.useMillforgeCore.6'));
          return null;
        }
        // Precheck: when the existing SOUL differs from the build, ask the user to confirm first (no silent overwrite).
        if (!overwrite) {
          try {
            const preflight = await agentteamsApi.preflightMillforgeSouls(build.build_id, selected);
            if ((preflight.conflict_count || 0) > 0) {
              setSoulConflicts((preflight.targets || []).filter((target) => target.state === 'differs'));
              setPendingInjectTeam(targetTeam);
              return null;
            }
          } catch {
            /* A failed precheck does not block: the injection side still has the 409 fallback */
          }
        }
        setInjecting(true);
        setInjectError('');
        try {
          const request: MillforgeInjectRequest = {
            build_id: build.build_id,
            team: targetTeam,
            mapping: selected,
            create_workers: [],
            core_skill: coreSkill,
            apply_soul: applySoul,
            overwrite,
          };
          const result = await agentteamsApi.injectMillforge(request);
          setInjectResult(result);
          setSoulConflicts(null);
          return result;
        } catch (error) {
          setInjectError(errText(error));
          return null;
        } finally {
          setInjecting(false);
        }
      }
      const rows = createRows.filter((row) => (row.name || '').trim());
      if (rows.length === 0) {
        setInjectError($t('components.dashboard.sections.teams.millforge.use-millforge-core.useMillforgeCore.7'));
        return null;
      }
      const invalid = rows.filter((row) => !/^[a-z0-9][a-z0-9-]{0,63}$/.test(row.name.trim()));
      if (invalid.length > 0) {
        setInjectError(
          $t('components.dashboard.sections.teams.millforge.use-millforge-core.useMillforgeCore.9', invalid.map((row) => row.name.trim()).join($t('components.dashboard.sections.teams.millforge.use-millforge-core.useMillforgeCore.8'))),
        );
        return null;
      }
      setInjecting(true);
      setInjectError('');
      try {
        const result = await agentteamsApi.injectMillforge({
          build_id: build.build_id,
          team: targetTeam,
          mapping: {},
          create_workers: rows.map((row) => ({
            name: row.name.trim(),
            role_id: row.role_id,
            role: row.role,
            model: (row.model || '').trim() || undefined,
            runtime: 'qwenpaw',
          })),
          core_skill: coreSkill,
          apply_soul: applySoul,
          overwrite,
        });
        setInjectResult(result);
        return result;
      } catch (error) {
        setInjectError(errText(error));
        return null;
      } finally {
        setInjecting(false);
      }
    },
    [build, injectMode, mapping, createRows, applySoul],
  );
  doInjectRef.current = doInject;

  // ── Custom team (describe requirements → prompt → LLM JSON validation) ──
  const [custom, setCustom] = useState<MillforgeCustomState>(EMPTY_CUSTOM);

  const genPrompt = useCallback(async () => {
    if (!pack) {
      setCustom((state) => ({ ...state, promptError: $t('components.dashboard.sections.teams.millforge.use-millforge-core.useMillforgeCore.10') }));
      return;
    }
    setCustom((state) => ({ ...state, promptBusy: true, promptError: '' }));
    try {
      const result = await agentteamsApi.promptMillforge(pack, {
        members: custom.members,
        task_types: custom.task_types,
        runtime: custom.runtime,
        pains: custom.pains,
        team_name: custom.team_name,
      });
      setCustom((state) => ({ ...state, prompt: result.prompt }));
    } catch (error) {
      setCustom((state) => ({ ...state, promptError: errText(error) }));
    } finally {
      setCustom((state) => ({ ...state, promptBusy: false }));
    }
  }, [pack, custom.members, custom.task_types, custom.runtime, custom.pains, custom.team_name]);

  const parseJson = useCallback(async () => {
    if (!pack) {
      setCustom((state) => ({ ...state, parseError: $t('components.dashboard.sections.teams.millforge.use-millforge-core.useMillforgeCore.11') }));
      return;
    }
    if (!(custom.jsonText || '').trim()) {
      setCustom((state) => ({ ...state, parseError: $t('components.dashboard.sections.teams.millforge.use-millforge-core.useMillforgeCore.12') }));
      return;
    }
    setCustom((state) => ({ ...state, parseBusy: true, parseError: '', parseResult: null }));
    try {
      const result = await agentteamsApi.parseMillforgeTeamJson(pack, custom.jsonText);
      setCustom((state) => ({ ...state, parseResult: result }));
    } catch (error) {
      setCustom((state) => ({ ...state, parseError: errText(error) }));
    } finally {
      setCustom((state) => ({ ...state, parseBusy: false }));
    }
  }, [pack, custom.jsonText]);

  // ── Injection history (GET /millforge/injections, keep 50) ──
  const [injections, setInjections] = useState<MillforgeInjectionRec[]>([]);
  const [injLoading, setInjLoading] = useState(false);
  const [injError, setInjError] = useState('');

  const loadInjections = useCallback(async () => {
    setInjLoading(true);
    setInjError('');
    try {
      const data = await agentteamsApi.getMillforgeInjections();
      setInjections(data.injections ?? []);
    } catch (error) {
      setInjections([]);
      setInjError(errText(error));
    } finally {
      setInjLoading(false);
    }
  }, []);
  useEffect(() => {
    void loadInjections();
  }, [loadInjections]);

  return {
    teamName,
    // Source
    source,
    sourceError,
    seg,
    changeSeg,
    persistRepo,
    persistCustomUrl,
    ref,
    setRef,
    importing,
    importMsg,
    doImport,
    loadSource,
    // pack
    packs,
    packsLoading,
    packsError,
    loadPacks,
    pack,
    setPack,
    activePack,
    index,
    // spec
    spec,
    setSpec,
    pickCombo,
    comboWarning,
    setComboWarning,
    lang,
    setLang,
    // Compile
    build,
    compiling,
    compileError,
    compileWithTemplate,
    compileWithTeamJson,
    // Inject
    injectMode,
    setInjectMode,
    mapping,
    setMapping,
    createRows,
    setCreateRows,
    applySoul,
    setApplySoul,
    injecting,
    injectError,
    injectResult,
    doInject,
    soulConflicts,
    confirmSoulOverwrite,
    cancelSoulOverwrite,
    rollbackSoul,
    // Custom
    custom,
    setCustom,
    genPrompt,
    parseJson,
    // History
    injections,
    injLoading,
    injError,
    loadInjections,
  };
}

export type MillforgeCore = ReturnType<typeof useMillforgeCore>;
export type { TeamMember };
