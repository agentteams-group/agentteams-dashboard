'use client';

// 3D knowledge graph — **ported from the workbench plugin Graph3D.tsx (v0.5.0-beta.12,
// which itself aligns line by line with QwenPaw 2.2 MemoryGraphView)**: same engine, same parameters,
// same interactions (custom-drawn nodes / own click layer / three camera fit moments / adaptive pick spheres).
// Decided at the 9/17 install check: "3D follows the plugin" — the old 8/17 decision "dashboard gets a simplified 2D,
// 3D stays in the plugin host version" is void from now on.
//
// Three adaptations versus the plugin source file (everything else is isomorphic section by section; changes are commented):
//  ① Host-agnostic: React is imported directly (not injected by the QwenPaw host);
//  ② No antd/i18n: shadcn Button/Switch + Chinese written inline (dashboard convention);
//  ③ Theme: plugin useThemeColors → useGraph3DPalette (reads computed
//     CSS variables + the .dark class at runtime, following any dashboard ThemeProvider theme).
//     Same as the plugin: scene background/lights/fog are fixed at init (switching theme midway does not
//     rebuild the scene; re-entering the graph picks up the new theme — same behavior as the plugin).
//
// Open-source credits: three.js (MIT) / 3d-force-graph (MIT, Vasturiano) /
// three-spritetext (MIT, Jay Weisskopf) — versions pinned to match the plugin
// （three 0.185.1 / 3d-force-graph 1.80.0 / three-spritetext 1.10.0）。
//
// A5.5 split (2026-09-29): this file keeps the main component and the mount/data/selection effects;
// camera fitting and node radius are in knowledge-graph3d/camera.ts, theme in palette.ts,
// custom-drawn nodes in node-visual.ts, scene setup (camera/lights/fog/physics forces) in scene.ts,
// own click layer in click-layer.ts, toolbar in toolbar.tsx, types in types.ts.

import * as React from 'react';
import * as THREE from 'three';
import ForceGraph3DImpl from '3d-force-graph';
import { Button } from '@/components/ui/button';
import { Loader2 } from 'lucide-react';
import { useGraph3DPalette } from './knowledge-graph3d/palette';
import {
  fitGraphModel,
  nodeRadius,
  PICK_RADIUS_COEF,
  PICK_RADIUS_MAX,
  PICK_RADIUS_MIN,
} from './knowledge-graph3d/camera';
import { buildNodeVisual } from './knowledge-graph3d/node-visual';
import { configureGraphScene } from './knowledge-graph3d/scene';
import { attachSelfClickLayer } from './knowledge-graph3d/click-layer';
import { Graph3DToolbar } from './knowledge-graph3d/toolbar';
import type { G3DGraph, G3DNodeInput, Graph3DControls, Graph3DHandle, NodeVisual } from './knowledge-graph3d/types';
import { $t } from '@/lib/i18n';

export type { G3DNodeInput, G3DLinkInput } from './knowledge-graph3d/types';
export { useGraph3DPalette } from './knowledge-graph3d/palette';
export type { G3DPalette } from './knowledge-graph3d/palette';

/** Engine data shape produced by the graphData memo (node = input + layout-derived fields). */
type G3DNodeDatum = G3DNodeInput & { val: number; _deg: number };
type G3DLinkDatum = { source: string; target: string; _bi?: boolean };

