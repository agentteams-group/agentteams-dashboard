import * as THREE from 'three';
import type { ForceGraph3DInstance } from '3d-force-graph';
import {
  GRAPH_ZOOM_MAX_DISTANCE_CEILING,
  GRAPH_ZOOM_MIN_DISTANCE_FLOOR,
} from './camera';
import type { G3DPalette } from './palette';
import type { Graph3DControls } from './types';

/** Scene fixed configuration — camera (official original values fov 44 / near 0.1 / far CEILING×1.6),
 * initial zoom bounds, fog, four-light group (official createGraphLights values), tone mapping
 * and physics forces. Theme-related parameters are fixed at init (see file header comment ③). */
export function configureGraphScene(
  graph: ForceGraph3DInstance,
  p: G3DPalette,
  updatePickScales: () => void,
): void {
  // Camera — official original values (fov 44 / near 0.1 / far CEILING*1.6;
  // zoom bounds are tightened dynamically by fitGraphModel's applyGraphZoomLimits).
  const camera = graph.camera() as THREE.PerspectiveCamera;
  camera.fov = 44;
  camera.near = 0.1;
  camera.far = GRAPH_ZOOM_MAX_DISTANCE_CEILING * 1.6;
  camera.updateProjectionMatrix();
  const controls = graph.controls() as unknown as Graph3DControls;
  controls.minDistance = GRAPH_ZOOM_MIN_DISTANCE_FLOOR;
  controls.maxDistance = GRAPH_ZOOM_MAX_DISTANCE_CEILING;
  // Camera movement (zoom/pan/rotate tween/fit tween) → picking sphere
  // radius adapts (constant on-screen hit area).
  controls.addEventListener('change', updatePickScales);

  // Fog — official original values.
  graph.scene().fog = new THREE.FogExp2(
    new THREE.Color(p.surface).getHex(),
    p.isDark ? 0.00085 : 0.0016,
  );
  // Four-light group — official createGraphLights values.
  const lights: THREE.Light[] = [];
  const ambient = new THREE.AmbientLight(
    '#ffffff',
    p.isDark ? 1.45 : 1.25,
  );
  const hemi = new THREE.HemisphereLight(
    '#ffffff',
    '#8899bb',
    p.isDark ? 1.22 : 1.05,
  );
  const key = new THREE.DirectionalLight(
    '#ffffff',
    p.isDark ? 2.7 : 2.3,
  );
  key.position.set(110, 150, 190);
  const fill = new THREE.DirectionalLight(
    '#ffffff',
    p.isDark ? 1.08 : 0.82,
  );
  fill.position.set(-120, -55, -90);
  lights.push(ambient, hemi, key, fill);
  lights.forEach((l) => graph.scene().add(l));
  graph.renderer().toneMappingExposure = p.isDark
    ? 1.1
    : 0.98;
  // Physics forces — official values -108/72 were calibrated for v3 (sparse wikilink graph); v4 structural edges give
  // more and denser hub-and-spoke nodes, so the graph diverges at the same values; acceptance feedback "nodes too far apart"
  // → two rounds of tightening: -60/44/0.5 → -50/38/0.52 (scatter clusters one notch more; parameter semantics same as
  // official, only values changed; no collide, same as official). Same values as plugin Graph3D.
  graph.d3Force('charge')?.strength?.(-50);
  const linkForce = graph.d3Force('link');
  linkForce?.distance?.(38);
  linkForce?.strength?.(0.52);
}
