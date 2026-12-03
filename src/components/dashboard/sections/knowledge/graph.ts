// v4 graph model (aligned with the plugin kb_graph / QwenPaw ReMe graph_snapshot_step):
//  nodes = md files + virtual category roots (generated only when digest/{bucket} is non-empty)
//        + gray dots for unresolved references (wikilink pointing to a nonexistent file, not openable);
//  edges = structural edges (category root → bucket files, any depth)
//        + fallback hub (with no digest buckets, MEMORY.md → depth-1 memory files)
//        + [[wikilink]] (including |alias / #anchor)
//        + →/← path block references (ReMe inlinks/outlinks line convention).
//  Pure functions (paths+contents → graph), unit tests call them directly without mocking fetch.
// (Split out of knowledge-section.tsx, A5 pure refactor.)

import { DIGEST_BUCKETS, extractWikilinks, stem } from './shared';
import type { GEdge, GNode } from './types';

export function assembleGraph(
  paths: string[],
  contents: (string | null)[],
): { nodes: Omit<GNode, 'agent'>[]; edges: GEdge[] } {
  const nodes: Omit<GNode, 'agent'>[] = paths.map((p) => ({
    id: p,
    path: p,
    label: stem(p),
    deg: 0,
    isMemory: p === 'MEMORY.md',
  }));
  // Virtual category roots — generated only when non-empty (empty root nodes would clutter the frontend; same as the plugin).
  for (const b of DIGEST_BUCKETS) {
    if (paths.some((p) => p.startsWith(`digest/${b}/`))) {
      nodes.push({
        id: `virtual:${b}`, path: `virtual:${b}`, label: b,
        deg: 0, isMemory: false, virtual: true,
      });
    }
  }
  // Normalized index: target (full path / filename, .md may be missing) → file path.
  // Isomorphic to the plugin's norm_map (four keys: path + path without .md + tail + tail without .md),
  // with keys additionally lowercased: [[MEMORY]] must match 'MEMORY.md' (uppercase convention in cluster KBs).
  const normMap = new Map<string, string>();
  for (const p of paths) {
    const add = (k: string) => {
      const kk = k.toLowerCase();
      if (!normMap.has(kk)) normMap.set(kk, p); // multiple files with the same stem = first one (consistent with v2/v3)
    };
    add(p);
    if (p.toLowerCase().endsWith('.md')) add(p.slice(0, -3));
    const tail = p.split('/').pop() ?? p;
    add(tail);
    if (tail.toLowerCase().endsWith('.md')) add(tail.slice(0, -3));
  }
  const indexById = new Map<string, number>();
  nodes.forEach((n, i) => indexById.set(n.id, i));
  const resolveTarget = (raw: string): string | null => {
    const t = raw.trim().replace(/^['"`]+|['"`]+$/g, '').trim();
    if (!t || t.startsWith('http') || t.startsWith('/')) return null;
    const cands = [t];
    const rs = t.replace(/\/+$/, '');
    if (rs !== t) cands.push(rs);
    cands.push(t.endsWith('.md') ? t.slice(0, -3) : `${t}.md`);
    for (const c of cands) {
      const hit = normMap.get(c.toLowerCase());
      if (hit) return hit;
    }
    return null;
  };
  const ensureUnresolved = (t: string): number => {
    let i = indexById.get(t);
    if (i == null) {
      i = nodes.length;
      nodes.push({
        id: t, path: t, label: t.split('/').pop() ?? t,
        deg: 0, isMemory: false, resolved: false,
      });
      indexById.set(t, i);
    }
    return i;
  };
  const edges: GEdge[] = [];
  const seen = new Set<string>();
  const addEdge = (sPath: string, tRaw: string): void => {
    const t = tRaw.trim().replace(/^['"`]+|['"`]+$/g, '').trim();
    if (!t || t.startsWith('http') || t.startsWith('/')) return; // external/absolute paths do not form edges (same as the plugin)
    const sIdx = indexById.get(sPath);
    if (sIdx == null) return;
    const resolved = resolveTarget(t);
    const tIdx = resolved != null ? indexById.get(resolved) : ensureUnresolved(t);
    if (tIdx == null || tIdx === sIdx) return; // skip self-links
    const key = `${sIdx}->${tIdx}`;
    if (seen.has(key)) return;
    seen.add(key);
    edges.push({ s: sIdx, t: tIdx });
    nodes[sIdx].deg += 1;
    nodes[tIdx].deg += 1;
  };
  // Structural edges: category root → files under digest/{bucket}/ (any depth).
  for (const p of paths) {
    if (p.startsWith('digest/') && p.split('/').length >= 3) {
      const first = p.split('/')[1];
      if ((DIGEST_BUCKETS as readonly string[]).includes(first)) {
        addEdge(`virtual:${first}`, p);
      }
    }
  }
  // Fallback hub: no digest buckets + MEMORY.md present → attach depth-1 memory files to MEMORY.md
  // (keeps the graph non-empty for old-layout workers; same as the plugin).
  const hasBucket = DIGEST_BUCKETS.some((b) =>
    paths.some((p) => p.startsWith(`digest/${b}/`)),
  );
  if (!hasBucket && paths.includes('MEMORY.md')) {
    for (const p of paths) {
      if (p.startsWith('memory/') && p.split('/').length === 2) {
        addEdge('MEMORY.md', p);
      }
    }
  }
  // Semantic edges: [[wikilink]] + →/← path block references (ReMe inlinks/outlinks line convention).
  paths.forEach((p, i) => {
    const text = contents[i];
    if (!text) return;
    for (const t of extractWikilinks(text)) addEdge(p, t);
    const rePath = /^[ \t]*(?:→|←)\s+(\S+?)(?:[ \t]+name=|[ \t]*$)/gm;
    let m: RegExpExecArray | null;
    while ((m = rePath.exec(text)) !== null) addEdge(p, m[1]);
  });
  return { nodes, edges };
}