// ── Main component ──────────────────────────────────────────────────────────────
export function KnowledgeGraph3D(props: G3DGraph) {
  const {
    nodes,
    links,
    colorFor,
    isRoot,
    isDirect,
    onOpenNode,
    onSelect,
    onExit3D,
    height = 480,
  } = props;
  const t = useGraph3DPalette();
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const graphRef = React.useRef<Graph3DHandle | null>(null);
  const [ready, setReady] = React.useState(false);
  // WebGL capability detection goes in lazy init (once during render; a client component has the DOM on mount)
  // — no setState inside an effect (react-hooks/set-state-in-effect rule).
  const [webglFail] = React.useState<boolean>(() => {
    try {
      const cv = document.createElement('canvas');
      const gl = cv.getContext('webgl2') || cv.getContext('webgl');
      return !gl;
    } catch {
      return true;
    }
  });
  const [initError, setInitError] = React.useState('');
  const [autoRotate, setAutoRotate] = React.useState(false);
  const [selectedId, setSelectedId] = React.useState('');
  // Selection ref (onNodeClick is registered only
  // once in the init effect; the closure can't read the latest selectedId, so sync via ref).
  const selIdRef = React.useRef('');
  React.useEffect(() => {
    selIdRef.current = selectedId;
  }, [selectedId]);
  // Fit center (baseline distance for pick-sphere scaling) + hovered node (ref mutates
  // material directly, zero re-renders — hover is a high-frequency event).
  const fitTargetRef = React.useRef<{
    x: number;
    y: number;
    z: number;
  } | null>(null);
  const hoverIdRef = React.useRef('');
  // Timestamp of the library's own onNodeClick firing (dedup for our click layer — for a still click where the library
  // already dispatched the callback, skip; clicks swallowed as "drags" are not dispatched → our layer fills in).
  const libClickRef = React.useRef<{ id: string; t: number }>({
    id: '',
    t: 0,
  });

  // Adaptive pick-sphere scaling: every node pick sphere scale = clamp(distance×factor, MIN, MAX).
  // With the camera at fit distance the hit area is ≈ 3.3% of view height (15–30px diameter); zooming in/
  // out/switching graphs (viewRadius changes) keeps a constant screen size. O(node count)×1 assignments,
  // negligible cost at the 'change' event frequency.
  const updatePickScales = React.useCallback(() => {
    const g = graphRef.current;
    if (!g) return;
    const cam = g.camera?.() as
      | THREE.PerspectiveCamera
      | undefined;
    if (!cam) return;
    const tgt = fitTargetRef.current;
    const dist = tgt
      ? cam.position.distanceTo(
          new THREE.Vector3(tgt.x, tgt.y, tgt.z),
        )
      : cam.position.length();
    const r = Math.min(
      PICK_RADIUS_MAX,
      Math.max(PICK_RADIUS_MIN, dist * PICK_RADIUS_COEF),
    );
    nodeVisualsRef.current.forEach((v) => {
      v.pick.scale.setScalar(r);
    });
  }, []);

  // Hover visuals (same mechanism as QwenPaw setHoveredGraphNodeColor): the hovered node
  // gets brighter emissive + lit glow — visible "you're on target" feedback (aiming aid,
  // an order of magnitude stronger than a cursor change). The selected state is owned by the selection effect; don't touch the selected node here.
  const applyHoverVisual = React.useCallback(
    (id: string, on: boolean) => {
      const v = nodeVisualsRef.current.get(id);
      if (!v || selIdRef.current === id) return;
      if (on) {
        v.coreMat.emissiveIntensity = v.isRoot
          ? 0.3
          : v.isDirect
            ? 0.28
            : 0.5;
        v.glow.visible = true;
        v.glowMat.opacity = 0.3;
      } else {
        v.coreMat.emissiveIntensity = v.isRoot
          ? 0.13
          : v.isDirect
            ? 0.07
            : 0.03;
        v.glow.visible = false;
        v.glowMat.opacity = 0;
      }
    },
    [],
  );

  // Same palette as QwenPaw — upstream reads it from host CSS variables; here we map
  // its fallback values (active #d9650b / muted #c7bfb8 / root #ff7f16 /
  // label light background with peach border — original values copied as is, dark ones derived at the same color temperature).
  const palette = React.useMemo(
    () => ({
      surface: t.surface,
      label: t.label,
      labelBackground: t.labelBackground,
      labelBorder: t.labelBorder,
      root: t.root,
      active: t.active,
      muted: t.muted,
      isDark: t.isDark,
    }),
    [t],
  );

  // Closures read the latest values (accessors are not rebuilt on React re-render).
  const stateRef = React.useRef({
    palette,
    colorFor,
    isRoot,
    isDirect,
    onOpenNode,
    neighborSets: new Map<string, Set<string>>() as Map<string, Set<string>>,
    degree: new Map<string, number>(),
    nodeCount: 0,
    labelSet: new Set<string>(),
  });
  stateRef.current.palette = palette;
  stateRef.current.colorFor = colorFor;
  stateRef.current.isRoot = isRoot;
  stateRef.current.isDirect = isDirect;
  stateRef.current.onOpenNode = onOpenNode;
  stateRef.current.nodeCount = nodes.length;

  // Degree table (radius + label threshold).
  const degree = React.useMemo(() => {
    const d = new Map<string, number>();
    links.forEach((e) => {
      d.set(e.source, (d.get(e.source) || 0) + 1);
      d.set(e.target, (d.get(e.target) || 0) + 1);
    });
    return d;
  }, [links]);
  stateRef.current.degree = degree;

  const neighborSets = React.useMemo(() => {
    const m = new Map<string, Set<string>>();
    links.forEach((e) => {
      if (!m.has(e.source)) m.set(e.source, new Set());
      m.get(e.source)!.add(e.target);
      if (!m.has(e.target)) m.set(e.target, new Set());
      m.get(e.target)!.add(e.source);
    });
    return m;
  }, [links]);
  stateRef.current.neighborSets = neighborSets;

  // Custom node visual table — written by the nodeThreeObject accessor (buildNodeVisual).
  const nodeVisualsRef = React.useRef(
    new Map<string, NodeVisual>(),
  );

  const graphData = React.useMemo(() => {
    const s = stateRef.current;
    const nd = nodes.map((n) => {
      const deg = s.degree.get(n.id) || 0;
      const r = nodeRadius(
        n,
        s.isRoot(n),
        s.isDirect(n),
        deg,
      );
      return { ...n, val: r ** 3, _deg: deg };
    });
    const idset = new Set(nodes.map((n) => n.id));
    const lk = links
      .filter((l) => idset.has(l.source) && idset.has(l.target))
      .map((l) => ({
        source: l.source,
        target: l.target,
        _bi:
          l.source < l.target &&
          links.some(
            (o) =>
              o.source === l.target &&
              o.target === l.source,
          ),
      }));
    // Label set — 9/17 acceptance round six: label every node (same standard as the plugin/QwenPaw;
    // the old auto≤42 / top14 strategy was rejected for "not every dot has a title").
    // nodeThreeObject reads stateRef.labelSet when building spheres, written synchronously during render —
    // the engine builds spheres after effects, so it always reads the current frame's value.
    const labelSet = new Set<string>(nd.map((n) => n.id));
    stateRef.current.labelSet = labelSet;
    return { nodes: nd, links: lk };
  }, [nodes, links]); // degree is derived from links and changes with links

  // latest-ref: the ResizeObserver closure in the init effect only captures the first frame's graphData,
  // so a resize re-fit after data updates must use the current nodes (upstream resizeAndFit likewise
  // takes the current graphModel; a ref here avoids a stale closure).
  const graphDataRef = React.useRef(graphData);
  React.useEffect(() => {
    graphDataRef.current = graphData;
  }, [graphData]);

  // Mount the 3D graph (once); swap graphData when data changes.
  React.useEffect(() => {
    const el = containerRef.current;
    if (!el || nodes.length === 0) return;
    if (webglFail) return; // already probed in lazy init (don't create another canvas)
    let cancelled = false;
    const p = stateRef.current.palette;
    // Container = DOM owned exclusively by 3d (zero React children).
    try {
      el.replaceChildren();
    } catch {
      /* noop */
    }

    try {
      // Node click activation (root = camera focus without selecting; others = toggle selection + open preview).
      // Shared exit for the library onNodeClick and our click layer.
      const handleNodeActivate = (n: G3DNodeInput) => {
        if (stateRef.current.isRoot(n)) {
          // The big root sphere is no longer the largest "click does nothing" target —
          // same as upstream onNodeClick=focusGraphNode: the camera focuses on root
          // (centerAt 600ms smooth), no selection.
          try {
            graphRef.current?.centerAt?.(n.x, n.y, n.z, 600);
          } catch {
            /* noop */
          }
          return;
        }
        const next = selIdRef.current === n.id ? '' : n.id;
        setSelectedId(next);
        onSelect?.(next);
        // Clicking a file node opens the preview directly (same as 2D).
        if (next) stateRef.current.onOpenNode(n);
      };

      // Instance typing (tsc checks the chained calls against d.ts).
      const graph = new ForceGraph3DImpl(el, {
        controlType: 'orbit',
      })
        .width(Math.max(1, el.clientWidth || 960))
        .height(height)
        .backgroundColor(p.surface)
        .numDimensions(3)
        .nodeId('id')
        // Custom-drawn nodes (upstream extend=false replaces the default) + nodeOpacity
        // **must be a number** (L1168 multiplies it directly; a function = NaN, everything invisible).
        .nodeRelSize(1)
        .nodeVal((n) => (n as G3DNodeDatum).val)
        .nodeOpacity(1)
        .nodeResolution(24)
        .nodeColor(() => '#ffffff')
        .nodeThreeObject((n) => {
          const node = n as G3DNodeDatum;
          nodeVisualsRef.current.delete(node.id);
          const { obj, visual } = buildNodeVisual(node, stateRef.current);
          nodeVisualsRef.current.set(node.id, visual);
          return obj;
        })
        .nodeThreeObjectExtend(false)
        // Same as upstream: disable the built-in HTML tooltip (custom labels already cover it).
        .nodeLabel(() => '')
        .linkOpacity(0.64)
        .linkResolution(4)
        .linkColor(() =>
          p.isDark
            ? 'rgba(255,255,255,0.55)'
            : 'rgba(0,0,0,0.42)',
        )
        .linkDirectionalArrowRelPos(0.94)
        .linkDirectionalArrowLength(4.2)
        .linkDirectionalArrowResolution(10)
        .linkDirectionalArrowColor(() =>
          p.isDark
            ? 'rgba(255,255,255,0.6)'
            : 'rgba(0,0,0,0.5)',
        )
        // Upstream bidirectional edge curvature ±0.12 (one-way 0).
        .linkCurvature((l) => ((l as G3DLinkDatum)._bi ? 0.12 : 0))
        .enableNodeDrag(false)
        .enableNavigationControls(true)
        // Original upstream physics parameters (layout-scale link distance 72!).
        .d3AlphaDecay(0.038)
        .d3VelocityDecay(0.3)
        .warmupTicks(52)
        .cooldownTicks(160)
        .graphData({ nodes: [], links: [] })
        // Click activation logic extracted into a shared function — the library onNodeClick (still click) and
        // our click layer (filling in for swallowed clicks) share one exit, with identical behavior.
        .onNodeClick((n) => {
          const node = n as G3DNodeDatum;
          libClickRef.current = {
            id: node.id,
            t: performance.now(),
          };
          handleNodeActivate(node);
        })
        .onNodeHover((n) => {
          const node = n as G3DNodeDatum | null;
          // Hover visual feedback (brighten + glow) — a visible "on target" hint.
          const prev = hoverIdRef.current;
          const next = node && !stateRef.current.isRoot(node) ? node.id : '';
          if (prev !== next) {
            if (prev) applyHoverVisual(prev, false);
            if (next) applyHoverVisual(next, true);
            hoverIdRef.current = next;
          }
          el.style.cursor = next ? 'pointer' : 'default';
          // Full-name tooltip: root already has a permanent label so none (same as the plugin); other nodes
          // show name + full path + Worker (aggregate) + unresolved marker.
          if (node && next) {
            const lines = [String(node.name)];
            const full =
              node.path && node.path !== node.id ? String(node.path) : String(node.id);
            if (full !== String(node.name)) lines.push(full);
            if (node.agent) lines.push($t('components.dashboard.knowledge-graph3d.KnowledgeGraph3D.1', node.agent));
            if (node.resolved === false) lines.push($t('components.dashboard.knowledge-graph3d.KnowledgeGraph3D.2'));
            tip.textContent = lines.join('\n');
            tip.style.display = 'block';
            positionTip(lastPtr.x, lastPtr.y);
          } else {
            tip.style.display = 'none';
          }
        })
        .onBackgroundClick(() => {
          setSelectedId('');
          onSelect?.('');
        });

      // Hover full-name tooltip (custom HTML that follows the pointer — the library's built-in nodeLabel is disabled
      // as upstream does; static SpriteText truncates at 22 chars, so full path/unresolved marker can only
      // go here. 9/17 install-check feedback G1 "full name on mouse hover").
      const tip = document.createElement('div');
      tip.style.cssText =
        `position:absolute;left:0;top:0;z-index:30;display:none;` +
        `pointer-events:none;max-width:280px;padding:4px 8px;` +
        `border-radius:6px;font-size:11px;line-height:1.55;` +
        `background:${p.labelBackground};color:${p.label};` +
        `border:1px solid ${p.labelBorder};` +
        `box-shadow:0 4px 14px rgba(0,0,0,0.18);` +
        `white-space:pre-wrap;word-break:break-all;`;
      el.appendChild(tip);
      const lastPtr = { x: 0, y: 0 };
      const positionTip = (x: number, y: number) => {
        const r = el.getBoundingClientRect();
        let tx = x + 14;
        let ty = y + 12;
        const tw = tip.offsetWidth || 0;
        const th = tip.offsetHeight || 0;
        if (tx + tw > r.width - 4) tx = Math.max(4, x - tw - 10);
        if (ty + th > r.height - 4) ty = Math.max(4, y - th - 8);
        tip.style.left = `${tx}px`;
        tip.style.top = `${ty}px`;
      };
      const onTipMove = (e: PointerEvent) => {
        const r = el.getBoundingClientRect();
        lastPtr.x = e.clientX - r.left;
        lastPtr.y = e.clientY - r.top;
        if (tip.style.display !== 'none') {
          positionTip(lastPtr.x, lastPtr.y);
        }
      };
      el.addEventListener('pointermove', onTipMove);

      // Camera/lights/fog/physics forces + adaptive pick-sphere linkage (scene.ts, theme fixed).
      configureGraphScene(graph, p, updatePickScales);

      // Feed data + upstream double fit: immediate fit in rAF (fixes the "infinitely far" initial view)
      // + smooth 480ms re-fit on engine convergence (onEngineStop).
      graph.graphData(graphData);
      let fitTimer = 0;
      window.requestAnimationFrame(() => {
        if (!cancelled && graphRef.current === graph) {
          fitGraphModel(
            graph,
            graphData.nodes,
            0,
            fitTargetRef,
          );
          updatePickScales();
        }
      });
      graph.onEngineStop(() => {
        if (cancelled) return;
        window.clearTimeout(fitTimer);
        fitTimer = window.setTimeout(
          () => {
            if (!cancelled) {
              fitGraphModel(
                graph,
                graphData.nodes,
                480,
                fitTargetRef,
              );
              updatePickScales();
            }
          },
          60,
        );
      });
      graphRef.current = graph;
      // Set ready via a macrotask (no synchronous setState in effects; the loading mask vanishing a frame late is unnoticeable)
      const readyTimer = window.setTimeout(() => setReady(true), 0);

      // resize → upstream resizeAndFit: change size + 220ms re-fit
      // (no re-fit while something is selected — same as upstream, protects the selected view).
      let resizeFrame = 0;
      const ro = new ResizeObserver(() => {
        const b = el.getBoundingClientRect();
        graph.width(Math.max(1, Math.round(b.width || 960)));
        graph.height(height);
        window.cancelAnimationFrame(resizeFrame);
        resizeFrame = window.requestAnimationFrame(() => {
          if (!selIdRef.current) {
            fitGraphModel(
              graph,
              graphDataRef.current.nodes,
              220,
              fitTargetRef,
            );
            updatePickScales();
          }
        });
      });
      ro.observe(el);

      // Own click layer (click-layer.ts — root-cause fix for "3D clicks don't work", deduplicated against
      // the library's clicks on both paths; see that module's comments).
      const detachClickLayer = attachSelfClickLayer(
        el,
        { graphRef, nodeVisualsRef, graphDataRef, libClickRef },
        handleNodeActivate,
      );

      return () => {
        cancelled = true;
        window.clearTimeout(readyTimer);
        window.clearTimeout(fitTimer);
        window.cancelAnimationFrame(resizeFrame);
        ro.disconnect();
        detachClickLayer();
        el.removeEventListener('pointermove', onTipMove);
        try {
          (graph.controls?.() as Graph3DControls | undefined)?.removeEventListener?.(
            'change',
            updatePickScales,
          );
        } catch {
          /* noop */
        }
        try {
          graph._destructor?.();
        } catch {
          /* noop */
        }
        // _destructor does not clear the DOM — leftover canvas/navInfo would collide with React
        // reconciliation (root cause of a past fix).  Same as upstream container.replaceChildren().
        try {
          el.replaceChildren();
        } catch {
          /* noop */
        }
        graphRef.current = null;
        setReady(false);
      };
    } catch (e) {
      // Engine error → fall back to 2D without blowing up the tab (past fix).
      try {
        el.replaceChildren();
      } catch {
        /* noop */
      }
      // Set via a macrotask (no synchronous setState in effects; cancelled guards against setting after unmount)
      window.setTimeout(() => {
        if (!cancelled) {
          setInitError(e instanceof Error ? e.message : String(e));
        }
      }, 0);
      return undefined;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Data change → swap graph + re-fit (selection cleared, visual table rebuilt by the
  // nodeThreeObject accessor).
  React.useEffect(() => {
    const g = graphRef.current;
    if (!g || !ready) return;
    // Clear selection via a macrotask (no synchronous setState in effects; stale selection is covered by the selection effect's
    // has() guard — not found in the new graph's node space = simply ignored).
    const t = setTimeout(() => setSelectedId(''), 0);
    hoverIdRef.current = '';
    nodeVisualsRef.current.clear();
    g.graphData(graphData);
    // Same as upstream: fit immediately on data swap (0ms) + smooth 480ms re-fit after engine convergence.
    window.requestAnimationFrame(() => {
      if (graphRef.current === g) {
        fitGraphModel(g, graphData.nodes, 0, fitTargetRef);
        updatePickScales();
      }
    });
    let ft = 0;
    g.onEngineStop(() => {
      window.clearTimeout(ft);
      ft = window.setTimeout(
        () => {
          fitGraphModel(g, graphData.nodes, 480, fitTargetRef);
          updatePickScales();
        },
        60,
      );
    });
    return () => window.clearTimeout(t);
  }, [graphData, ready, updatePickScales]);

  // Selection state → **manipulate material directly** — isomorphic line by line with QwenPaw applyGraphVisualState
  // (nodeOpacity does not support accessors, the root cause of invisibility;
  // changing opacity on an opaque material has no effect; must switch transparent + needsUpdate).
  React.useEffect(() => {
    // Stale selection guard: at the moment of a graph swap selectedId is still an old-graph node id (clearing goes
    // through a macrotask); not found in the new visual table → skip this round (no global dimming).
    if (selectedId && !nodeVisualsRef.current.has(selectedId)) return;
    const p = stateRef.current.palette;
    const nb = selectedId
      ? neighborSets.get(selectedId)
      : undefined;
    nodeVisualsRef.current.forEach((v, id) => {
      const isSelected = id === selectedId;
      const isNeighbor = Boolean(nb && nb.has(id));
      const isMuted =
        Boolean(selectedId) && !isSelected && !isNeighbor;
      const nodeColor = isSelected
        ? p.active
        : isMuted
          ? p.muted
          : v.baseColor;
      v.coreMat.color.set(nodeColor);
      v.coreMat.emissive.set(
        isSelected ? p.active : v.baseColor,
      );
      v.coreMat.emissiveIntensity = isSelected
        ? 0.32
        : v.isRoot
          ? 0.13
          : v.isDirect
            ? 0.07
            : 0.03;
      v.coreMat.opacity = isMuted
        ? 0.24
        : v.isVirtual
          ? 0.74
          : 1;
      v.coreMat.transparent = isMuted || v.isVirtual;
      v.coreMat.needsUpdate = true;
      v.orbit.visible = isSelected || v.isRoot;
      v.orbitMat.color.set(
        isSelected ? p.active : p.root,
      );
      v.orbitMat.opacity = isSelected
        ? 0.78
        : isMuted
          ? 0.12
          : 0.42;
      v.glow.visible = isSelected;
      v.glowMat.color.set(p.active);
      v.glowMat.opacity = isSelected ? 0.13 : 0;
    });
  }, [selectedId, neighborSets]);

  // Auto-rotate = OrbitControls.autoRotate (takes effect via controls.update on every
  // tick; confirmed in the three-render-objects tick).
  React.useEffect(() => {
    const g = graphRef.current;
    if (!g) return;
    try {
      const controls = g.controls?.() as Graph3DControls | undefined;
      if (controls) controls.autoRotate = Boolean(autoRotate);
    } catch {
      /* noop */
    }
  }, [autoRotate, ready]);

  // Zoom = cameraPosition displacement relative to controls.target (zoom() is not proxied,
  // past bug fix). factor<1 zooms in, >1 zooms out.
  const zoomBy = (factor: number) => {
    const g = graphRef.current;
    if (!g) return;
    try {
      const cam = g.camera?.();
      const controls = g.controls?.() as Graph3DControls | undefined;
      const target = controls?.target || { x: 0, y: 0, z: 0 };
      g.cameraPosition(
        {
          x: target.x + (cam.position.x - target.x) * factor,
          y: target.y + (cam.position.y - target.y) * factor,
          z: target.z + (cam.position.z - target.z) * factor,
        },
        undefined,
        240,
      );
    } catch {
      /* noop */
    }
  };

  if (webglFail) {
    return (
      <div className="my-10 rounded-md border border-amber-300 bg-amber-50 p-4 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
        <p className="font-medium">{$t('components.dashboard.knowledge-graph3d.KnowledgeGraph3D.3')}</p>
        <p className="mt-1 opacity-80">{$t('components.dashboard.knowledge-graph3d.KnowledgeGraph3D.4')}</p>
        <Button variant="outline" size="sm" className="mt-2 h-6 px-2 text-xs" onClick={onExit3D}>
          {$t('components.dashboard.knowledge-graph3d.KnowledgeGraph3D.5')}
        </Button>
      </div>
    );
  }

  if (initError) {
    return (
      <div className="my-10 rounded-md border border-amber-300 bg-amber-50 p-4 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
        <p className="font-medium">{$t('components.dashboard.knowledge-graph3d.KnowledgeGraph3D.6')}</p>
        <p className="mt-1 font-mono opacity-80">{initError}</p>
        <Button variant="outline" size="sm" className="mt-2 h-6 px-2 text-xs" onClick={onExit3D}>
          {$t('components.dashboard.knowledge-graph3d.KnowledgeGraph3D.7')}
        </Button>
      </div>
    );
  }

  return (
    <div>
      <Graph3DToolbar
        ready={ready}
        autoRotate={autoRotate}
        onAutoRotateChange={setAutoRotate}
        onZoomIn={() => zoomBy(1 / 1.25)}
        onZoomOut={() => zoomBy(1.25)}
        onFit={() => {
          const g = graphRef.current;
          if (g) fitGraphModel(g, graphData.nodes, 650);
        }}
        onExit3D={onExit3D}
      />
      {/* 3D container with zero React children + sibling mask. */}
      <div
        style={{
          width: '100%',
          height,
          borderRadius: 8,
          overflow: 'hidden',
        }}
        className="relative border border-border/60"
      >
        <div ref={containerRef} className="absolute inset-0" />
        {!ready ? (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2.5">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden="true" />
            <span className="text-xs text-muted-foreground">{$t('components.dashboard.knowledge-graph3d.KnowledgeGraph3D.8')}</span>
          </div>
        ) : null}
      </div>
      <div className="mt-1 text-xs text-muted-foreground">
        {$t('components.dashboard.knowledge-graph3d.KnowledgeGraph3D.9')}
      </div>
    </div>
  );
}

export default KnowledgeGraph3D;
