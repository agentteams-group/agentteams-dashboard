'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  Bot,
  ChevronDown,
  ChevronRight,
  Crown,
  Info,
  Plus,
  Users,
} from 'lucide-react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { ApiErrorState } from '@/components/dashboard/api-error-state';
import { SectionHeader } from '@/components/dashboard/section-header';
import { StatusDot } from '@/components/dashboard/status-dot';
import { WorkerSessionDot } from '@/components/worker-session-dot';
import { useCreateTeam, useCreateWorker } from '@/hooks/use-agentteams-mutations';
import { useManagers } from '@/hooks/use-agentteams-managers';
import { useModelSelection } from '@/hooks/use-model-selection';
import { useTeams } from '@/hooks/use-agentteams-teams';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { useHumans } from '@/hooks/use-agentteams-humans';
import { useWorkerSessionState } from '@/hooks/use-worker-session-state';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useSearch } from '@/lib/search-context';
import { currentHashParams, hashForSection } from '@/lib/nav-hash';
import { agentteamsApi, teamHumanMembers } from '@/lib/agentteams-api';
import { isDesktopHover, isComposing } from '@/lib/desktop-interactions';
import type {
  CreateTeamRequest,
  CreateWorkerRequest,
  ManagerResponse,
  TeamResponse,
  WorkerResponse,
} from '@/lib/agentteams-api';
import { TeamCreateDialog } from '../teams/team-create-dialog';
import { MillforgeDialog } from '../teams/millforge/millforge-dialog';
import { standaloneWorkers as computeStandaloneWorkers } from '../teams/team-drawer-logic';
import { WorkerCreateDialog } from '../workers/worker-create-dialog';
import { InteractiveTeamTopology } from './interactive-team-topology';
import { EntityInspector, type EntityInspectorEntity } from './entity-inspector';
import { drawerDismissGuards } from './drawer-dismiss-guards';
import { EntitySectionDialogs } from './entity-inspector-sections';
import {
  compareTeamRows,
  filterTeamRows,
  leaderWorker,
  layoutForWidth,
  shellGridClass,
  teamAgentCounts,
  teamAgentsInitialIntentFromHash,
  teamMembers,
  type TeamAgentRow,
  type TeamAgentsInitialIntent,
  type TeamAgentsLayout,
} from './team-agents-logic';
import { $t } from '@/lib/i18n';

const EMPTY_TEAM: CreateTeamRequest = { name: '', leader: { name: '' }, workerNames: [] };
const EMPTY_WORKER: CreateWorkerRequest = { name: '', runtime: 'codex' };

/**
 * Unified selection (#233 F1: no tabs, no "select -> drawer" path): whoever is clicked in the list/topology,
 * the large detail dialog hosts their one and only panel (TeamSettingsPanel / WorkerDetailPanel /
 * ManagerDetailPanel, single implementation).
 */
type TeamAgentsSelection =
  | { kind: 'manager'; name: string }
  | { kind: 'team'; name: string }
  | { kind: 'worker'; name: string };

/**
 * R4 deep-link compatibility: the workbench can be mounted from four section ids (team-agents / resources /
 * workers / teams). The incoming id is captured from the hash on mount and later hash writes are based on it,
 * so that motion.div key={activeSection} does not switch because of our writes and remount the whole tree,
 * wiping the initial selection.
 */
