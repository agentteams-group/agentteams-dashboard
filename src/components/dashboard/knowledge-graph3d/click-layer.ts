import * as THREE from 'three';
import type { G3DNodeInput, NodeVisual } from './types';

// Own click-layer thresholds — root-cause fix for "3D can't be clicked". The library (three-graph-renderer
// Scene) has no distance threshold for mouse drag detection: any pointermove after pointerdown (a 1px hand tremor
// triggers it) sets isPointerDragging, and clickAfterDrag(false) on pointerup silently
// swallows the click → onNodeClick doesn't fire. The container decides "real click" itself and manually raycasts
// node pick spheres to resolve the hit (same geometry as library hover, consistent feel).
const CLICK_TAP_MAX_MOVE_PX = 5;
const CLICK_TAP_MAX_MS = 500;
const CLICK_DEDUP_MS = 200;

/** Container-level own click layer (root-cause fix for "3D can't be clicked" — the library's mouse drag detection has no distance
 * threshold, so 1px hand tremor swallows clicks; see the CLICK_TAP_* constant comment above).
 * Records pointerdown/up: displacement <5px and <500ms = real click → raycast node
 * pick spheres (PICK spheres, same geometry as library hover) to resolve the hit → onActivate.
 * Library listeners on the same element registered earlier fire first: for a still click the library already called back → skip within the CLICK_DEDUP_MS
 * window so the two paths don't duplicate. Returns a cleanup function (removes both listeners). */
export function attachSelfClickLayer(
  el: HTMLElement,
  refs: {
    graphRef: { current: { camera?: () => unknown } | null };
    nodeVisualsRef: { current: Map<string, NodeVisual> };
    graphDataRef: { current: { nodes: G3DNodeInput[] } };
    libClickRef: { current: { id: string; t: number } };
  },
  onActivate: (_n: G3DNodeInput) => void,
): () => void {
  let pressInfo:
    | { x: number; y: number; t: number; pid: number }
    | null = null;
  const onSelfPointerDown = (ev: PointerEvent) => {
    if (ev.button !== 0) return;
    pressInfo = {
      x: ev.clientX,
      y: ev.clientY,
      t: performance.now(),
      pid: ev.pointerId,
    };
  };
  const onSelfPointerUp = (ev: PointerEvent) => {
    if (!pressInfo || ev.pointerId !== pressInfo.pid) return;
    const moved = Math.hypot(
      ev.clientX - pressInfo.x,
      ev.clientY - pressInfo.y,
    );
    const held = performance.now() - pressInfo.t;
    pressInfo = null;
    if (
      moved > CLICK_TAP_MAX_MOVE_PX ||
      held > CLICK_TAP_MAX_MS
    )
      return; // real drag (rotating view)/long press — not a click
    if (
      performance.now() - refs.libClickRef.current.t <
      CLICK_DEDUP_MS
    )
      return; // library already dispatched (still click)
    const g = refs.graphRef.current;
    const cam = g?.camera?.() as
      | THREE.PerspectiveCamera
      | undefined;
    if (!g || !cam) return;
    const rect = el.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      -((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(ndc, cam);
    const pickMeshes: THREE.Object3D[] = [];
    refs.nodeVisualsRef.current.forEach((v) => pickMeshes.push(v.pick));
    const hits = raycaster.intersectObjects(pickMeshes, false);
    const hitId = hits.length
      ? ((hits[0].object.userData.nodeId as string) || '')
      : '';
    if (!hitId) return;
    const node = refs.graphDataRef.current.nodes.find(
      (nd) => nd.id === hitId,
    );
    if (node) onActivate(node);
  };
  el.addEventListener('pointerdown', onSelfPointerDown);
  el.addEventListener('pointerup', onSelfPointerUp);
  return () => {
    el.removeEventListener('pointerdown', onSelfPointerDown);
    el.removeEventListener('pointerup', onSelfPointerUp);
  };
}
