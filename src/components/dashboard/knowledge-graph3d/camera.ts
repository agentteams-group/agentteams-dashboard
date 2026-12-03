import * as THREE from 'three';
import type { ForceGraph3DInstance } from '3d-force-graph';
import type { G3DNodeInput } from './types';

// ── Camera fitting (v0.5.0-beta.12: line-by-line port of QwenPaw 2.2 MemoryGraphView, open source,
// provenance noted in the file header). The three official call times:
// ① rAF immediately after graph build, fit (0ms) — the initial view no longer sticks at the default far position (root cause of the "infinitely far"
// issue: earlier versions only fit on onEngineStop; before the engine converged the camera sat at the default position,
// and fog swallowed all distant nodes)
// ② engine convergence onEngineStop → smooth 480ms re-fit
// ③ resize → 220ms re-fit (only when nothing is selected)
// Algorithm: bounding box center target + view radius viewRadius (distance of the node farthest from target,
// minimum 30) → distance = viewRadius / tan(fov/2) × 0.92 → move the camera along the current line of sight
// to distance and lookAt target; also tighten the zoom limits
// and the far plane (same formula as the official applyGraphZoomLimits).
// ──
export const GRAPH_ZOOM_MIN_DISTANCE_FLOOR = 78;
const GRAPH_ZOOM_MIN_DISTANCE_RATIO = 0.72;
const GRAPH_ZOOM_MAX_DISTANCE_FLOOR = 420;
export const GRAPH_ZOOM_MAX_DISTANCE_CEILING = 3600;
const GRAPH_ZOOM_MAX_DISTANCE_MULTIPLIER = 1.8;
const GRAPH_ZOOM_MIN_DISTANCE_CAP = 240; // close-up lock cap (see the comment in applyGraphZoomLimits)
// Pick sphere radius (world units) = clamp(distance from camera to fit center × factor, MIN, MAX).
// Factor 0.055: at fit distance ≈ 0.033× view height (hit area of 15–30px diameter).
export const PICK_RADIUS_COEF = 0.055;
export const PICK_RADIUS_MIN = 12;
export const PICK_RADIUS_MAX = 34;

export function applyGraphZoomLimits(graph: ForceGraph3DInstance, fitDistance: number): void {
  const controls = graph.controls() as {
    minDistance: number;
    maxDistance: number;
  };
  // The official minDistance = max(78, fit×0.72) locks close-up zoom on large graphs
  // (fit 1000+ → min 720+, not enough zoom-in range); unnoticeable on the official small memory graphs.
  // Fix: cap the close-up lock at GRAPH_ZOOM_MIN_DISTANCE_CAP (from the official lower bound of 78,
  // large graphs lock at most at 240 — still close enough to read node labels/rings).
  controls.minDistance = Math.max(
    GRAPH_ZOOM_MIN_DISTANCE_FLOOR,
    Math.min(
      fitDistance * GRAPH_ZOOM_MIN_DISTANCE_RATIO,
      GRAPH_ZOOM_MIN_DISTANCE_CAP,
    ),
  );
  controls.maxDistance = Math.max(
    fitDistance,
    Math.min(
      GRAPH_ZOOM_MAX_DISTANCE_CEILING,
      Math.max(
        GRAPH_ZOOM_MAX_DISTANCE_FLOOR,
        fitDistance * GRAPH_ZOOM_MAX_DISTANCE_MULTIPLIER,
      ),
    ),
  );
  const camera = graph.camera() as unknown as THREE.PerspectiveCamera;
  const requiredFarPlane = controls.maxDistance * 1.6;
  if (camera.far < requiredFarPlane) {
    camera.far = requiredFarPlane;
    camera.updateProjectionMatrix();
  }
}

export function fitGraphModel(
  graph: ForceGraph3DInstance,
  nodes: G3DNodeInput[],
  duration: number,
  targetRef?: { current: { x: number; y: number; z: number } | null },
): void {
  const positioned = nodes.filter(
    (n) =>
      Number.isFinite(n.x) &&
      Number.isFinite(n.y) &&
      Number.isFinite(n.z),
  );
  if (positioned.length < 2) {
    if (targetRef) targetRef.current = null;
    if (nodes.length < 2) {
      applyGraphZoomLimits(
        graph,
        GRAPH_ZOOM_MIN_DISTANCE_FLOOR / GRAPH_ZOOM_MIN_DISTANCE_RATIO,
      );
    }
    graph.zoomToFit(duration, 64);
    return;
  }
  const bounds = positioned.reduce(
    (cur, n) => ({
      maxX: Math.max(cur.maxX, Number(n.x)),
      maxY: Math.max(cur.maxY, Number(n.y)),
      maxZ: Math.max(cur.maxZ, Number(n.z)),
      minX: Math.min(cur.minX, Number(n.x)),
      minY: Math.min(cur.minY, Number(n.y)),
      minZ: Math.min(cur.minZ, Number(n.z)),
    }),
    {
      maxX: -Infinity,
      maxY: -Infinity,
      maxZ: -Infinity,
      minX: Infinity,
      minY: Infinity,
      minZ: Infinity,
    },
  );
  const target = {
    x: (bounds.minX + bounds.maxX) / 2,
    y: (bounds.minY + bounds.maxY) / 2,
    z: (bounds.minZ + bounds.maxZ) / 2,
  };
  if (targetRef) targetRef.current = { ...target };
  const camera = graph.camera() as unknown as THREE.PerspectiveCamera;
  const viewRadius = Math.max(
    ...positioned.map(
      (n) =>
        Math.hypot(
          Number(n.x) - target.x,
          Number(n.y) - target.y,
          Number(n.z) - target.z,
        ),
    ),
    30,
  );
  const distance =
    (viewRadius / Math.tan((camera.fov * Math.PI) / 360)) * 0.92;
  applyGraphZoomLimits(graph, distance);
  const currentCamera = graph.cameraPosition();
  const offset = {
    x: currentCamera.x - target.x,
    y: currentCamera.y - target.y,
    z: currentCamera.z - target.z,
  };
  const offsetLength =
    Math.hypot(offset.x, offset.y, offset.z) || 1;
  graph.cameraPosition(
    {
      x: target.x + (offset.x / offsetLength) * distance,
      y: target.y + (offset.y / offsetLength) * distance,
      z: target.z + (offset.z / offsetLength) * distance,
    },
    target,
    duration,
  );
}

/** Node radius — same value as QwenPaw graphNodeRadius. */
export function nodeRadius(n: G3DNodeInput, isRoot: boolean, isDirect: boolean, degree: number): number {
  if (isRoot) return 4.8;
  if (isDirect) return 3.55;
  if (n.virtual) return 2.55;
  return Math.min(3.35, 2.7 + Math.sqrt(degree) * 0.24);
}
