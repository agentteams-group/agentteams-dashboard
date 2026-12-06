'use client';

import { isDesktopHover } from '@/lib/desktop-interactions';

// Knowledge base v3 (9/17 install check decided "follow the plugin", three items: 3D / preview separated from graph /
// team aggregate graph + v4 2D cluster-block layout — same structure as the workbench plugin's KnowledgeBase.tsx).
//   · Data plane (v2 unchanged): /api/agentteams/workers/[name]/workspace-files/{tree|file-metadata|file-content}
//     backend = Controller Docker proxy tarball, read-only (see comments in route.ts) —
//     404 = real failure (container/workspace missing); show the server error directly.
//   · Layout (isomorphic to plugin): left = KB file tree (four categories); right = **always-present graph card** +
//     **separate preview card below** — clicking a node/file only updates the preview card; the graph never disappears
//     (fixes "open preview, click back, land on blank": single mutually exclusive view → two coexisting views).
//   · Graph: 2D cluster-block layout (v4) + 3D dual engine (3D = knowledge-graph3d.tsx, a port of the plugin
//     Graph3D, 3d-force-graph+three; **3D by default**, preference persisted; the engine is
//     code-split via next/dynamic ssr:false — zero three bytes in the main bundle, chunk fetched only on switching
//     to 3D; WebGL unavailable/init failure → fallback notice + one-click back to 2D, the graph never crashes the tab).
//   · Team aggregate graph (client-side equivalent of the plugin's fetchKbGraphMerged — dashboard
//     has no server-side merge endpoint like the plugin's, so the client fetches each Worker's md per team and merges):
//     nodes colored by Worker (AGENT_PALETTE, same values as plugin), id=`worker::path`,
//     edges stay within each Worker; clicking an aggregate node opens the **target Worker's** file without switching
//     the current Worker (same semantics as the plugin's agentOverride).
//   · Selection memory (same as plugin kbState): worker / graphMode / team / 3D-2D
//     persisted in localStorage; stale values fall back to defaults.
//   · Preview: file-content read in chunks (offset/eof loop; v2 backend reaches eof within one chunk of ≤1MB)
//
// A5 split (2026-09-28, pure refactor): this file keeps the main section component and module entry;
// implementation is split by responsibility into ./knowledge/ — types, shared (constants and
// small utilities), api (data-plane fetching), graph (assembleGraph pure function), view2d
// (2D cluster-block layout pure functions), graph-2d (2D graph component), tree-rows (file tree rows).

import { NativeSelect } from '@/components/ui/native-select';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CircleAlert,
  Download,
  FileText,
  FolderOpen,
  Folder,
  Loader2,
  Network,
  RefreshCw,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SectionHeader } from '@/components/dashboard/section-header';
import { MarkdownMessage } from '@/components/dashboard/sections/chat/markdown-message';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import type { WorkerResponse } from '@/lib/agentteams-api';
import type { G3DNodeInput } from '@/components/dashboard/knowledge-graph3d';
import {
  AGENT_PALETTE,
  base,
  basename,
  CHUNK,
  MAX_CHUNKS,
  MAX_GRAPH_FILES,
  MAX_MERGED_FILES,
  readMem,
  writeMem,
} from './knowledge/shared';
import { buildAgentGraph, fetchFullContent, fetchTree } from './knowledge/api';
import { KnowledgeGraph } from './knowledge/graph-2d';
import { clusterGridLayout } from './knowledge/view2d';
import { DirRowReadOnly, FileRow, GroupLabel, TreeRow } from './knowledge/tree-rows';
import type { GEdge, GNode, GraphData, TreeEntry } from './knowledge/types';
import { $t } from '@/lib/i18n';

// The public surface is unchanged after the split (compatible with tests and external consumers).
export { KnowledgeGraph } from './knowledge/graph-2d';
export { assembleGraph } from './knowledge/graph';
export { chipWidth, clampZoomView, clusterGridLayout, focusView, KB2D } from './knowledge/view2d';
export type { GNode } from './knowledge/types';

// 3D engine code-split on demand (addresses the bundle-size concern from review): type-only import is erased at compile time, zero runtime;
// ssr:false keeps three only in a client chunk, so the main bundle size is unchanged.
const KnowledgeGraph3D = dynamic(
  () => import('@/components/dashboard/knowledge-graph3d'),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[480px] items-center justify-center text-xs text-muted-foreground">
        {$t('components.dashboard.sections.knowledge-section.KnowledgeGraph3D.1')}
      </div>
    ),
  },
);

