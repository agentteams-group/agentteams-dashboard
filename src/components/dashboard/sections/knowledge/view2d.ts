// ── 2D cluster rectangle layout (v4, round 12; replaces the v2/v3 layered radial; same algorithm and values as the plugin KnowledgeBase) ──
// Structural problems of the radial layout (install feedback 9/18 "very messy, not intuitive, hard to see"):
//   ① nodes arranged along the ring by arc length → labels rotated and squeezed along the arc; with many clusters it becomes a blur;
//   ② depth rings + concentric overflow rings → files of one category scattered over different radii, hierarchy not visible;
//   ③ all cross-cluster edges are node-level curves → hairball.
// v4 = cluster rectangle block:
//   one block per cluster (hub banner on top + member grid), generous spacing between blocks (BLOCK_GAP_*);
//   labels laid out horizontally, never overlapping (guaranteed by the grid); cross-cluster edges converge into one "block-to-block" line
//   (hub center to hub center, deduplicated per cluster pair) — the hairball disappears;
//   dashed cluster outline box = visual anchor for cluster separation (replaces the v3 sector boundary arcs).
// Pure functions, no Math.random — deterministic layout reproducible in unit tests (same discipline as v2/v3).
// (Split out of knowledge-section.tsx, A5 pure refactor.)

import { nd_virtual } from './shared';
import type { GNode } from './types';

export interface RadialView { minX: number; minY: number; width: number; height: number }

/** Cluster block bounding box (renders the dashed box + focus viewport). */
export interface ClusterBlock { hubId: string; minX: number; minY: number; w: number; h: number }

// Geometry constants (same values on both sides — the plugin mirrors them verbatim; do not tune one side only).
export const KB2D = {
  CHIP_H: 26,        // member node chip height
  HUB_H: 34,         // hub (cluster banner) chip height
  CHIP_PAD_X: 12,    // chip left/right padding (each)
  FONT_W: 6.2,       // average Latin glyph width for the 11px font
  FONT_W_CJK: 11,    // CJK full-width glyph width for the 11px font (= font size, 1:1; same as the plugin since 12.12)
  MIN_W: 44,
  MAX_W: 180,
  GAP_X: 16,         // grid column gap within a cluster
  GAP_Y: 14,         // grid row gap within a cluster
  HUB_GAP_Y: 12,     // gap between hub and member grid
  BLOCK_GAP_X: 88,   // horizontal spacing between cluster blocks ("separate the clusters")
  BLOCK_GAP_Y: 72,   // vertical spacing between cluster blocks
  ROW_MAX_W: 1560,   // block flow wrap threshold
  PAD: 64,           // viewport padding
} as const;

/** Zoom clamping: zoom = fit.width / vb.width must lie within [minZoom, maxZoom];
 * when out of bounds, scale back anchored at the current viewport center. Panning is unrestricted (free drag, reset button as fallback). */
export function clampZoomView(
  vb: RadialView,
  fit: RadialView,
  minZoom = 0.25,
  maxZoom = 8,
): RadialView {
  const zoom = fit.width / vb.width;
  if (zoom >= minZoom && zoom <= maxZoom) return vb;
  const target = zoom < minZoom ? minZoom : maxZoom;
  const width = fit.width / target;
  const cx = vb.minX + vb.width / 2;
  const cy = vb.minY + vb.height / 2;
  return { minX: cx - width / 2, minY: cy - (vb.height * (width / vb.width)) / 2, width, height: vb.height * (width / vb.width) };
}

/** Focus target: a cluster (block) or a single node neighborhood. */
export type FocusTarget = { kind: 'sector'; hubId: string } | { kind: 'node'; id: string };

