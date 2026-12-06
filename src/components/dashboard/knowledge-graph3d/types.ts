import * as THREE from 'three';
import type { ForceGraph3DInstance } from '3d-force-graph';

export interface G3DNodeInput {
  id: string;
  name: string;
  /** Extra fields carried by graph data (dashboard: workspace file relative path, used to open the preview on click). */
  path?: string;
  virtual?: boolean;
  category?: string;
  /** v4: gray dot for unresolved reference (hover tooltip marks it; click can't open a preview). */
  resolved?: boolean;
  /** Aggregate mode: name of the node's Worker (for legend coloring). */
  agent?: string;
  /** Layout coordinates written by d3-force at runtime (present once the engine has run). */
  x?: number;
  y?: number;
  z?: number;
}
export interface G3DLinkInput {
  source: string;
  target: string;
}

/** References and base values needed to manipulate material directly for selected/muted states
 * (same structure as QwenPaw GraphNodeVisual). */
export interface NodeVisual {
  coreMat: THREE.MeshStandardMaterial;
  orbit: THREE.Mesh;
  orbitMat: THREE.MeshBasicMaterial;
  glow: THREE.Mesh;
  glowMat: THREE.MeshBasicMaterial;
  /** Enlarged pick sphere (unit sphere geometry, scale = current pick radius, adapts to camera distance). */
  pick: THREE.Mesh;
  baseColor: string;
  isRoot: boolean;
  isDirect: boolean;
  isVirtual: boolean;
}

export interface G3DGraph {
  nodes: G3DNodeInput[];
  links: G3DLinkInput[];
  colorFor: (_n: G3DNodeInput) => string;
  isRoot: (_n: G3DNodeInput) => boolean;
  isDirect: (_n: G3DNodeInput) => boolean;
  onOpenNode: (_n: G3DNodeInput) => void;
  /** Selection state emitted outward (shared by the graph and preview panel views). */
  onSelect?: (_id: string) => void;
  onExit3D: () => void;
  height?: number;
}

/** Runtime instance handle: library type surface + centerAt not exposed in d.ts (from the
 * three-render-objects runtime API). */
export type Graph3DHandle = ForceGraph3DInstance & {
  centerAt?: (_x?: number, _y?: number, _z?: number, _transitionMs?: number) => unknown;
};

/** d.ts of controls() returns object (unusable) — structurally declare the fields used
 * (same surface as OrbitControls). */
export interface Graph3DControls {
  minDistance: number;
  maxDistance: number;
  autoRotate: boolean;
  target: { x: number; y: number; z: number };
  addEventListener: (_type: string, _listener: () => void) => void;
  removeEventListener?: (_type: string, _listener: () => void) => void;
}