// ── Main section ─────────────────────────────────────────────────────────────
export function KnowledgeSection() {
  const { data: workers } = useWorkers();
  const [worker, setWorker] = useState('');
  // The KB data plane (workspace-files/{tree,file-metadata,file-content}) is
  // a QwenPaw-only capability (endpoint layout settled from the verified shape of QwenPaw workspace_files.py;
  // other runtimes 404 or return a non-conforming shape → fallback banner/empty tree). The dropdown lists only qwenpaw
  // Workers, and the aggregate graph is narrowed the same way (FUNC-10, scope confirmed by user 2026-09-20).
  const kbWorkers = useMemo(
    () => (workers ?? []).filter((wd) => wd.runtime === 'qwenpaw'),
    [workers],
  );
  // Default worker drift fix (confirmed by 9/16 real-machine E2E): Controller /api/v1/workers
  // list order is unstable (k8s list order); following workers[0] on each poll without a manual selection
  // silently resets the whole view to a different worker (expanded directories are cleared). Following the task board's
  // "derive the selection, don't sync state" convention (tasks-section effectiveProjectId): impose a
  // deterministic order (by name) to derive the default, stable across polls; a manual selection wins.
  const sortedWorkers = useMemo(
    () =>
      [...kbWorkers].sort((a, b) =>
        a.name.localeCompare(b.name, 'en'),
      ),
    [kbWorkers],
  );
  const effectiveWorker = worker || sortedWorkers[0]?.name || '';

  // Selection memory (same as plugin kbState): once the worker list arrives, validate then restore
  // (stale values fall back to the derived default, so no flash of the wrong worker).
  useEffect(() => {
    if (worker || sortedWorkers.length === 0) return;
    const saved = readMem('worker');
    if (saved && sortedWorkers.some((w) => w.name === saved)) {
      const t = setTimeout(() => setWorker(saved), 0);
      return () => clearTimeout(t);
    }
  }, [worker, sortedWorkers]);
  useEffect(() => { writeMem('worker', worker); }, [worker]);

  // Graph mode / aggregate team / 3D-2D preference (persisted)
  const [graphMode, setGraphMode] = useState<'worker' | 'merged'>(
    () => (readMem('graph-mode') === 'merged' ? 'merged' : 'worker'),
  );
  const [kbTeam, setKbTeam] = useState(() => readMem('team')); // ''=all teams (restored from memory: team selection is persisted too)
  const [viewMode, setViewMode] = useState<'3d' | '2d'>(
    () => (readMem('view-mode') === '2d' ? '2d' : '3d'),
  );
  const [graphVisible, setGraphVisible] = useState(true);
  const [selectedId3d, setSelectedId3d] = useState('');
  useEffect(() => { writeMem('graph-mode', graphMode === 'worker' ? '' : 'merged'); }, [graphMode]);
  useEffect(() => { writeMem('view-mode', viewMode === '3d' ? '' : '2d'); }, [viewMode]);

  const [topEntries, setTopEntries] = useState<TreeEntry[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(false);
  const [graphLoading, setGraphLoading] = useState(false);
  const [graph, setGraph] = useState<GraphData | null>(null);
  const [mergedGraph, setMergedGraph] = useState<GraphData | null>(null);
  const [mergedLoading, setMergedLoading] = useState(false);
  // Preview (v3: separate card state — {path, worker}; worker may differ from current Worker = cross-Worker open from aggregate)
  const [preview, setPreview] = useState<{ path: string; worker: string } | null>(null);
  const [previewText, setPreviewText] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [expanded, setExpanded] = useState<Record<string, TreeEntry[]>>({});
  const [treeDirsLoading, setTreeDirsLoading] = useState<Record<string, boolean>>({});
  const genRef = useRef(0);
  const mergedGenRef = useRef(0);

  // Team pass-through: the worker selector groups by team (optgroup), with leader marking
  // (loadMerged's aggregate scope depends on this table, so define it first). Source = kbWorkers (qwenpaw filtered,
  // see above), so the aggregate graph's scope narrows accordingly.
  const teamGroups = useMemo(() => {
    const list: WorkerResponse[] = kbWorkers;
    const map = new Map<string, WorkerResponse[]>();
    for (const wd of list) {
      const team = wd.team || '';
      if (!map.has(team)) map.set(team, []);
      map.get(team)!.push(wd);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => (a === b ? 0 : a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)))
      .map(([team, list]) => ({
        team,
        workers: [...list].sort((x, y) => x.name.localeCompare(y.name)),
      }));
  }, [kbWorkers]);

  // Effective aggregate team (derived — falls back to all teams when the team disappears; no synchronous setState).
  // Must be defined before loadMerged (its useCallback deps array is evaluated during render,
  // and a later const declaration would trigger a TDZ ReferenceError).
  const effectiveKbTeam = kbTeam && teamGroups.some((g) => g.team === kbTeam) ? kbTeam : '';
  // Don't write before the workers list arrives — teamGroups is empty on the first frame, so the derived value is necessarily '',
  // and writing then would overwrite the just-restored valid memory value (G5 memory race).
  useEffect(() => {
    if (workers == null) return;
    writeMem('team', effectiveKbTeam);
  }, [workers, effectiveKbTeam]);

  const loadGraph = useCallback(async (w: string) => {
    const gen = ++genRef.current;
    setGraphLoading(true);
    setGraph(null);
    try {
      const ag = await buildAgentGraph(w, MAX_GRAPH_FILES);
      if (gen !== genRef.current) return;
      const pairs = ag.edges.map(
        (e) => [ag.nodes[e.s].id, ag.nodes[e.t].id] as [string, string],
      );
      const { pos, size, blocks, view, sectorOf, hubs } = clusterGridLayout(ag.nodes as GNode[], pairs);
      setGraph({ nodes: ag.nodes as GNode[], edges: ag.edges, pos, size, blocks, view, sectorOf, hubs });
    } catch (err) {
      if (gen === genRef.current) setLoadError(err instanceof Error ? err.message : $t('components.dashboard.sections.knowledge-section.KnowledgeSection.1'));
    } finally {
      if (gen === genRef.current) setGraphLoading(false);
    }
  }, []);

  // Team aggregate graph build (client-side merge — equivalent of the plugin's fetchKbGraphMerged):
  // scope = members of effectiveKbTeam (''=all Workers); total budget 240 files, 60 per Worker;
  // node ids prefixed `worker::`, edges stay within each Worker (no cross-Worker edges = same as plugin).
  const loadMerged = useCallback(async () => {
    const gen = ++mergedGenRef.current;
    setMergedLoading(true);
    setMergedGraph(null);
    try {
      const scope = effectiveKbTeam
        ? teamGroups.find((g) => g.team === effectiveKbTeam)?.workers.map((wd) => wd.name) ?? []
        : sortedWorkers.map((wd) => wd.name);
      // Per-Worker share = total budget split evenly (cap 150, floor 30) — a large KB on the first Worker no longer
      // eats everyone's share (upgrade of the old sequential 60/Worker deduction: 4 Workers still get 60 each,
      // 2 Workers get 120 each, 1 Worker gets 150).
      const perWorker = Math.min(
        MAX_GRAPH_FILES,
        Math.max(30, Math.floor(MAX_MERGED_FILES / Math.max(1, scope.length))),
      );
      const nodes: GNode[] = [];
      const edges: GEdge[] = [];
      let budget = MAX_MERGED_FILES;
      for (const w of scope) {
        if (budget <= 0) break;
        const ag = await buildAgentGraph(w, Math.min(perWorker, budget));
        budget -= ag.nodes.length;
        const offset = nodes.length;
        for (const n of ag.nodes) nodes.push({ ...n, id: `${w}::${n.id}`, agent: w });
        for (const e of ag.edges) edges.push({ s: e.s + offset, t: e.t + offset });
      }
      if (gen !== mergedGenRef.current) return;
      const pairs = edges.map(
        (e) => [nodes[e.s].id, nodes[e.t].id] as [string, string],
      );
      const { pos, size, blocks, view, sectorOf, hubs } = clusterGridLayout(nodes, pairs, scope);
      setMergedGraph({ nodes, edges, pos, size, blocks, view, sectorOf, hubs });
    } catch {
      if (gen === mergedGenRef.current) setMergedGraph(null);
    } finally {
      if (gen === mergedGenRef.current) setMergedLoading(false);
    }
  }, [effectiveKbTeam, teamGroups, sortedWorkers]);

  // Aggregate scope signature (team + member list): refetch only on real change.
  // workers is a new array every ~15s poll (so teamGroups/sortedWorkers identities change too);
  // the old effect depended on identity → graph periodically refetched and re-laid out (root cause of 9/17 install check G1
  // "reloads after a while"). Unchanged signature = skip; the manual refresh button calls loadMerged directly,
  // bypassing this gate, so it is unaffected.
  const mergedScopeKey = useMemo(() => {
    const scope = effectiveKbTeam
      ? teamGroups.find((g) => g.team === effectiveKbTeam)?.workers.map((wd) => wd.name) ?? []
      : sortedWorkers.map((wd) => wd.name);
    return `${effectiveKbTeam || '*'}::${scope.join(',')}`;
  }, [effectiveKbTeam, teamGroups, sortedWorkers]);
  const lastMergedKeyRef = useRef('');
  // Aggregate mode: switching mode/team or a real scope change → refetch (loadMerged clears the old graph on entry)
  useEffect(() => {
    if (graphMode !== 'merged') return;
    if (mergedScopeKey === lastMergedKeyRef.current) return;
    lastMergedKeyRef.current = mergedScopeKey;
    // Triggered via macrotask (same pattern as the reload effect: no synchronous setState chain inside effects)
    const t = setTimeout(() => { void loadMerged(); }, 0);
    return () => clearTimeout(t);
  }, [graphMode, mergedScopeKey, loadMerged]);

  // Top-level file tree (source of the four-category grouping) + graph, reloaded on Worker switch/refresh
  const reload = useCallback(async (w: string) => {
    setLoadError('');
    setTopEntries(null);
    setLoading(true);
    try {
      setTopEntries(await fetchTree(w, ''));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : $t('components.dashboard.sections.knowledge-section.KnowledgeSection.2'));
    } finally {
      setLoading(false);
    }
    void loadGraph(w);
  }, [loadGraph]);

  // Deferred by one macrotask (same as B5: avoids a setState chain in the effect's synchronous phase)
  useEffect(() => {
    if (!effectiveWorker) return;
    const t = setTimeout(() => {
      setGraph(null);
      setExpanded({});
      setPreview(null);
      void reload(effectiveWorker);
    }, 0);
    return () => clearTimeout(t);
  }, [effectiveWorker, reload]);

  const loadDir = useCallback(async (dir: string) => {
    setTreeDirsLoading((m) => ({ ...m, [dir]: true }));
    try {
      const entries = await fetchTree(effectiveWorker, dir);
      setExpanded((m) => ({ ...m, [dir]: entries }));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : $t('components.dashboard.sections.knowledge-section.KnowledgeSection.3'));
    } finally {
      setTreeDirsLoading((m) => ({ ...m, [dir]: false }));
    }
  }, [effectiveWorker]);

  // Download (aligned with plugin KB file download): file-content?raw=1 raw bytes → blob → a[download]
  const downloadFile = useCallback(async (worker: string, path: string) => {
    try {
      const qs = new URLSearchParams({ path, raw: '1' });
      const res = await fetch(`${base(worker)}/file-content?${qs.toString()}`, { cache: 'no-store' });
      if (!res.ok) {
        const j = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(j?.error || $t('components.dashboard.sections.knowledge-section.KnowledgeSection.4', res.status));
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = basename(path);
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : $t('components.dashboard.sections.knowledge-section.KnowledgeSection.5'));
    }
  }, []);

  // Open preview (v3: agentOverride = aggregate mode opens the target file across Workers,
  // **without switching the current Worker** — same semantics as plugin openFile(agentOverride);
  // the graph card stays put, only the preview card updates).
  const openPreview = useCallback(async (path: string, agentOverride?: string) => {
    const w = agentOverride || effectiveWorker;
    setPreview({ path, worker: w });
    setPreviewText('');
    setPreviewError('');
    setPreviewLoading(true);
    try {
      setPreviewText(await fetchFullContent(w, path));
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : $t('components.dashboard.sections.knowledge-section.KnowledgeSection.6'));
    } finally {
      setPreviewLoading(false);
    }
  }, [effectiveWorker]);

  // Four-category grouping (same as plugin): profile = top-level md / files = other top level (listed, not expanded) / diary memory / knowledge base digest
  const groups = useMemo(() => {
    if (topEntries === null) return null;
    const isMd = (e: TreeEntry) => e.kind === 'file' && e.name.toLowerCase().endsWith('.md');
    return {
      archive: topEntries.filter(isMd),
      files: topEntries.filter((e) => e.kind === 'file' && !isMd(e)),
      topDirs: topEntries.filter((e) => e.kind === 'directory' && e.path !== 'memory' && e.path !== 'digest'),
      memory: topEntries.find((e) => e.kind === 'directory' && e.path === 'memory') ?? null,
      digest: topEntries.find((e) => e.kind === 'directory' && e.path === 'digest') ?? null,
    };
  }, [topEntries]);

  // Currently active graph (single Agent / aggregate)
  const currentGraph = graphMode === 'merged' ? mergedGraph : graph;
  const currentLoading = graphMode === 'merged' ? mergedLoading : graphLoading;
  const mergedScopeCount = graphMode === 'merged'
    ? (effectiveKbTeam
        ? teamGroups.find((g) => g.team === effectiveKbTeam)?.workers.length ?? 0
        : sortedWorkers.length)
    : 0;

  // Aggregate legend (nodes colored by Worker, plugin AGENT_PALETTE order = order of first appearance)
  const agentLegend = useMemo(() => {
    if (graphMode !== 'merged' || !currentGraph) return null;
    const order: string[] = [];
    for (const n of currentGraph.nodes) {
      if (n.agent && !order.includes(n.agent)) order.push(n.agent);
    }
    if (order.length === 0) return null;
    return order.map((name, i) => ({ name, color: AGENT_PALETTE[i % AGENT_PALETTE.length] }));
  }, [graphMode, currentGraph]);

  // 3D input (isomorphic to plugin G3DNodeInput: id/name/path/agent)
  const g3dNodes = useMemo<G3DNodeInput[]>(() => {
    if (!currentGraph) return [];
    return currentGraph.nodes.map((n) => ({
      id: n.id,
      name: n.label,
      path: n.path,
      agent: n.agent,
      virtual: n.virtual,
      resolved: n.resolved,
    }));
  }, [currentGraph]);
  const g3dLinks = useMemo(() => {
    if (!currentGraph) return [];
    return currentGraph.edges.map((e) => ({
      source: currentGraph.nodes[e.s].id,
      target: currentGraph.nodes[e.t].id,
    }));
  }, [currentGraph]);
  const colorFor3d = useCallback(
    (n: G3DNodeInput): string => {
      // Same order as plugin nodeColor: aggregate Worker color first → category root → unresolved gray dot
      // → MEMORY.md amber → ordinary file indigo.
      if (agentLegend && n.agent) {
        return agentLegend.find((l) => l.name === n.agent)?.color ?? '#8c8c8c';
      }
      if (n.virtual) return '#ff7f16'; // Category root (same value as QwenPaw --graph-3d-root)
      if (n.resolved === false) return '#9ca3af'; // Unresolved reference gray dot (cannot be opened)
      return n.path === 'MEMORY.md' ? '#f59e0b' : '#6366f1';
    },
    [agentLegend],
  );

  // 3D selection bar (node name + outbound/inbound link counts — lightweight version of plugin {panel})
  const sel3d = useMemo(() => {
    if (!selectedId3d || !currentGraph) return null;
    const i = currentGraph.nodes.findIndex((n) => n.id === selectedId3d);
    if (i < 0) return null;
    let out = 0;
    let inn = 0;
    for (const e of currentGraph.edges) {
      if (e.s === i) out += 1;
      if (e.t === i) inn += 1;
    }
    return { node: currentGraph.nodes[i], out, inn };
  }, [selectedId3d, currentGraph]);

  // 3D node click → open preview (aggregate: parse `worker::path`; single Agent: path)
  const onOpenNode3d = useCallback(
    (n: G3DNodeInput) => {
      if (n.resolved === false) return; // Unresolved gray dots cannot be opened (same as plugin)
      const sep = n.id.indexOf('::');
      if (graphMode === 'merged' && sep > 0) {
        void openPreview(n.id.slice(sep + 2), n.id.slice(0, sep));
        return;
      }
      if (n.path) void openPreview(n.path);
    },
    [graphMode, openPreview],
  );

  return (
    <div className="space-y-4 p-4">
      <SectionHeader
        title={$t('components.dashboard.sections.knowledge-section.KnowledgeSection.7')}
        actions={
          <div className="flex items-center gap-2">
            <NativeSelect
              className="h-8 max-w-[220px] rounded-md border bg-transparent px-2 text-xs"
              value={effectiveWorker}
              onChange={(e) => setWorker(e.target.value)}
              aria-label={$t('components.dashboard.sections.knowledge-section.KnowledgeSection.8')}
            >
              {teamGroups.length === 0 && <option value="">{$t('components.dashboard.sections.knowledge-section.KnowledgeSection.9')}</option>}
              {teamGroups.map((g) => (
                <optgroup key={g.team || 'ungrouped'} label={g.team || $t('components.dashboard.sections.knowledge-section.KnowledgeSection.10')}>
                  {g.workers.map((wd) => (
                    <option key={wd.name} value={wd.name}>
                      {wd.name}{/leader/i.test(wd.role || '') ? $t('components.dashboard.sections.knowledge-section.KnowledgeSection.11') : ''}
                    </option>
                  ))}
                </optgroup>
              ))}
            </NativeSelect>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 px-2 text-xs"
              disabled={loading || graphLoading || mergedLoading}
              onClick={() => {
                if (!effectiveWorker) return;
                void reload(effectiveWorker);
                if (graphMode === 'merged') void loadMerged();
              }}
            >
              <RefreshCw className={`mr-1 h-3.5 w-3.5 ${loading || graphLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              {$t('components.dashboard.sections.knowledge-section.KnowledgeSection.12')}
            </Button>
          </div>
        }
        isRefreshing={loading || graphLoading}
      />

      {workers && workers.length > 0 && kbWorkers.length === 0 && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-700 dark:text-amber-400 flex items-start gap-2">
          <CircleAlert className="h-4 w-4 mt-0.5 shrink-0" />
          <div>
            <p className="font-medium">{$t('components.dashboard.sections.knowledge-section.KnowledgeSection.13')}</p>
            <p className="text-xs opacity-80 mt-0.5">
              {$t('components.dashboard.sections.knowledge-section.KnowledgeSection.14', workers.length)}
            </p>
          </div>
        </div>
      )}

      {loadError ? (
        <div className="flex items-center gap-2 rounded-md border border-red-300 bg-red-50 p-3 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {loadError}
        </div>
      ) : (
        <>
          {/* Graph mode row (same as plugin: current Agent graph | team aggregate graph + aggregate team selector) */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex gap-0.5 rounded-md border border-border/60 bg-transparent p-0.5">
              <Button
                variant={graphMode === 'worker' ? 'secondary' : 'ghost'}
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => { setSelectedId3d(''); setGraphMode('worker'); }}
              >
                {$t('components.dashboard.sections.knowledge-section.KnowledgeSection.15')}
              </Button>
              <Button
                variant={graphMode === 'merged' ? 'secondary' : 'ghost'}
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => { setSelectedId3d(''); setGraphMode('merged'); }}
              >
                <Users className="mr-1 h-3 w-3" aria-hidden="true" />
                {$t('components.dashboard.sections.knowledge-section.KnowledgeSection.16')}
              </Button>
            </div>
            {graphMode === 'merged' && teamGroups.length > 0 && (
              <NativeSelect
                className="h-8 rounded-md border bg-transparent px-2 text-xs"
                value={effectiveKbTeam}
                onChange={(e) => setKbTeam(e.target.value)}
                aria-label={$t('components.dashboard.sections.knowledge-section.KnowledgeSection.17')}
              >
                <option value="">{$t('components.dashboard.sections.knowledge-section.KnowledgeSection.18', sortedWorkers.length)}</option>
                {teamGroups.map((g) => (
                  <option key={g.team} value={g.team}>
                    {$t('components.dashboard.sections.knowledge-section.KnowledgeSection.19', g.team, g.workers.length)}
                  </option>
                ))}
              </NativeSelect>
            )}
            <span className="ml-auto text-xs text-muted-foreground">
              {graphMode === 'merged'
                ? $t('components.dashboard.sections.knowledge-section.KnowledgeSection.20', mergedScopeCount)
                : effectiveWorker || '—'}
            </span>
          </div>

          <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
            {/* Left: KB file tree (four categories, always present — the graph no longer occupies this cell) */}
            <div className="rounded-md border border-border/60 p-2">
              <div className="mb-2 flex items-center gap-2">
                <FileText className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                <span className="text-xs font-medium">{$t('components.dashboard.sections.knowledge-section.KnowledgeSection.21')}</span>
                <span className="ml-auto truncate text-xs text-muted-foreground">{effectiveWorker || '—'}</span>
              </div>
              <div className="space-y-0.5">
                {groups === null ? (
                  <div className="flex items-center gap-2 px-1.5 py-1 text-xs text-muted-foreground">
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    {$t('components.dashboard.sections.knowledge-section.KnowledgeSection.22')}
                  </div>
                ) : (
                  <>
                    <GroupLabel text={$t('components.dashboard.sections.knowledge-section.KnowledgeSection.23')} />
                    {groups.archive.map((e) => (
                      <FileRow key={e.path} entry={e} onFile={(p) => void openPreview(p)} />
                    ))}
                    {groups.archive.length === 0 && (
                      <p className="px-4 py-0.5 text-xs text-muted-foreground/70">{$t('components.dashboard.sections.knowledge-section.KnowledgeSection.24')}</p>
                    )}
                    <GroupLabel text={$t('components.dashboard.sections.knowledge-section.KnowledgeSection.25')} />
                    {groups.files.map((e) => (
                      <FileRow key={e.path} entry={e} onFile={(p) => void openPreview(p)} />
                    ))}
                    {groups.topDirs.map((e) => (
                      <DirRowReadOnly key={e.path} entry={e} />
                    ))}
                    {groups.files.length === 0 && groups.topDirs.length === 0 && (
                      <p className="px-4 py-0.5 text-xs text-muted-foreground/70">{$t('components.dashboard.sections.knowledge-section.KnowledgeSection.26')}</p>
                    )}
                    {(['memory', 'digest'] as const).map((d) => {
                      const root = d === 'memory' ? groups.memory : groups.digest;
                      if (!root) return null;
                      const entries = expanded[root.path];
                      const open = !!entries;
                      return (
                        <div key={root.path}>
                          <GroupLabel text={d === 'memory' ? $t('components.dashboard.sections.knowledge-section.KnowledgeSection.27') : $t('components.dashboard.sections.knowledge-section.KnowledgeSection.28')} />
                          <button
                            type="button"
                            className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-xs hover:bg-accent"
                            onClick={() => {
                              if (!open) void loadDir(root.path);
                              else setExpanded((m) => ({ ...m, [root.path]: [] }));
                            }}
                          >
                            {open
                              ? <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                              : <Folder className="h-3.5 w-3.5" aria-hidden="true" />}
                            <span className="truncate font-medium">{root.name}/</span>
                            {treeDirsLoading[root.path] && (
                              <Loader2 className="ml-auto h-3 w-3 animate-spin" aria-hidden="true" />
                            )}
                          </button>
                          {open && (entries ?? []).map((e) => (
                            <TreeRow key={e.path} entry={e} depth={1} onFile={(p) => void openPreview(p)} onDir={(dir) => void loadDir(dir)} loading={treeDirsLoading} expandedMap={expanded} setExpanded={setExpanded} />
                          ))}
                        </div>
                      );
                    })}
                  </>
                )}
              </div>
            </div>

            {/* Right: graph card (always present) + preview card (separate, below) */}
            <div className="min-w-0 space-y-4">
              {/* Graph card */}
              <div className="rounded-md border border-border/60">
                <div className="flex flex-wrap items-center gap-2 border-b border-border/60 px-3 py-2">
                  <Network className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  <span className="text-xs font-medium">{$t('components.dashboard.sections.knowledge-section.KnowledgeSection.29')}</span>
                  {currentGraph && (
                    <span className="text-xs text-muted-foreground">
                      {$t('components.dashboard.sections.knowledge-section.KnowledgeSection.30', currentGraph.nodes.length, currentGraph.edges.length)}
                    </span>
                  )}
                  {agentLegend ? (
                    <span className="flex items-center gap-2">
                      {agentLegend.map((l) => (
                        <span key={l.name} className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                          <span className="inline-block h-2 w-2 rounded-full" style={{ background: l.color }} />
                          {l.name}
                        </span>
                      ))}
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground">{$t('components.dashboard.sections.knowledge-section.KnowledgeSection.31')}</span>
                  )}
                  <div className="ml-auto flex items-center gap-1">
                    <div className="flex gap-0.5 rounded-md border border-border/60 p-0.5">
                      <Button
                        variant={viewMode === '3d' ? 'secondary' : 'ghost'}
                        size="sm"
                        className="h-6 px-2 text-xs"
                        onClick={() => setViewMode('3d')}
                        onPointerEnter={event => { if (isDesktopHover(event)) setViewMode('3d'); }}
                      >
                        3D
                      </Button>
                      <Button
                        variant={viewMode === '2d' ? 'secondary' : 'ghost'}
                        size="sm"
                        className="h-6 px-2 text-xs"
                        onClick={() => setViewMode('2d')}
                        onPointerEnter={event => { if (isDesktopHover(event)) setViewMode('2d'); }}
                      >
                        2D
                      </Button>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => setGraphVisible((v) => !v)}
                    >
                      {graphVisible ? $t('components.dashboard.sections.knowledge-section.KnowledgeSection.32') : $t('components.dashboard.sections.knowledge-section.KnowledgeSection.33')}
                    </Button>
                  </div>
                </div>
                {graphVisible && (
                  <div className="p-3">
                    {currentLoading ? (
                      <div className="flex h-[280px] items-center justify-center gap-2 text-xs text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        {graphMode === 'merged'
                          ? $t('components.dashboard.sections.knowledge-section.KnowledgeSection.34', mergedScopeCount, MAX_MERGED_FILES)
                          : $t('components.dashboard.sections.knowledge-section.KnowledgeSection.35', MAX_GRAPH_FILES)}
                      </div>
                    ) : !currentGraph || currentGraph.nodes.length === 0 ? (
                      <div className="flex h-[280px] items-center justify-center text-xs text-muted-foreground">
                        {graphMode === 'merged' ? $t('components.dashboard.sections.knowledge-section.KnowledgeSection.36') : $t('components.dashboard.sections.knowledge-section.KnowledgeSection.37')}
                      </div>
                    ) : viewMode === '3d' ? (
                      <>
                        <KnowledgeGraph3D
                          nodes={g3dNodes}
                          links={g3dLinks}
                          colorFor={colorFor3d}
                          isRoot={(n) => n.virtual === true}
                          isDirect={() => false}
                          onOpenNode={onOpenNode3d}
                          onSelect={setSelectedId3d}
                          onExit3D={() => setViewMode('2d')}
                          height={480}
                        />
                        {sel3d && (
                          <div className="mt-1 px-1 text-xs text-muted-foreground">
                            {$t('components.dashboard.sections.knowledge-section.KnowledgeSection.38')}<span className="font-medium text-foreground">{sel3d.node.label}</span>
                            {sel3d.node.agent && (
                              <span className="ml-1 font-mono text-xs">{sel3d.node.agent}</span>
                            )}
                            <span className="ml-2">{$t('components.dashboard.sections.knowledge-section.KnowledgeSection.39', sel3d.out, sel3d.inn)}</span>
                            <span className="ml-2">{$t('components.dashboard.sections.knowledge-section.KnowledgeSection.40')}</span>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="h-[420px]">
                        <KnowledgeGraph
                          nodes={currentGraph.nodes}
                          edges={currentGraph.edges}
                          pos={currentGraph.pos}
                          size={currentGraph.size}
                          blocks={currentGraph.blocks}
                          view={currentGraph.view}
                          sectorOf={currentGraph.sectorOf}
                          hubs={currentGraph.hubs}
                          onSelect={(p, agent) => {
                            // Category roots/unresolved gray dots cannot be opened (same guard as 3D).
                            if (p.startsWith('virtual:')) return;
                            const nd = currentGraph.nodes.find((x) => x.path === p);
                            if (nd?.resolved === false) return;
                            void openPreview(p, agent);
                          }}
                          agentPalette={agentLegend ?? undefined}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Preview card (separate — graph card never disappears; clicking a node/file only updates this card) */}
              <div className="flex min-h-[140px] flex-col rounded-md border border-border/60">
                <div className="flex items-center gap-2 border-b border-border/60 px-3 py-2">
                  <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="truncate text-xs font-medium">{preview ? preview.path : $t('components.dashboard.sections.knowledge-section.KnowledgeSection.41')}</span>
                  {preview && preview.worker !== effectiveWorker && (
                    <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                      {preview.worker}
                    </span>
                  )}
                  {preview && !previewLoading && !previewError && previewText && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="ml-auto h-6 px-1.5 text-xs"
                      onClick={() => void downloadFile(preview.worker, preview.path)}
                    >
                      <Download className="mr-1 h-3 w-3" aria-hidden="true" />
                      {$t('components.dashboard.sections.knowledge-section.KnowledgeSection.42')}
                    </Button>
                  )}
                </div>
                <div className="max-h-[560px] flex-1 overflow-auto p-4">
                  {!preview ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      {$t('components.dashboard.sections.knowledge-section.KnowledgeSection.43')}
                    </p>
                  ) : previewLoading ? (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      {$t('components.dashboard.sections.knowledge-section.KnowledgeSection.44', MAX_CHUNKS * CHUNK / 1024)}
                    </div>
                  ) : previewError ? (
                    <p className="text-xs text-red-600">{previewError}</p>
                  ) : previewText ? (
                    preview.path.toLowerCase().endsWith('.md') ? (
                      <MarkdownMessage content={previewText} />
                    ) : (
                      <pre className="whitespace-pre-wrap text-xs">{previewText}</pre>
                    )
                  ) : (
                    <p className="py-4 text-center text-xs text-muted-foreground">{$t('components.dashboard.sections.knowledge-section.KnowledgeSection.45')}</p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
