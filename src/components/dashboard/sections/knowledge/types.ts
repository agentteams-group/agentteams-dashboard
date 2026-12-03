// Common types of the knowledge base module (split from knowledge-section.tsx, A5 pure refactor).
// #1208 D2 / shape confirmed from QwenPaw workspace_files.py.

import type { ClusterBlock, RadialView } from './view2d';

export interface TreeEntry {
  kind: 'file' | 'directory';
  name: string;
  path: string;
  size: number | null;
  modified_at: string;
  preview_kind: string;
}
export interface TreeResponse {
  directory: string;
  entries: TreeEntry[];
  has_more: boolean;
  next_cursor: string | null;
}
export interface FileContentResponse {
  content: string;
  eof: boolean;
  offset: number;
  next_offset: number;
  etag: string;
}

// v3: node id=**file path** (the stem is only the wikilink match key — two files with the same stem in different
// directories are no longer merged into one node; same as the plugin single-Agent graph id=path).
export interface GNode {
  id: string;
  path: string;
  label: string;
  deg: number;
  isMemory: boolean;
  /** Aggregate mode: the node's owning Worker (for coloring/navigation). */
  agent?: string;
  /** v4: virtual category root (digest/wiki|personal|procedure — same as plugin virtual:*). */
  virtual?: boolean;
  /** v4: gray dot for unresolved wikilink (file doesn't exist, can't be opened — same as plugin resolved:false). */
  resolved?: boolean;
}
export interface GEdge { s: number; t: number }
export interface GraphData {
  nodes: GNode[];
  edges: GEdge[];
  pos: Map<string, { x: number; y: number }>;
  /** Node id → chip size (v4 rectangular chip). */
  size: Map<string, { w: number; h: number }>;
  /** Cluster block bounding box (v4 dashed box + focus viewport). */
  blocks: ClusterBlock[];
  view: RadialView;
  /** Node id → cluster hub id (2D focus/cluster fade membership). */
  sectorOf: Map<string, string>;
  /** Cluster hub id list (2D focus targets + dashed box order). */
  hubs: string[];
}