/** Bounding box of a set of points + padding (focus viewport). Empty set → null. */
export function focusView(points: Array<{ x: number; y: number }>, pad = 70): RadialView | null {
  if (points.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { minX: minX - pad, minY: minY - pad, width: maxX - minX + pad * 2, height: maxY - minY + pad * 2 };
}

/** CJK-weighted text pixel width (11px font: CJK/full-width ≈ font size, Latin ≈ FONT_W).
 *  12.12: the old label.length * FONT_W underestimated Chinese names by ~44%, so text spilled out of rounded chips and overlapped
 *  (one root cause of the "overlapping clusters" report raised again on both sides); chipWidth and label truncation share one width estimate.
 *  Same as the plugin's KnowledgeBase.textWidthUnits, same values. */
export function textWidthUnits(label: string): number {
  let units = 0;
  for (const ch of label) {
    units += /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f]/.test(ch)
      ? KB2D.FONT_W_CJK
      : KB2D.FONT_W;
  }
  return units;
}

/** chip width: estimated from label, clamped to [MIN_W, MAX_W]. */
export function chipWidth(label: string, h: number = KB2D.CHIP_H): number {
  void h; // Width is independent of height; the signature is kept to ease alignment across both sides
  const w = textWidthUnits(label) + KB2D.CHIP_PAD_X * 2;
  return Math.min(KB2D.MAX_W, Math.max(KB2D.MIN_W, Math.round(w)));
}

export interface ClusterLayout {
  /** node id → chip center. */
  pos: Map<string, { x: number; y: number }>;
  /** node id → chip size (rendered rect). */
  size: Map<string, { w: number; h: number }>;
  /** node id → node id of its cluster hub. */
  sectorOf: Map<string, string>;
  /** list of cluster hub node ids (order = cluster order). */
  hubs: string[];
  /** cluster block bounding boxes (dashed box + focus). */
  blocks: ClusterBlock[];
  /** auto-fit viewport. */
  view: RadialView;
}

