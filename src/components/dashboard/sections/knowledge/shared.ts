// Shared constants and helpers for the knowledge base module (split from knowledge-section.tsx, A5 pure refactor).

import type { GNode } from './types';

// Legend colors for aggregate nodes (same values as the plugin's AGENT_PALETTE).
export const AGENT_PALETTE = [
  '#FF7F16', '#1677ff', '#52c41a', '#f5222d', '#722ed1',
  '#fa8c16', '#13c2c2', '#eb2f96',
];

// Selection memory key (same semantics as plugin kbState: store the value, fall back to default if invalid).
const KB_MEM = 'agentteams:kb:';
export function readMem(key: string): string {
  try { return window.localStorage.getItem(KB_MEM + key) ?? ''; } catch { return ''; }
}
export function writeMem(key: string, value: string): void {
  try {
    if (value) window.localStorage.setItem(KB_MEM + key, value);
    else window.localStorage.removeItem(KB_MEM + key);
  } catch { /* Storage unavailable (privacy mode) = do not remember, no error */ }
}

export const base = (w: string) => `/api/agentteams/workers/${encodeURIComponent(w)}/workspace-files`;
export const MAX_GRAPH_FILES = 150; // Per-Worker graph content fetch cap (matches plugin _KB_MAX_GRAPH_FILES=150)
export const MAX_MERGED_FILES = 240; // Total cap for aggregate mode (budget across Workers)
export const CHUNK = 200_000; // single file-content chunk
export const MAX_CHUNKS = 8; // Max 1.6MB per file

export const basename = (p: string) => p.split('/').pop() ?? p;
export const stem = (p: string) => (basename(p).toLowerCase().endsWith('.md') ? basename(p).slice(0, -3) : basename(p));

/** wikilink [[title]] / [[title|alias]] / [[title#anchor]] → title */
export function extractWikilinks(md: string): string[] {
  const out: string[] = [];
  const re = /\[\[([^\]|\[\n]+?)(?:#[^\]|\[\n]*)?(?:\|[^\]\n]*)?\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(md)) !== null) {
    const t = m[1].trim();
    if (t) out.push(t);
  }
  return out;
}

/** digest three virtual buckets (same as plugin kb_graph: wiki/personal/procedure). */
export const DIGEST_BUCKETS = ['wiki', 'personal', 'procedure'] as const;

/** GNode virtual check (aggregate mode ids carry a worker prefix; the virtual flag stays in the original field). */
export function nd_virtual(nd: GNode): boolean {
  return Boolean(nd.virtual) || nd.id.startsWith('virtual:');
}