function workbenchSectionIdFromHash(hash: string): string {
  const path = hash.replace(/^#/, '').split('?')[0];
  if (path === 'workers' || path === 'console/resources/workers') return 'workers';
  if (path === 'teams' || path === 'console/resources/teams') return 'teams';
  if (path === 'console/resources') return 'resources';
  return 'team-agents';
}

/**
 * A2 container-width breakpoints: ResizeObserver measures the shell width (not window.innerWidth;
 * the two differ when the sidebar is collapsed or the container width is capped). jsdom has no ResizeObserver -> fall back
 * to window width + a resize listener.
 */
function useTeamAgentsLayout<T extends HTMLElement>(containerRef: React.RefObject<T | null>): TeamAgentsLayout {
  // The SSR first frame is fixed to triple (server/client agree); after mount it switches by measured width.
  const [layout, setLayout] = useState<TeamAgentsLayout>('triple');
  useEffect(() => {
    const node = containerRef.current;
    if (typeof ResizeObserver === 'undefined' || !node) {
      const sync = () => setLayout(layoutForWidth(window.innerWidth));
      sync();
      window.addEventListener('resize', sync);
      return () => window.removeEventListener('resize', sync);
    }
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) setLayout(layoutForWidth(entry.contentRect.width));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [containerRef]);
  return layout;
}

/**
 * Team row "pending decisions" count (A1): the plugin uses one aggregate request (attentionPendingByRoom),
 * while the Dashboard proxy only has per-team GET /teams/{name}/attention: lazy per-team queries,
 * 30s cache without polling; 404 (old controller not deployed) = no data, the whole badge is hidden (honest degradation).
 */
function useTeamAttentionCount(teamName: string): number {
  const { data } = useQuery({
    queryKey: ['agentteams-team-attention', teamName],
    queryFn: () => agentteamsApi.getTeamAttention(teamName),
    enabled: Boolean(teamName),
    staleTime: 30_000,
    retry: 1,
    throwOnError: false,
  });
  return data?.count ?? 0;
}

function Pane({
  label,
  children,
  className = '',
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-label={label}
      className={`flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border bg-card ${className}`}
    >
      {children}
    </section>
  );
}

function PaneHeader({ title, meta }: { title: string; meta?: string }) {
  return (
    <div className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2">
      <h2 className="truncate text-sm font-semibold">{title}</h2>
      {meta && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{meta}</span>}
    </div>
  );
}

/** A2: Manager row (the "same level" as teams; purple M avatar + runtime·model + status light). */
function ManagerRow({
  manager,
  selected,
  onSelect,
}: {
  manager: ManagerResponse;
  selected: boolean;
  onSelect: (_manager: ManagerResponse) => void;
}) {
  return (
    <button
      type="button"
      data-manager-name={manager.name}
      aria-current={selected ? 'true' : undefined}
      onClick={() => onSelect(manager)}
      className={`flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
        selected
          ? 'border-border bg-secondary'
          : 'border-border/60 bg-muted/20 hover:bg-muted/50'
      }`}
    >
      <Avatar className="size-7 shrink-0 rounded-md">
        <AvatarFallback className="rounded-md bg-[var(--action-primary)] text-[var(--action-primary-foreground)]">
          <Crown className="size-3.5" aria-hidden="true" />
        </AvatarFallback>
      </Avatar>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-xs font-semibold hover:underline">{manager.name}</span>
          <Badge
            variant="outline"
            className="shrink-0 border-border bg-muted/40 text-xs text-muted-foreground"
          >
            {$t('components.dashboard.sections.team-agents.team-agents-workbench.ManagerRow.1')}
          </Badge>
        </span>
        <span className="truncate text-xs text-muted-foreground">
          {manager.runtime || 'qwenpaw'} · {manager.model || '-'}
        </span>
      </span>
      <StatusDot phase={manager.state} />
    </button>
  );
}

/**
 * A1: team row: avatar (falls back to leader initial) + name + leader session light (A5) +
 * pending-decision badge + member/sleeping/error counts + matched-member hint + selected state.
 */
function TeamListRow({
  row,
  workers,
  humanCount,
  selected,
  onSelect,
  onPreview,
}: {
  row: TeamAgentRow;
  workers: WorkerResponse[] | undefined;
  humanCount: number;
  selected: boolean;
  onSelect: (_team: TeamResponse) => void;
  onPreview?: (_team: TeamResponse) => void;
}) {
  const { team, matchedMembers } = row;
  const members = useMemo(() => teamMembers(team, workers), [team, workers]);
  const counts = useMemo(() => teamAgentCounts(members), [members]);
  const leader = useMemo(() => leaderWorker(team, workers), [team, workers]);
  const attentionCount = useTeamAttentionCount(team.name);
  const previewTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelPreview = () => { if (previewTimer.current) clearTimeout(previewTimer.current); };
  useEffect(() => () => { if (previewTimer.current) clearTimeout(previewTimer.current); }, []);

  return (
    <li className="min-w-0">
      <button
        type="button"
        aria-current={selected ? 'true' : undefined}
        onPointerEnter={event => {
          if (!onPreview || !isDesktopHover(event)) return;
          cancelPreview();
          previewTimer.current = setTimeout(() => { if (!isComposing()) onPreview(team); }, 140);
        }}
        onPointerLeave={cancelPreview}
        onPointerDown={cancelPreview}
        onClick={() => { cancelPreview(); onSelect(team); }}
        className={`flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
          selected ? 'bg-primary/10' : 'hover:bg-muted/50'
        }`}
      >
        <Avatar className="size-7 shrink-0">
          <AvatarFallback className="bg-muted text-xs">
            {leader ? leader.name.slice(0, 1).toUpperCase() : <Users className="size-3.5" aria-hidden="true" />}
          </AvatarFallback>
        </Avatar>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-xs font-medium hover:underline" title={team.teamName || team.name}>
              {team.teamName || team.name}
            </span>
            <StatusDot phase={team.phase} />
            {attentionCount > 0 && (
              <Badge
                variant="outline"
                className="shrink-0 border-amber-500/40 bg-amber-500/10 text-xs text-amber-600 dark:text-amber-400"
              >
                {$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamListRow.1', attentionCount)}
              </Badge>
            )}
            {counts.sleeping > 0 && (
              <Badge variant="outline" className="shrink-0 px-1.5 text-xs">
                {$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamListRow.2', counts.sleeping)}
              </Badge>
            )}
            {counts.abnormal > 0 && (
              <Badge
                variant="outline"
                className="shrink-0 border-destructive/40 bg-destructive/10 px-1.5 text-xs text-destructive"
              >
                {$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamListRow.3', counts.abnormal)}
              </Badge>
            )}
            {matchedMembers.length > 0 && (
              <span className="min-w-0 truncate text-xs text-primary" title={$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamListRow.5', matchedMembers.join($t('components.dashboard.sections.team-agents.team-agents-workbench.TeamListRow.4')))}>
                {$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamListRow.7', matchedMembers.join($t('components.dashboard.sections.team-agents.team-agents-workbench.TeamListRow.6')))}
              </span>
            )}
          </span>
          <span className="flex min-w-0 items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground">
            <span className="min-w-0 truncate hover:underline" title={team.name}>{team.name}</span>
            <span className="shrink-0">{$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamListRow.8', humanCount, counts.total)}</span>
          </span>
        </span>
      </button>
    </li>
  );
}

/** A5: standalone Worker row (session light before the name; not rendered if not derived). */
function StandaloneWorkerRow({
  worker,
  selected,
  onSelect,
}: {
  worker: WorkerResponse;
  selected: boolean;
  onSelect: (_worker: WorkerResponse) => void;
}) {
  const sessionState = useWorkerSessionState({
    matrixUserID: worker.matrixUserID,
    roomID: worker.roomID,
    phase: worker.phase,
  });
  return (
    <button
      type="button"
      aria-current={selected ? 'true' : undefined}
      onClick={() => onSelect(worker)}
      className={`flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
        selected ? 'bg-primary/10' : 'hover:bg-muted/50'
      }`}
    >
      {worker.matrixUserID ? <WorkerSessionDot state={sessionState} /> : null}
      <span className="min-w-0 truncate text-foreground">{worker.name}</span>
    </button>
  );
}

/** A4: collapsible "智能体（N）" row at the bottom of the list (empty = not rendered). */
function StandaloneWorkersRow({
  workers,
  selectedName,
  expanded,
  onToggle,
  onSelect,
}: {
  workers: WorkerResponse[];
  selectedName: string | null;
  expanded: boolean;
  onToggle: () => void;
  onSelect: (_worker: WorkerResponse) => void;
}) {
  return (
    <div className="rounded-lg border border-dashed p-1">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={onToggle}
        className="flex min-h-11 w-full cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-left text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <span className="min-w-0 truncate">{$t('components.dashboard.sections.team-agents.team-agents-workbench.StandaloneWorkersRow.1', workers.length)}</span>
        {expanded ? (
          <ChevronDown className="ml-auto size-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <ChevronRight className="ml-auto size-3.5 shrink-0" aria-hidden="true" />
        )}
      </button>
      {expanded && (
        <div className="space-y-0.5 p-1.5">
          <p className="px-1 text-xs text-muted-foreground">
            {$t('components.dashboard.sections.team-agents.team-agents-workbench.StandaloneWorkersRow.2')}
          </p>
          {workers.map((worker) => (
            <StandaloneWorkerRow
              key={worker.name}
              worker={worker}
              selected={selectedName === worker.name}
              onSelect={onSelect}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** Middle-column context card when an agent not in any team is selected (replaces the "team does not exist" empty state). */
function StandaloneWorkerContextCard({ name, onBack }: { name: string; onBack: () => void }) {
  return (
    <div className="space-y-2.5 p-3">
      <div className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{name}</span>
        <Badge variant="outline" className="shrink-0 text-xs">
          {$t('components.dashboard.sections.team-agents.team-agents-workbench.StandaloneWorkerContextCard.1')}
        </Badge>
      </div>
      <div className="flex items-start gap-2 rounded-md border bg-muted/20 p-2 text-xs">
        <Info className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <p className="min-w-0">
          {$t('components.dashboard.sections.team-agents.team-agents-workbench.StandaloneWorkerContextCard.2')}
          <span className="mt-1 block text-muted-foreground">
            {$t('components.dashboard.sections.team-agents.team-agents-workbench.StandaloneWorkerContextCard.3')}
          </span>
        </p>
      </div>
      <Button size="sm" variant="outline" className="min-h-11 text-xs sm:min-h-9" onClick={onBack}>
        {$t('components.dashboard.sections.team-agents.team-agents-workbench.StandaloneWorkerContextCard.4')}
      </Button>
    </div>
  );
}

/** A6: the selected item has vanished from the data (renamed/deleted after refresh) -> fallback guidance. */
function StaleSelectionState({
  text,
  buttonLabel,
  onBack,
}: {
  text: string;
  buttonLabel: string;
  onBack: () => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-4 text-center">
      <AlertTriangle className="size-5 text-muted-foreground" aria-hidden="true" />
      <p className="text-xs text-muted-foreground">{text}</p>
      <Button size="sm" variant="outline" className="min-h-11 text-xs sm:min-h-9" onClick={onBack}>
        {buttonLabel}
      </Button>
    </div>
  );
}

/**
 * "Teams and agents" workbench (#233 three-column workbench minus the right detail column + R2 large detail dialog).
 *
 * List (F1, no tabs): Manager row (visible to L1 only) + team rows (sorted by leader name) +
 * collapsible "agents" row at the bottom; middle = InteractiveTeamTopology.
 * Details no longer take a column: teams (topology header gear -> dispatched by layout: multi-column selects, single-column opens a dialog),
 * agents (topology member row / agent row) and Managers (Manager row in the list) each open
 * an adaptive large dialog hosting the current main-version panel (see *-detail-dialog.tsx).
 * At the dual breakpoint the Inspector is a real right-side Sheet drawer (R3: Esc / overlay only close the drawer,
 * keeping the selection; URL ?inspect=1 reflects open/closed).
 *
 * Layout: >=1024 two columns (list + topology); narrow <1024 single column, switching list <-> topology
 * (return via "团队列表" inside the topology).
 */
export function TeamAgentsWorkbench({ toolbar, extraActions, search = '' }: { toolbar?: ReactNode; extraActions?: ReactNode; search?: string } = {}) {
  const { data: teams, isLoading, isError, refetch, isRefetching } = useTeams();
  const { data: workers } = useWorkers();
  const { data: managers } = useManagers();
  const { searchQuery: workspaceSearch } = useSearch();
  const searchQuery = `${workspaceSearch} ${search}`.trim();
  const { isConnected, userLevel } = useAgentTeamsStore();
  const { data: humans = [] } = useHumans();
  const [teamPage] = useState(() => typeof window !== 'undefined' && workbenchSectionIdFromHash(window.location.hash) === 'teams');
  const { options: modelOptions, sessionIssue, isLoading: modelsLoading } = useModelSelection();
  const queryClient = useQueryClient();
  const reduceMotion = useReducedMotion();
  // A2: the shell itself is the measured container (breakpoints follow container width, not window).
  const shellRef = useRef<HTMLDivElement>(null);
  const layout = useTeamAgentsLayout(shellRef);

  const createTeam = useCreateTeam();
  const createWorker = useCreateWorker();

  // A7: old ?tab= / workers / teams deep links -> one-off initial selection intent (no tab UI).
  const initialIntent = useRef<TeamAgentsInitialIntent>(
    typeof window === 'undefined' ? 'teams' : teamAgentsInitialIntentFromHash(window.location.hash),
  );
  // Deep-link params consumed by this page (?team= / ?agent= / ?edit=). Captured once on the first frame,
  // before any hash sync write strips them.
  const initialParams = useRef<URLSearchParams | null | undefined>(undefined);
  if (initialParams.current === undefined) {
    initialParams.current = typeof window === 'undefined' ? null : currentHashParams();
  }
  const initialApplied = useRef(false);
  // R4: which of the four workbench ids we came in through (see workbenchSectionIdFromHash).
  const sectionId = useRef<string | null>(null);
  if (sectionId.current === null) {
    sectionId.current =
      typeof window === 'undefined' ? 'team-agents' : workbenchSectionIdFromHash(window.location.hash);
  }

  // A4: latest-state refs: the hashchange listener is bound once and reads these refs instead of stale closure
  // values to detect "echo of our own write" (derived state === current state -> no-op).
  // Assigned after the state declarations below (avoids TDZ).
  const selectionRef = useRef<TeamAgentsSelection | null>(null);
  const detailOpenRef = useRef(false);
  const dialogPanelRef = useRef<string | null>(null);
  const layoutRef = useRef<TeamAgentsLayout>('triple');
  const standaloneRef = useRef<WorkerResponse[]>([]);
  const drawerOpenRef = useRef(false);

  const [selection, setSelection] = useState<TeamAgentsSelection | null>(null);
  const [narrowView, setNarrowView] = useState<'list' | 'topology'>('list');
  const [standaloneExpanded, setStandaloneExpanded] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  // A3: section id the current large dialog should open directly (Inspector section button / single gear writes 'basic',
  // deep link ?panel= writes it); null = dialog lands on the panel's default section.
  const [dialogPanel, setDialogPanel] = useState<string | null>(null);
  const [inlineTeamPanel, setInlineTeamPanel] = useState<{ name: string; panel: string } | null>(null);
  // Agent / Manager detail drawer in dual; team info is always edited in the middle column.
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [createTeamOpen, setCreateTeamOpen] = useState(false);
  const [newTeam, setNewTeam] = useState<CreateTeamRequest>(EMPTY_TEAM);
  const [createWorkerOpen, setCreateWorkerOpen] = useState(false);
  const [newWorker, setNewWorker] = useState<CreateWorkerRequest>(EMPTY_WORKER);
  const [millforgeTeam, setMillforgeTeam] = useState<TeamResponse | null>(null);

  // A4: ref sync (for the hashchange listener to read latest values). React Compiler rules forbid writing refs during render,
  // so it lives in an effect that runs after every render (no dependency array); listeners can only fire after paint.
  useEffect(() => {
    selectionRef.current = selection;
    detailOpenRef.current = detailOpen;
    dialogPanelRef.current = dialogPanel;
    layoutRef.current = layout;
    drawerOpenRef.current = drawerOpen;
  });

  // Apply the initial selection once data arrives: ?manager= > ?agent= > ?team= deep links take priority
  // (#251 "selected resource and edit intent" + A5 manager deep link), then fall back by intent
  // (teams -> first team; agents -> expand the standalone row and select the first standalone Worker).
  // With edit=true, also record ?panel= to open the section directly (A3).
  useEffect(() => {
    if (initialApplied.current || !teams) return;
    const params = initialParams.current ?? undefined;
    const managerParam = params?.get('manager');
    const teamParam = params?.get('team');
    const agentParam = params?.get('agent');
    const editIntent = params?.get('edit') === 'true';
    const panelParam = params?.get('panel');

    if (managerParam && (managers ?? []).some((item) => item.name === managerParam)) {
      setSelection({ kind: 'manager', name: managerParam });
      if (editIntent) {
        setDialogPanel(panelParam ?? null);
        setDetailOpen(true);
      }
      initialApplied.current = true;
      return;
    }
    if (teamParam && teams.some((team) => team.name === teamParam)) {
      setSelection({ kind: 'team', name: teamParam });
      if (editIntent) {
        setInlineTeamPanel({ name: teamParam, panel: panelParam ?? 'settings' });
      }
      initialApplied.current = true;
      return;
    }
    if (agentParam && (workers ?? []).some((item) => item.name === agentParam)) {
      const isStandalone = computeStandaloneWorkers(teams, workers ?? []).some(
        (item) => item.name === agentParam,
      );
      if (isStandalone) setStandaloneExpanded(true);
      setSelection({ kind: 'worker', name: agentParam });
      if (editIntent) {
        setDialogPanel(panelParam ?? null);
        setDetailOpen(true);
      }
      initialApplied.current = true;
      return;
    }

    const intent = initialIntent.current;
    if (intent === 'agents') {
      if (!workers) return;
      const first = computeStandaloneWorkers(teams, workers)[0] ?? workers[0];
      if (!first) {
        initialApplied.current = true;
        return;
      }
      setStandaloneExpanded(true);
      setSelection({ kind: 'worker', name: first.name });
      initialApplied.current = true;
      return;
    }
    const first = teams[0];
    if (!first) {
      initialApplied.current = true;
      return;
    }
    setSelection({ kind: 'team', name: first.name });
    initialApplied.current = true;
  }, [teams, workers, managers]);

  // A4: single write entry for URL state: selection / dialog / section changes -> hash.
  // Based on the incoming id (see sectionId): ?tab= keeps the tab intent of the initial deep link,
  // ?view=topology keeps its view intent (the team page topology view renders this workbench full page),
  // team / agent / manager params follow the selection, edit / panel follow the dialog.
  // Do not write before the initial deep link is consumed (avoids erasing unread params).
  useEffect(() => {
    if (typeof window === 'undefined' || !initialApplied.current) return;
    const base = hashForSection(sectionId.current ?? 'team-agents');
    const params = new URLSearchParams();
    const initialTab = initialParams.current?.get('tab') ?? null;
    if (initialTab) params.set('tab', initialTab);
    const initialView = initialParams.current?.get('view') ?? null;
    if (initialView === 'topology') params.set('view', 'topology');
    if (selection) {
      if (selection.kind === 'team') params.set('team', selection.name);
      else if (selection.kind === 'worker') params.set('agent', selection.name);
      else params.set('manager', selection.name);
    }
    if (selection?.kind === 'team' && inlineTeamPanel?.name === selection.name) {
      params.set('edit', 'true');
      params.set('panel', inlineTeamPanel.panel === 'settings' ? 'basic' : inlineTeamPanel.panel);
    } else if (selection && detailOpen) {
      params.set('edit', 'true');
      if (dialogPanel) params.set('panel', dialogPanel);
    }
    // R3: ?inspect=1 reflects the dual drawer open/closed (restorable by refresh / back-forward).
    if (selection && selection.kind !== 'team' && layout === 'dual' && drawerOpen) params.set('inspect', '1');
    const next = params.size > 0 ? `${base}?${params.toString()}` : base;
    if (window.location.hash !== `#${next}`) window.location.hash = next;
  }, [selection, detailOpen, dialogPanel, layout, drawerOpen, inlineTeamPanel]);

  // A4: external hash changes (back / forward, search deep link, cross-component navigation) -> restore selection
  // and dialog state. Echoes of our own writes (derived state === current state) are no-ops, so no loop.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    // Hash paths that reach the workbench (canonical merged page / standalone workers / teams pages /
    // bare console/resources / old flat paths).
    const WORKBENCH_HASH_PATHS = new Set([
      'console/resources/team-agents',
      'console/resources/workers',
      'console/resources/teams',
      'console/resources',
      'workers',
      'teams',
    ]);
    const onHashChange = () => {
      const raw = window.location.hash.replace(/^#/, '');
      const sep = raw.indexOf('?');
      const path = sep === -1 ? raw : raw.slice(0, sep);
      if (!WORKBENCH_HASH_PATHS.has(path)) return;
      const params = new URLSearchParams(sep === -1 ? '' : raw.slice(sep + 1));
      const managerName = params.get('manager');
      const agentName = params.get('agent');
      const teamName = params.get('team');
      const editIntent = params.get('edit') === 'true';
      const panel = params.get('panel');
      // Expected selection: manager > agent > team > none (taking those still present in the data).
      let desired: TeamAgentsSelection | null = null;
      if (managerName && (managers ?? []).some((item) => item.name === managerName)) {
        desired = { kind: 'manager', name: managerName };
      } else if (agentName && (workers ?? []).some((item) => item.name === agentName)) {
        desired = { kind: 'worker', name: agentName };
      } else if (teamName && (teams ?? []).some((item) => item.name === teamName)) {
        desired = { kind: 'team', name: teamName };
      }
      const current = selectionRef.current;
      const selectionChanged =
        (desired?.kind ?? null) !== (current?.kind ?? null) ||
        (desired?.name ?? null) !== (current?.name ?? null);
      if (selectionChanged) {
        setSelection(desired);
        // Single column: sync drill-down view (manager -> list, team / worker -> topology,
        // nothing selected -> list).
        if (layoutRef.current === 'single') {
          setNarrowView(desired ? (desired.kind === 'manager' ? 'list' : 'topology') : 'list');
        }
        if (
          desired?.kind === 'worker' &&
          standaloneRef.current.some((item) => item.name === desired.name)
        ) {
          setStandaloneExpanded(true);
        }
      }
      if (desired?.kind === 'team') {
        const nextPanel = editIntent ? { name: desired.name, panel: panel === 'basic' ? 'settings' : panel ?? 'settings' } : null;
        setInlineTeamPanel(previous => previous?.name === nextPanel?.name && previous?.panel === nextPanel?.panel ? previous : nextPanel);
      }
      const openNow = editIntent && desired !== null && desired.kind !== 'team';
      if (
        selectionChanged ||
        openNow !== detailOpenRef.current ||
        (openNow && panel !== dialogPanelRef.current)
      ) {
        setDetailOpen(openNow);
        setDialogPanel(openNow ? panel : null);
      }
      // R3: ?inspect=1 -> dual drawer open/closed (on an echo of our own write both values are equal -> no-op).
      // B: while the section dialog is open (edit=true) do not close the drawer based on the hash: dialog and drawer coexist,
      // otherwise the second URL write (selection first, panel added later) would make the echo close the drawer by mistake.
      const inspectNow =
        layoutRef.current === 'dual' && desired !== null && params.get('inspect') === '1';
      if (!editIntent && inspectNow !== drawerOpenRef.current) setDrawerOpen(inspectNow);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [teams, workers, managers]);

  // Agent / Manager show details after selection is kept; team preview only drives the middle topology.
  useEffect(() => {
    if (layout === 'dual' && selection !== null && selection.kind !== 'team') setDrawerOpen(true);
  }, [layout, selection]);

  const refresh = useCallback(() => {
    void refetch();
    void queryClient.invalidateQueries({ queryKey: ['agentteams-workers'] });
  }, [queryClient, refetch]);

  const teamRows = useMemo(() => {
    const rows = filterTeamRows(teams, workers, searchQuery);
    return [...rows].sort((a, b) => compareTeamRows(a, b, workers));
  }, [teams, workers, searchQuery]);

  const standalone = useMemo(
    () => computeStandaloneWorkers(teams, workers),
    [teams, workers],
  );
  useEffect(() => {
    standaloneRef.current = standalone;
  });

  const selectedTeam = useMemo(
    () =>
      selection?.kind === 'team'
        ? (teams ?? []).find((team) => team.name === selection.name) ?? null
        : null,
    [teams, selection],
  );
  const selectedWorker = useMemo(
    () =>
      selection?.kind === 'worker'
        ? (workers ?? []).find((item) => item.name === selection.name) ?? null
        : null,
    [workers, selection],
  );
  const selectedManager = useMemo(
    () =>
      selection?.kind === 'manager'
        ? (managers ?? []).find((item) => item.name === selection.name) ?? null
        : null,
    [managers, selection],
  );

  // A3 right column: entity resolved from the current selection; unresolvable = not-selected placeholder.
  const inspectorEntity = useMemo<EntityInspectorEntity | null>(() => {
    if (selection?.kind === 'team' && selectedTeam) return { kind: 'team', team: selectedTeam };
    if (selection?.kind === 'worker' && selectedWorker) {
      const homeTeam =
        (teams ?? []).find(
          (team) => team.name === selectedWorker.team || team.teamName === selectedWorker.team,
        ) ?? null;
      return { kind: 'worker', worker: selectedWorker, homeTeam };
    }
    if (selection?.kind === 'manager' && selectedManager) {
      return { kind: 'manager', manager: selectedManager };
    }
    return null;
  }, [selection, selectedTeam, selectedWorker, selectedManager, teams]);

  // Behavior matrix (A2/A3): multi-column (triple / triple-compact / dual) row click =
  // select only (right Inspector takes over details, no large dialog); single column (single) = original
  // drill-down (worker click opens the large dialog; manager click opens it; team click switches to topology).
  const handleSelectTeam = useCallback((team: TeamResponse) => {
    setInlineTeamPanel(null);
    setSelection({ kind: 'team', name: team.name });
    setDialogPanel(null);
    setDrawerOpen(false);
    setDetailOpen(false);
    if (layout === 'single') {
      setNarrowView('topology');
      setDetailOpen(false);
    }
  }, [layout]);

  // Topology member row / standalone Worker row: multi-column = select (shown in Inspector);
  // single column = select + open the large detail dialog.
  const handleOpenWorker = useCallback((worker: WorkerResponse) => {
    setSelection({ kind: 'worker', name: worker.name });
    if (layout === 'single') {
      setNarrowView('topology');
      setDetailOpen(true);
    } else {
      setDetailOpen(false);
      setDialogPanel(null);
    }
  }, [layout]);

  // Team settings expand in place in the middle column, keeping the original panel's config and management abilities.
  const handleTeamSettingsRequest = useCallback(
    (team: TeamResponse) => {
      setSelection({ kind: 'team', name: team.name });
      setInlineTeamPanel({ name: team.name, panel: 'settings' });
      setDrawerOpen(false);
      setDetailOpen(false);
      if (layout === 'single') setNarrowView('topology');
    },
    [layout],
  );

  // Manager row: multi-column = select (shown in Inspector); single column = select + open the large dialog.
  // Do not switch the narrow view; after closing the dialog stay on the list (the topology guide empty state is not a better landing spot).
  const handleSelectManager = useCallback((manager: ManagerResponse) => {
    setSelection({ kind: 'manager', name: manager.name });
    if (layout === 'single') {
      setDetailOpen(true);
    } else {
      setDetailOpen(false);
      setDialogPanel(null);
    }
  }, [layout]);

  // Inspector section button: open the large dialog directly at that section (the write effect puts panel
  // into URL ?panel=, restorable by refresh / back).
  // B: keep / restore the drawer in dual (it remains after the dialog closes, selection not lost).
  const handleOpenSection = useCallback((panel: string) => {
    setDialogPanel(panel);
    setDetailOpen(true);
    if (layout === 'dual') setDrawerOpen(true);
  }, [layout]);

  // Large dialog open state: clear the section on close (the write effect strips edit / panel from the URL).
  const handleDetailOpenChange = useCallback((open: boolean) => {
    setDetailOpen(open);
    if (!open) setDialogPanel(null);
  }, []);

  const clearSelection = useCallback(() => {
    setSelection(null);
    setDetailOpen(false);
    setDialogPanel(null);
    setDrawerOpen(false);
    setNarrowView('list');
  }, []);

  const handleDeleted = useCallback(() => {
    setDetailOpen(false);
    clearSelection();
  }, [clearSelection]);

  const handleCreateTeam = useCallback(() => {
    createTeam.mutate(newTeam, {
      onSuccess: (created) => {
        setCreateTeamOpen(false);
        setNewTeam(EMPTY_TEAM);
        if (created?.name) handleSelectTeam({ name: created.name } as TeamResponse);
      },
    });
  }, [createTeam, newTeam, handleSelectTeam]);

  const handleCreateWorker = useCallback(() => {
    createWorker.mutate(newWorker, {
      onSuccess: (created) => {
        setCreateWorkerOpen(false);
        setNewWorker(EMPTY_WORKER);
        if (created?.name) handleOpenWorker({ name: created.name } as WorkerResponse);
      },
    });
  }, [createWorker, newWorker, handleOpenWorker]);

  if (isError && !isConnected) {
    return <ApiErrorState />;
  }

  const hasSearch = searchQuery.trim().length > 0;
  const narrow = layout === 'single';
  const narrowTopology = narrow && narrowView === 'topology';
  const showList = !narrow || !narrowTopology;
  const showMain = !narrow || narrowTopology;
  // A2: columns determined by breakpoint (dual's Inspector uses a right overlay and takes no grid column).
  const gridClass = shellGridClass(layout);

  const narrowBack = narrow ? () => setNarrowView('list') : undefined;

  // Middle topology: team selected -> that team; member Worker -> its team (row highlighted);
  // standalone Worker -> context card; Manager / none -> guidance.
  let topology: React.ReactNode;
  if (selection?.kind === 'team') {
    topology = selectedTeam ? (
      <InteractiveTeamTopology
        key={selectedTeam.name}
        team={selectedTeam}
        workers={workers}
        searchQuery={searchQuery}
        onOpenWorker={handleOpenWorker}
        onOpenTeamSettings={handleTeamSettingsRequest}
        onOpenMillforge={setMillforgeTeam}
        onOpenMembers={() => setInlineTeamPanel({ name: selectedTeam.name, panel: 'users' })}
        inlinePanel={inlineTeamPanel?.name === selectedTeam.name ? inlineTeamPanel.panel : undefined}
        onCloseInlinePanel={() => setInlineTeamPanel(null)}
        allTeams={teams}
        modelOptions={modelOptions}
        sessionIssue={sessionIssue}
        onChanged={refresh}
        onBack={narrowBack}
        userLevel={userLevel}
        className="h-full"
      />
    ) : (
      <Pane label={$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.1')}>
        <StaleSelectionState
          text={$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.2')}
          buttonLabel={$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.3')}
          onBack={clearSelection}
        />
      </Pane>
    );
  } else if (selection?.kind === 'worker' && selectedWorker) {
    if (standalone.some((item) => item.name === selectedWorker.name)) {
      topology = (
        <Pane label={$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.4')}>
          <StandaloneWorkerContextCard name={selectedWorker.name} onBack={clearSelection} />
        </Pane>
      );
    } else {
      const homeTeam =
        (teams ?? []).find(
          (team) => team.name === selectedWorker.team || team.teamName === selectedWorker.team,
        ) ?? null;
      topology = homeTeam ? (
        <InteractiveTeamTopology
          key={homeTeam.name}
          team={homeTeam}
          workers={workers}
          searchQuery={searchQuery}
          highlightWorkerName={selectedWorker.name}
          onOpenWorker={handleOpenWorker}
          onOpenTeamSettings={handleTeamSettingsRequest}
          onOpenMillforge={setMillforgeTeam}
          onOpenMembers={() => { setSelection({ kind: 'team', name: homeTeam.name }); setDrawerOpen(false); setInlineTeamPanel({ name: homeTeam.name, panel: 'users' }); }}
          inlinePanel={inlineTeamPanel?.name === homeTeam.name ? inlineTeamPanel.panel : undefined}
          onCloseInlinePanel={() => setInlineTeamPanel(null)}
          allTeams={teams}
          modelOptions={modelOptions}
          sessionIssue={sessionIssue}
          onChanged={refresh}
          onBack={narrowBack}
          userLevel={userLevel}
          className="h-full"
        />
      ) : (
        <Pane label={$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.5')}>
          <StaleSelectionState
            text={$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.6')}
            buttonLabel={$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.7')}
            onBack={clearSelection}
          />
        </Pane>
      );
    }
  } else if (selection?.kind === 'worker' && !selectedWorker) {
    topology = (
      <Pane label={$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.8')}>
        <StaleSelectionState
          text={$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.9')}
          buttonLabel={$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.10')}
          onBack={clearSelection}
        />
      </Pane>
    );
  } else {
    topology = (
      <Pane label={$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.11')}>
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 p-4 text-center">
          <p className="text-sm font-semibold">{$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.12')}</p>
          <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.13')}</p>
        </div>
      </Pane>
    );
  }

  const listPane = (
    <Pane label={$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.14')}>
      <PaneHeader
        title={teamPage ? $t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.15') : $t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.16')}
        meta={hasSearch ? `${teamRows.length} / ${teams?.length ?? 0}` : `${teams?.length ?? 0}`}
      />
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overflow-x-hidden p-1.5 custom-scrollbar">
        {isLoading ? (
          <p className="px-2 py-8 text-center text-xs text-muted-foreground">{$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.17')}</p>
        ) : (
          <>
            {!teamPage && managers && managers.length > 0 && (
              <div className="space-y-1 p-1">
                <p className="px-1 text-xs font-semibold text-muted-foreground">{$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.27')}</p>
                {managers.map((manager) => (
                  <ManagerRow
                    key={manager.name}
                    manager={manager}
                    selected={selection?.kind === 'manager' && selection.name === manager.name}
                    onSelect={handleSelectManager}
                  />
                ))}
              </div>
            )}
            {teamRows.length === 0 ? (
              <div className="space-y-2 px-2 py-6 text-center">
                <p className="text-xs text-muted-foreground">
                  {hasSearch ? $t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.18') : $t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.19')}
                </p>
                {!hasSearch && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="min-h-11 text-xs sm:min-h-9"
                    onClick={() => setCreateTeamOpen(true)}
                  >
                    {$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.20')}
                  </Button>
                )}
              </div>
            ) : (
              <ul className="space-y-0.5">
                {teamRows.map((row) => (
                  <TeamListRow
                    key={row.team.name}
                    row={row}
                    humanCount={new Set([
                      ...teamHumanMembers(row.team).map(member => member.name),
                      ...humans.filter(human => human.accessibleTeams?.includes(row.team.name)).map(human => human.name),
                      ...(row.team.admin?.name ? [row.team.admin.name] : []),
                    ]).size}
                    workers={workers}
                    selected={selection?.kind === 'team' && selection.name === row.team.name}
                    onSelect={handleSelectTeam}
                    onPreview={narrow || detailOpen ? undefined : handleSelectTeam}
                  />
                ))}
              </ul>
            )}
            {standalone.length > 0 && (
              <StandaloneWorkersRow
                workers={standalone}
                selectedName={selection?.kind === 'worker' ? selection.name : null}
                expanded={standaloneExpanded}
                onToggle={() => setStandaloneExpanded((value) => !value)}
                onSelect={handleOpenWorker}
              />
            )}
          </>
        )}
      </div>
    </Pane>
  );

  const mainPane = (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <div className="min-h-0 flex-1">{topology}</div>
    </div>
  );

  return (
    <div className="space-y-3" data-testid="team-agents-section" data-layout={layout}>
      <SectionHeader
        title={$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.21')}
        onRefresh={refresh}
        isRefreshing={isRefetching}
        meta={toolbar}
        actions={
          <div className="flex flex-wrap gap-2">
            {extraActions}
            <Button
              size="sm"
              variant="outline"
              className="min-h-11 text-xs sm:min-h-9"
              onClick={() => setCreateWorkerOpen(true)}
            >
              <Bot className="size-3.5" aria-hidden="true" />
              {$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.22')}
            </Button>
            <Button
              size="sm"
              className="min-h-11 text-xs sm:min-h-9"
              onClick={() => setCreateTeamOpen(true)}
            >
              <Plus className="size-3.5" aria-hidden="true" />
              {$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.23')}
            </Button>
          </div>
        }
      />

      <div
        ref={shellRef}
        data-testid="team-agents-shell"
        className={`relative grid h-[calc(100dvh-13rem)] min-h-[420px] w-full min-w-0 gap-3 overflow-x-hidden overflow-y-hidden ${gridClass}`}
      >
        {showList && (
          <motion.div
            key="list-pane"
            className="grid min-h-0 min-w-0"
            initial={reduceMotion ? false : { opacity: 0, x: 2 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.18 }}
          >
            {listPane}
          </motion.div>
        )}
        {showMain && (
          <motion.div
            key="main-pane"
            className={`grid min-h-0 min-w-0 ${selection?.kind === 'team' && (layout === 'triple' || layout === 'triple-compact') ? 'col-span-2' : ''}`}
            initial={reduceMotion ? false : { opacity: 0, x: 2 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.18 }}
          >
            {mainPane}
          </motion.div>
        )}
        {(layout === 'triple' || layout === 'triple-compact') && selection?.kind !== 'team' && (
          <Pane label={$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.24')}>
            <EntityInspector
              entity={inspectorEntity}
              workers={workers ?? []}
              userLevel={userLevel}
              onOpenSection={handleOpenSection}
              onChanged={refresh}
              onDeleted={handleDeleted}
            />
          </Pane>
        )}
        {/* R3: dual right-column Inspector = real Sheet (overlay / slide-in / focus trap / Esc
            and overlay-click close); closing only hides the drawer and keeps the selection, click the same row to reopen. */}
        {layout === 'dual' && (
          <Sheet modal={false} open={drawerOpen && inspectorEntity !== null && selection?.kind !== 'team'} onOpenChange={(open) => setDrawerOpen(open)}>
            <SheetContent
              showCloseButton={false}
              side="right"
              data-testid="inspector-drawer"
              className="w-[min(420px,92vw)] gap-0 p-0 sm:max-w-none"
              // B: while the section dialog is open, focus/outside interaction does not dismiss the drawer (coexists with the dialog).
              {...drawerDismissGuards(detailOpen)}
            >
              <SheetTitle className="sr-only">{$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.25')}</SheetTitle>
              <SheetDescription className="sr-only">{$t('components.dashboard.sections.team-agents.team-agents-workbench.TeamAgentsWorkbench.26')}</SheetDescription>
              {inspectorEntity && (
                <EntityInspector
                  entity={inspectorEntity}
                  workers={workers ?? []}
                  userLevel={userLevel}
                  onOpenSection={handleOpenSection}
                  onChanged={refresh}
                  onDeleted={handleDeleted}
                  onClose={() => setDrawerOpen(false)}
                />
              )}
            </SheetContent>
          </Sheet>
        )}
      </div>

      {/* R3 (non-modal drawer): custom overlay placed outside the shell; clicking it only closes the drawer and keeps the selection.
          data-slot=sheet-overlay matches the Radix Sheet overlay marker (shared by tests/styles). */}
      {layout === 'dual' && drawerOpen && inspectorEntity !== null && selection?.kind !== 'team' && (
        <div
          data-slot="sheet-overlay"
          data-testid="inspector-backdrop"
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-black/20"
          onPointerDown={() => setDrawerOpen(false)}
          onClick={() => setDrawerOpen(false)}
        />
      )}

      <TeamCreateDialog
        open={createTeamOpen}
        onOpenChange={setCreateTeamOpen}
        value={newTeam}
        onChange={setNewTeam}
        isPending={createTeam.isPending}
        onSubmit={handleCreateTeam}
        workers={workers ?? []}
        modelOptions={modelOptions}
        sessionIssue={sessionIssue}
        onWorkerCreated={refresh}
      />

      <WorkerCreateDialog
        open={createWorkerOpen}
        onOpenChange={setCreateWorkerOpen}
        value={newWorker}
        onChange={setNewWorker}
        isPending={createWorker.isPending}
        onSubmit={handleCreateWorker}
        modelOptions={modelOptions}
        sessionIssue={sessionIssue}
        modelsLoading={modelsLoading}
      />

      {/* R2 large detail dialog: hosts the current main-version panel; shell in detail-dialog-shell.tsx.
          A3: initialTab = current section (Inspector section button / gear / deep link ?panel=).
          Wiring extracted into the shared EntitySectionDialogs component (reused by the card edit drawer WorkerDrawer). */}
      <EntitySectionDialogs
        entity={inspectorEntity}
        open={detailOpen}
        initialTab={dialogPanel ?? undefined}
        chrome={layout === 'single' ? 'full' : 'section'}
        modelOptions={modelOptions}
        sessionIssue={sessionIssue}
        userLevel={userLevel}
        allTeams={teams}
        workers={workers ?? []}
        onOpenChange={handleDetailOpenChange}
        onChanged={refresh}
        onDeleted={handleDeleted}
      />

      {millforgeTeam ? (
        <MillforgeDialog
          open
          team={millforgeTeam}
          workers={workers ?? []}
          canInstall={userLevel >= 3}
          modelAliases={modelOptions.map((option) => option.alias)}
          onOpenChange={(open) => !open && setMillforgeTeam(null)}
          onInjected={refresh}
        />
      ) : null}
    </div>
  );
}