export function clusterGridLayout(
  nodes: GNode[],
  edgePairs: Array<[string, string]>,
  agentOrder?: string[],
): ClusterLayout {
  const n = nodes.length;
  const empty: ClusterLayout = {
    pos: new Map(),
    size: new Map(),
    sectorOf: new Map(),
    hubs: [],
    blocks: [],
    view: { minX: -380, minY: -210, width: 760, height: 420 },
  };
  if (n === 0) return empty;
  const idxOf = new Map<string, number>(nodes.map((nd, i) => [nd.id, i]));
  const adj: number[][] = Array.from({ length: n }, () => []);
  const deg = new Array<number>(n).fill(0);
  for (const [a, b] of edgePairs) {
    const i = idxOf.get(a);
    const j = idxOf.get(b);
    if (i == null || j == null || i === j) continue;
    adj[i].push(j); adj[j].push(i); deg[i] += 1; deg[j] += 1;
  }
  // 1) cluster = connected component (v4 semantics: one block = one connected cluster).
  //    Exception in aggregate mode: clusters are partitioned by the agent field (Worker blocks), not cut up by cross-Worker links.
  const degRank = (x: number, y: number) =>
    // Descending: highest degree first (hub = most connected file in the cluster). v3's deg[x]-deg[y] was ascending,
    // so the hub got the lowest-degree leaf — caught by R12 plugin smoke T1, fixed on both sides.
    deg[y] - deg[x] || nodes[x].label.localeCompare(nodes[y].label) || x - y;
  const sectorIdx = new Array<number>(n).fill(-1);
  const sectors: { hub: number }[] = [];
  if (agentOrder && agentOrder.length > 0) {
    agentOrder.forEach((agent, si) => {
      const members: number[] = [];
      nodes.forEach((nd, i) => { if (nd.agent === agent) members.push(i); });
      if (members.length === 0) return;
      let hub = -1;
      for (const i of members) if (nd_virtual(nodes[i])) { hub = i; break; }
      if (hub < 0) { members.sort(degRank); hub = members[0]; }
      sectors.push({ hub });
      nodes.forEach((nd, i) => { if (nd.agent === agent) sectorIdx[i] = si; });
    });
  } else {
    // Connected components (order determined by smallest node index) → one cluster per component:
    // hub = the virtual root in the component (first one); no virtual → the highest-degree node in the component.
    const comp = new Array<number>(n).fill(-1);
    let ci = 0;
    for (let s = 0; s < n; s += 1) {
      if (comp[s] !== -1) continue;
      const queue = [s];
      comp[s] = ci;
      let head = 0;
      while (head < queue.length) {
        const u = queue[head];
        head += 1;
        for (const v of adj[u]) if (comp[v] === -1) { comp[v] = ci; queue.push(v); }
      }
      ci += 1;
    }
    for (let c = 0; c < ci; c += 1) {
      const members: number[] = [];
      for (let i = 0; i < n; i += 1) if (comp[i] === c) members.push(i);
      let hub = -1;
      for (const i of members) if (nd_virtual(nodes[i])) { hub = i; break; }
      if (hub < 0) { members.sort(degRank); hub = members[0]; }
      sectors.push({ hub });
      members.forEach((i) => { sectorIdx[i] = sectors.length - 1; });
    }
  }
  if (sectors.length === 0) sectors.push({ hub: 0 });
  // Unassigned nodes (agent not in the list/stale data) → attach to the last cluster, so no points are lost.
  nodes.forEach((_, i) => { if (sectorIdx[i] === -1) sectorIdx[i] = sectors.length - 1; });
  const depth = new Array<number>(n).fill(-1);
  {
    const queue: number[] = [];
    sectors.forEach((s) => { depth[s.hub] = 0; queue.push(s.hub); });
    let head = 0;
    while (head < queue.length) {
      const u = queue[head];
      head += 1;
      for (const v of adj[u]) {
        if (depth[v] === -1) { depth[v] = depth[u] + 1; queue.push(v); }
      }
    }
    for (let i = 0; i < n; i += 1) if (depth[i] === -1) depth[i] = 1;
  }
  // 2) Lay out blocks cluster by cluster: hub banner on top + member grid (depth ascending → label ascending, deterministic).
  const pos = new Map<string, { x: number; y: number }>();
  const size = new Map<string, { w: number; h: number }>();
  const sectorOf = new Map<string, string>();
  interface PlacedBlock { hub: number; members: number[]; w: number; h: number; hubW: number }
  const placed: PlacedBlock[] = sectors.map((s) => {
    const members: number[] = [];
    for (let i = 0; i < n; i += 1) {
      if (sectorIdx[i] === sectors.indexOf(s) && i !== s.hub) members.push(i);
    }
    members.sort((x, y) => depth[x] - depth[y] || nodes[x].label.localeCompare(nodes[y].label) || x - y);
    const m = members.length;
    const cols = m <= 1 ? 1 : m <= 3 ? 2 : m <= 8 ? 3 : m <= 15 ? 4 : m <= 24 ? 5 : 6;
    const rows = Math.ceil(m / cols);
    const widths = members.map((i) => chipWidth(nodes[i].label));
    const cellW = widths.length > 0 ? Math.max(...widths) : 0;
    const hubW = chipWidth(nodes[s.hub].label, KB2D.HUB_H);
    const gridW = cols * cellW + (cols - 1) * KB2D.GAP_X;
    const w = Math.max(gridW, hubW);
    const h = KB2D.HUB_H + KB2D.HUB_GAP_Y + (rows > 0 ? rows * KB2D.CHIP_H + (rows - 1) * KB2D.GAP_Y : 0);
    return { hub: s.hub, members, w, h, hubW };
  });
  // 3) Block flow layout (in cluster order, wrap past ROW_MAX_W, each row centered as a whole).
  const rowsBlocks: PlacedBlock[][] = [];
  {
    let row: PlacedBlock[] = [];
    let rowW = 0;
    for (const b of placed) {
      const need = row.length === 0 ? b.w : rowW + KB2D.BLOCK_GAP_X + b.w;
      if (row.length > 0 && need > KB2D.ROW_MAX_W) {
        rowsBlocks.push(row);
        row = [b];
        rowW = b.w;
      } else {
        row.push(b);
        rowW = need;
      }
    }
    if (row.length > 0) rowsBlocks.push(row);
  }
  // 12.12: yTop switched to accumulated row heights (the old ri*(max height of this row + gap) overlapped across rows when row heights differed —
  // the real root cause of "overlapping clusters"; same fix as the plugin (reproduced numerically: 588×104px block overlap).
  let yAcc = 0;
  rowsBlocks.forEach((row) => {
    const rowW = row.reduce((acc, b) => acc + b.w, 0) + (row.length - 1) * KB2D.BLOCK_GAP_X;
    let x = -rowW / 2;
    const yTop = yAcc;
    yAcc += Math.max(...row.map((b) => b.h)) + KB2D.BLOCK_GAP_Y;
    for (const b of row) {
      // Blocks in a row are top-aligned (hub banners on one line, most intuitive).
      const cx = x + b.w / 2;
      const hubY = yTop + KB2D.HUB_H / 2;
      pos.set(nodes[b.hub].id, { x: cx, y: hubY });
      size.set(nodes[b.hub].id, { w: b.hubW, h: KB2D.HUB_H });
      sectorOf.set(nodes[b.hub].id, nodes[b.hub].id);
      const m = b.members.length;
      const cols = m <= 1 ? 1 : m <= 3 ? 2 : m <= 8 ? 3 : m <= 15 ? 4 : m <= 24 ? 5 : 6;
      const widths = b.members.map((i) => chipWidth(nodes[i].label));
      const cellW = widths.length > 0 ? Math.max(...widths) : 0;
      const gridX0 = x + (b.w - (cols * cellW + (cols - 1) * KB2D.GAP_X)) / 2;
      const gridY0 = yTop + KB2D.HUB_H + KB2D.HUB_GAP_Y;
      b.members.forEach((i, k) => {
        const r = Math.floor(k / cols);
        const c = k % cols;
        const nw = chipWidth(nodes[i].label);
        const px = gridX0 + c * (cellW + KB2D.GAP_X) + cellW / 2;
        const py = gridY0 + r * (KB2D.CHIP_H + KB2D.GAP_Y) + KB2D.CHIP_H / 2;
        pos.set(nodes[i].id, { x: px, y: py });
        size.set(nodes[i].id, { w: nw, h: KB2D.CHIP_H });
        sectorOf.set(nodes[i].id, nodes[b.hub].id);
      });
      x += b.w + KB2D.BLOCK_GAP_X;
    }
  });
  // 4) Cluster block bounding box (expanded by chip half-width and half-height).
  const blocks: ClusterBlock[] = placed.map((b) => {
    // Block origin = left edge x0 within the row (rendering needs x0 — here derived back from the hub center).
    const hubPos = pos.get(nodes[b.hub].id)!;
    return {
      hubId: nodes[b.hub].id,
      minX: hubPos.x - b.w / 2,
      minY: hubPos.y - KB2D.HUB_H / 2 - 8,
      w: b.w + 16,
      h: b.h + 16,
    };
  });
  // 5) Auto-fit viewport.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  blocks.forEach((b) => {
    minX = Math.min(minX, b.minX); minY = Math.min(minY, b.minY);
    maxX = Math.max(maxX, b.minX + b.w); maxY = Math.max(maxY, b.minY + b.h);
  });
  if (!Number.isFinite(minX)) { minX = -380; minY = -210; maxX = 380; maxY = 210; }
  return {
    pos,
    size,
    sectorOf,
    hubs: sectors.map((s) => nodes[s.hub].id),
    blocks,
    view: { minX: minX - KB2D.PAD, minY: minY - KB2D.PAD, width: maxX - minX + KB2D.PAD * 2, height: maxY - minY + KB2D.PAD * 2 },
  };
}
