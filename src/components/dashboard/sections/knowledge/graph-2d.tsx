'use client';

// ── 2D graph subcomponent (v4: cluster rectangle blocks + zoom/pan + focus) ──────────────────────
// Round 12 (install-check feedback 9/18 evening "2D is messy, not intuitive, hard to read"):
//   ① Layout = cluster rectangle blocks (clusterGridLayout): hub banner on top + member grid,
//      large gaps between blocks, labels laid out horizontally and never overlapping (grid guarantees it) — intuitive = "folders";
//   ② Cross-cluster edges converge into one block-to-block line (hub center link, cluster pairs deduplicated) — hairball gone;
//   ③ Dashed cluster outline box = visual anchor for cluster separation;
//   ④ Zoom/pan/focus/hover highlight/Esc interactions same as v3 (wheel anchor zoom 0.25×–8×).
// (Split from knowledge-section.tsx, A5 pure refactor.)

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { nd_virtual } from './shared';
import type { GEdge, GNode } from './types';
import {
  clampZoomView,
  focusView,
  textWidthUnits,
  type ClusterBlock,
  type FocusTarget,
  type RadialView,
} from './view2d';
import { $t } from '@/lib/i18n';

export function KnowledgeGraph({
  nodes,
  edges,
  pos,
  size,
  blocks,
  view,
  onSelect,
  agentPalette,
  sectorOf,
  hubs,
}: {
  nodes: GNode[];
  edges: GEdge[];
  pos: Map<string, { x: number; y: number }>;
  /** Node id → chip size (v4 rectangular chip rendering). */
  size: Map<string, { w: number; h: number }>;
  /** Cluster block bounding box (v4 dashed box). */
  blocks: ClusterBlock[];
  view: RadialView;
  onSelect: (_path: string, _agent?: string) => void;
  /** Aggregate mode: color by Worker (same as plugin agentLegend). */
  agentPalette?: { name: string; color: string }[];
  /** Node id → owning cluster hub id (produced by clusterGridLayout, for focus membership). */
  sectorOf?: Map<string, string>;
  /** Cluster hub id list (focus targets + dashed box order). */
  hubs?: string[];
}) {
  const [hover, setHover] = useState<number | null>(null);
  // v3: current viewport (initial = auto-fit view), focus target, drag state.
  const [vb, setVb] = useState<RadialView>(view);
  const [focus, setFocus] = useState<FocusTarget | null>(null);
  const [panning, setPanning] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const vbRef = useRef(vb);
  const focusRef = useRef(focus);
  const animRaf = useRef(0);
  const dragRef = useRef<{ startX: number; startY: number; vb0: RadialView; moved: boolean } | null>(null);

  // Layout swap (switch Worker/aggregate) → reset zoom and focus (state adjustment during render —
  // the React docs "adjusting state when props change" pattern, not setState in an effect).
  const layoutSig = `${view.minX},${view.minY},${view.width},${view.height}#${pos.size}`;
  const [layoutSigRef, setLayoutSigRef] = useState(layoutSig);
  if (layoutSig !== layoutSigRef) {
    setLayoutSigRef(layoutSig);
    setVb(view);
    setFocus(null);
  }
  // Event handlers/animation frames read ref mirrors (synced in effects, no ref writes during render).
  useEffect(() => { vbRef.current = vb; });
  useEffect(() => { focusRef.current = focus; });

  const cancelAnim = useCallback(() => {
    if (animRaf.current) cancelAnimationFrame(animRaf.current);
    animRaf.current = 0;
  }, []);
  const animateTo = useCallback((target: RadialView, ms = 320) => {
    cancelAnim();
    const from = { ...vbRef.current };
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      const e = 1 - Math.pow(1 - k, 3); // easeOutCubic
      setVb({
        minX: from.minX + (target.minX - from.minX) * e,
        minY: from.minY + (target.minY - from.minY) * e,
        width: from.width + (target.width - from.width) * e,
        height: from.height + (target.height - from.height) * e,
      });
      if (k < 1) animRaf.current = requestAnimationFrame(step);
    };
    animRaf.current = requestAnimationFrame(step);
  }, [cancelAnim]);
  useEffect(() => cancelAnim, [cancelAnim]);

  // Cluster root set: prefer radialLayout hubs; otherwise fall back to virtual roots.
  const hubSet = useMemo(
    () => new Set(hubs && hubs.length > 0 ? hubs : nodes.filter(nd_virtual).map((nd) => nd.id)),
    [hubs, nodes],
  );
  // Focused root = virtual cluster root (category root/Worker root, not a file) → single click = focus cluster.
  // A pseudo root (top-degree file used as hub when there is no virtual root) is still a file → single click keeps preview,
  // double click = focus its sector (hubSet branch) — otherwise no node in a rootless graph could open a preview.
  const focusHubSet = useMemo(
    () => new Set([...hubSet].filter((id) => {
      const nd = nodes.find((x) => x.id === id);
      return nd ? nd_virtual(nd) : false;
    })),
    [hubSet, nodes],
  );

  // Focus set: sector = all members; node = node + first-degree neighbors.
  const focusSet = useMemo<Set<string> | null>(() => {
    if (!focus) return null;
    const s = new Set<string>();
    if (focus.kind === 'sector') {
      nodes.forEach((nd) => {
        if ((sectorOf?.get(nd.id) ?? nd.id) === focus.hubId) s.add(nd.id);
      });
      if (s.size === 0) s.add(focus.hubId);
    } else {
      s.add(focus.id);
      edges.forEach((e) => {
        if (nodes[e.s].id === focus.id) s.add(nodes[e.t].id);
        if (nodes[e.t].id === focus.id) s.add(nodes[e.s].id);
      });
    }
    return s;
  }, [focus, nodes, edges, sectorOf]);

  const applyFocus = useCallback((target: FocusTarget | null) => {
    cancelAnim();
    setFocus(target);
    if (!target) {
      animateTo(view, 320);
      return;
    }
    const ids = new Set<string>();
    if (target.kind === 'sector') {
      nodes.forEach((nd) => {
        if ((sectorOf?.get(nd.id) ?? nd.id) === target.hubId) ids.add(nd.id);
      });
    } else {
      ids.add(target.id);
      edges.forEach((e) => {
        if (nodes[e.s].id === target.id) ids.add(nodes[e.t].id);
        if (nodes[e.t].id === target.id) ids.add(nodes[e.s].id);
      });
    }
    const pts = [...ids]
      .map((id) => pos.get(id))
      .filter((p): p is { x: number; y: number } => Boolean(p));
    animateTo(focusView(pts) ?? view, 320);
  }, [nodes, edges, pos, sectorOf, view, animateTo, cancelAnim]);

  // Esc exits focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && focusRef.current) applyFocus(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [applyFocus]);

  // wheel zoom: native non-passive listener (React's synthetic onWheel is passive,
  // preventDefault has no effect → the page would scroll along).
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      cancelAnim();
      const vb0 = vbRef.current;
      const factor = e.deltaY < 0 ? 1 / 1.18 : 1.18;
      let ax = vb0.minX + vb0.width / 2;
      let ay = vb0.minY + vb0.height / 2;
      try {
        const ctm = svg.getScreenCTM();
        if (ctm) {
          const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
          ax = pt.x;
          ay = pt.y;
        } else {
          const rect = svg.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            ax = vb0.minX + ((e.clientX - rect.left) / rect.width) * vb0.width;
            ay = vb0.minY + ((e.clientY - rect.top) / rect.height) * vb0.height;
          }
        }
      } catch {
        /* jsdom: anchor falls back to viewport center */
      }
      const w1 = vb0.width * factor;
      const h1 = vb0.height * factor;
      const fx = (ax - vb0.minX) / vb0.width;
      const fy = (ay - vb0.minY) / vb0.height;
      setVb(clampZoomView({ minX: ax - fx * w1, minY: ay - fy * h1, width: w1, height: h1 }, view));
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [view, cancelAnim]);

  const zoomBy = useCallback((factor: number) => {
    const vb0 = vbRef.current;
    const w1 = vb0.width * factor;
    const h1 = vb0.height * factor;
    const cx = vb0.minX + vb0.width / 2;
    const cy = vb0.minY + vb0.height / 2;
    animateTo(clampZoomView({ minX: cx - w1 / 2, minY: cy - h1 / 2, width: w1, height: h1 }, view), 160);
  }, [animateTo, view]);

  // Drag to pan (displacement <4px counts as a background click → exit focus).
  const onSvgMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    cancelAnim();
    dragRef.current = { startX: e.clientX, startY: e.clientY, vb0: { ...vbRef.current }, moved: false };
  };
  const onSvgMouseMove = (e: React.MouseEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    const svg = svgRef.current;
    if (!svg) return;
    let scale = d.vb0.width / Math.max(1, svg.getBoundingClientRect().width);
    try {
      const ctm = svg.getScreenCTM();
      if (ctm && ctm.a) scale = 1 / ctm.a;
    } catch {
      /* fall back to bounding rect conversion */
    }
    if (!panning) setPanning(true);
    setVb({ ...d.vb0, minX: d.vb0.minX - dx * scale, minY: d.vb0.minY - dy * scale });
  };
  const onSvgMouseUp = () => {
    const d = dragRef.current;
    dragRef.current = null;
    setPanning(false);
    if (d && !d.moved && focusRef.current) applyFocus(null);
  };

  const adjacent = useMemo(() => {
    const set = new Set<number>();
    if (hover != null) {
      set.add(hover);
      edges.forEach((e, i) => {
        if (e.s === hover || e.t === hover) { set.add(i); }
      });
    }
    return set;
  }, [hover, edges]);
  // Cross-cluster edge convergence: only one hub→hub line per cluster pair (block-to-block); intra-cluster edges are node-level.
  // Note: must be before the empty-state early return (hook order is an iron rule).
  const crossHubEdges = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ i: number; a: string; b: string }> = [];
    edges.forEach((e, i) => {
      const sa = sectorOf?.get(nodes[e.s].id) ?? nodes[e.s].id;
      const sb = sectorOf?.get(nodes[e.t].id) ?? nodes[e.t].id;
      if (sa === sb) return;
      const key = sa < sb ? `${sa}|${sb}` : `${sb}|${sa}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ i, a: sa, b: sb });
    });
    return out;
  }, [edges, nodes, sectorOf]);
  // v4: grid layout labels never overlap → every node always has a label (no more thinning/allowlist).
  if (nodes.length === 0) {
    return <p className="p-4 text-xs text-muted-foreground">{$t('components.dashboard.sections.knowledge.graph-2d.KnowledgeGraph.1')}</p>;
  }
  const colorOf = (i: number): string => {
    const node = nodes[i];
    if (agentPalette && node.agent) {
      return agentPalette.find((l) => l.name === node.agent)?.color ?? '#8c8c8c';
    }
    return node.isMemory ? '#f59e0b' : '#6366f1';
  };
  const strokeOf = (i: number): string => {
    if (agentPalette && nodes[i].agent) return 'rgba(0,0,0,0.35)';
    return nodes[i].isMemory ? '#b45309' : '#4338ca';
  };
  const dimmed = (id: string): boolean => focusSet != null && !focusSet.has(id);
  const focusLabel = focus
    ? nodes.find((nd) => (focus.kind === 'sector' ? nd.id === focus.hubId : nd.id === focus.id))?.label
    : null;
  const hubColorOf = (hubId: string): string => {
    const i = nodes.findIndex((nd) => nd.id === hubId);
    return i >= 0 ? colorOf(i) : '#8c8c8c';
  };
  return (
    <div className="relative h-full w-full overflow-hidden">
      <svg
        ref={svgRef}
        viewBox={`${vb.minX} ${vb.minY} ${vb.width} ${vb.height}`}
        className="h-full w-full"
        style={{ cursor: panning ? 'grabbing' : 'grab', touchAction: 'none' }}
        role="img"
        aria-label={$t('components.dashboard.sections.knowledge.graph-2d.KnowledgeGraph.2')}
        onMouseDown={onSvgMouseDown}
        onMouseMove={onSvgMouseMove}
        onMouseUp={onSvgMouseUp}
        onMouseLeave={() => { dragRef.current = null; setPanning(false); }}
      >
        {/* ③ Dashed cluster boxes (visual anchor for cluster separation, replaces v3 sector boundary arcs). */}
        {blocks.map((b) => (
          <rect
            key={`blk-${b.hubId}`}
            x={b.minX}
            y={b.minY}
            width={b.w}
            height={b.h}
            rx={16}
            fill={hubColorOf(b.hubId)}
            fillOpacity={0.045}
            stroke={hubColorOf(b.hubId)}
            strokeOpacity={0.3}
            strokeWidth={1}
            strokeDasharray="4 5"
          />
        ))}
        {/* ②a Intra-cluster edges: node-level (under chips, adjacent edges highlight on hover). */}
        {edges.map((e, i) => {
          const sa = sectorOf?.get(nodes[e.s].id) ?? nodes[e.s].id;
          const sb = sectorOf?.get(nodes[e.t].id) ?? nodes[e.t].id;
          if (sa !== sb) return null; // cross-cluster edges go to the hub line layer below
          const a = pos.get(nodes[e.s].id);
          const b = pos.get(nodes[e.t].id);
          if (!a || !b) return null;
          const inFocus = focusSet ? (focusSet.has(nodes[e.s].id) && focusSet.has(nodes[e.t].id) ? 1 : 0.1) : 1;
          return (
            <line
              key={i}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke={hover != null && adjacent.has(i) ? '#f59e0b' : '#94a3b8'}
              strokeOpacity={(hover == null ? 0.35 : adjacent.has(i) ? 0.9 : 0.1) * inFocus}
              strokeWidth={hover != null && adjacent.has(i) ? 1.8 : 1.2}
            />
          );
        })}
        {/* ②b Cross-cluster edges: one block-level hub→hub line after deduplicating cluster pairs (v4 hairball fix). */}
        {crossHubEdges.map(({ a, b }) => {
          const pa = pos.get(a);
          const pb = pos.get(b);
          if (!pa || !pb) return null;
          const inFocus = focusSet ? (focusSet.has(a) && focusSet.has(b) ? 1 : 0.15) : 1;
          return (
            <line
              key={`x-${a}-${b}`}
              x1={pa.x}
              y1={pa.y}
              x2={pb.x}
              y2={pb.y}
              stroke={hubColorOf(a)}
              strokeOpacity={0.22 * inFocus}
              strokeWidth={1.4}
            />
          );
        })}
        {/* ① Nodes = rectangular chips (labels always shown, grid guarantees no overlap; hover = thicker stroke + neighbors kept). */}
        {nodes.map((node, i) => {
          const p = pos.get(node.id);
          const s = size.get(node.id);
          if (!p || !s) return null;
          const isHub = hubSet.has(node.id);
          const dim = dimmed(node.id);
          const hovered = hover === i;
          const active = hover == null || adjacent.has(i);
          // 12.12: truncation accumulates CJK-weighted width character by character (same measure as chipWidth), no longer a flat / FONT_W.
          let usedW = 0;
          let maxChars = 0;
          for (let ci = 0; ci < node.label.length; ci += 1) {
            const cw = textWidthUnits(node.label[ci]);
            if (usedW + cw > s.w - 14) break;
            usedW += cw;
            maxChars = ci + 1;
          }
          maxChars = Math.max(3, maxChars);
          const shown = node.label.length > maxChars ? `${node.label.slice(0, maxChars - 1)}…` : node.label;
          return (
            <g
              key={node.id}
              transform={`translate(${p.x}, ${p.y})`}
              className="cursor-pointer"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onClick={(e) => {
                e.stopPropagation(); // don't trigger the svg background logic (exit focus)
                if (focusHubSet.has(node.id)) {
                  applyFocus({ kind: 'sector', hubId: node.id });
                  return;
                }
                onSelect(node.path, node.agent);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (isHub) applyFocus({ kind: 'sector', hubId: node.id });
                else applyFocus({ kind: 'node', id: node.id });
              }}
            >
              <rect
                x={-s.w / 2}
                y={-s.h / 2}
                width={s.w}
                height={s.h}
                rx={s.h / 2}
                fill={colorOf(i)}
                fillOpacity={dim ? 0.06 : hovered ? 0.32 : isHub ? 0.22 : 0.13}
                stroke={strokeOf(i)}
                strokeOpacity={dim ? 0.15 : hovered ? 1 : 0.75}
                strokeWidth={hovered ? 2 : isHub ? 1.6 : 1.2}
              />
              <text
                y={4}
                textAnchor="middle"
                className="select-none"
                fontSize={isHub ? 11.5 : 11}
                fontWeight={isHub ? 600 : 400}
                fill="currentColor"
                opacity={dim ? 0.2 : active ? 0.92 : 0.3}
                style={{ paintOrder: 'stroke' }}
                stroke="var(--card)"
                strokeWidth="3"
                strokeLinejoin="round"
              >
                {shown}
              </text>
              {!dim && <title>{node.label}</title>}
            </g>
          );
        })}
      </svg>
      {/* ② Focus chip (click to exit). */}
      {focus && (
        <button
          type="button"
          onClick={() => applyFocus(null)}
          className="absolute left-2 top-2 rounded-md border border-violet-500/40 bg-violet-500/10 px-2 py-0.5 text-xs text-violet-700 hover:bg-violet-500/20 dark:text-violet-300"
        >
          {$t('components.dashboard.sections.knowledge.graph-2d.KnowledgeGraph.4', focusLabel ?? $t('components.dashboard.sections.knowledge.graph-2d.KnowledgeGraph.3'))}
        </button>
      )}
      {/* ① Zoom controls. */}
      <div className="absolute right-2 top-2 flex flex-col gap-1">
        <button type="button" onClick={() => zoomBy(1 / 1.5)} title={$t('components.dashboard.sections.knowledge.graph-2d.KnowledgeGraph.5')} aria-label={$t('components.dashboard.sections.knowledge.graph-2d.KnowledgeGraph.6')}
          className="h-6 w-6 rounded-md border border-border bg-background/85 text-sm leading-none hover:bg-accent">{$t('components.dashboard.sections.knowledge.graph-2d.KnowledgeGraph.7')}</button>
        <button type="button" onClick={() => zoomBy(1.5)} title={$t('components.dashboard.sections.knowledge.graph-2d.KnowledgeGraph.8')} aria-label={$t('components.dashboard.sections.knowledge.graph-2d.KnowledgeGraph.9')}
          className="h-6 w-6 rounded-md border border-border bg-background/85 text-sm leading-none hover:bg-accent">{$t('components.dashboard.sections.knowledge.graph-2d.KnowledgeGraph.10')}</button>
        <button type="button" onClick={() => { setFocus(null); animateTo(view, 320); }} title={$t('components.dashboard.sections.knowledge.graph-2d.KnowledgeGraph.11')} aria-label={$t('components.dashboard.sections.knowledge.graph-2d.KnowledgeGraph.12')}
          className="h-6 w-6 rounded-md border border-border bg-background/85 text-sm leading-none hover:bg-accent">⟳</button>
      </div>
      <div className="pointer-events-none absolute bottom-1 left-2 text-xs text-muted-foreground">
        {$t('components.dashboard.sections.knowledge.graph-2d.KnowledgeGraph.13')}
      </div>
    </div>
  );
}
