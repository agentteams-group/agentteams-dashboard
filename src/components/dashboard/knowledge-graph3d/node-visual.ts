import * as THREE from 'three';
import SpriteText from 'three-spritetext';
import type { G3DPalette } from './palette';
import { PICK_RADIUS_MIN, nodeRadius } from './camera';
import type { G3DNodeInput, NodeVisual } from './types';

/** Shared state read by buildNodeVisual (structural subset of the main component's stateRef.current;
 * passed structurally rather than the whole ref: pure function, zero behavior difference). */
export interface NodeBuildState {
  palette: G3DPalette;
  colorFor: (_n: G3DNodeInput) => string;
  isRoot: (_n: G3DNodeInput) => boolean;
  isDirect: (_n: G3DNodeInput) => boolean;
  degree: Map<string, number>;
  nodeCount: number;
  labelSet: Set<string>;
}

// Custom-drawn node object, isomorphic to QwenPaw createGraphNodeVisual.
export function buildNodeVisual(
  n: G3DNodeInput,
  s: NodeBuildState,
): { obj: THREE.Group; visual: NodeVisual } {
  const p = s.palette;
  const root = s.isRoot(n);
  const direct = s.isDirect(n);
  const deg = s.degree.get(n.id) || 0;
  const radius = nodeRadius(n, root, direct, deg);
  const segments = s.nodeCount > 220 ? 14 : 24;
  const obj = new THREE.Group();
  const baseColor = s.colorFor(n);

  // Core sphere (MeshStandardMaterial + same-color emissive, original QwenPaw values).
  const coreMat = new THREE.MeshStandardMaterial({
    color: baseColor,
    emissive: new THREE.Color(baseColor),
    emissiveIntensity: root ? 0.14 : direct ? 0.07 : 0.03,
    metalness: root || direct ? 0.08 : 0.035,
    opacity: n.virtual ? 0.74 : 1,
    roughness: root ? 0.38 : direct ? 0.46 : 0.58,
    transparent: Boolean(n.virtual),
    wireframe: Boolean(n.virtual) && !root,
  });
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(
      radius,
      segments,
      Math.max(10, segments - 6),
    ),
    coreMat,
  );
  obj.add(core);

  // Enlarged picking sphere (introduced, made adaptive in v0.5.0-beta.12; user feedback "hit area still too small").
  // The visible sphere radius is only 2.55–4.8 world units (link distance 72), and the team merged
  // graph (100+ nodes) has a large viewRadius after fit, so nodes occupy far less screen than in the official
  // single-agent memory graph (10–40 nodes): same radius at different graph size = different screen size.
  // The official one is "clickable" at its graph size; copying the radius won't do it, what matters is that the target
  // always has enough pixels on screen. Here: unit sphere geometry + scale linked to camera distance
  // (updatePickScales), keeping the screen hit area constant ≈15–30px, adapting to zoom/graph
  // changes. material.visible=false = not rendered, but the mesh is still visible to
  // THREE.Raycaster; force-graph hover/click uses
  // intersectingObjects(recursive) + getGraphObj parent walk back to the node group.
  // Radius clamp[12,34]: 34 < typical neighbor spacing (link 72) → no mutual stealing.
  const pickMat = new THREE.MeshBasicMaterial({ visible: false });
  const pick = new THREE.Mesh(
    new THREE.SphereGeometry(1, 10, 7),
    pickMat,
  );
  pick.scale.setScalar(PICK_RADIUS_MIN);
  // The self-held click layer looks up the node id from this after a raycast hit.
  pick.userData.nodeId = n.id;
  obj.add(pick);

  // root orbit ring (Torus, same as QwenPaw).
  const orbitMat = new THREE.MeshBasicMaterial({
    color: p.root,
    depthWrite: false,
    opacity: root ? 0.42 : 0,
    transparent: true,
  });
  const orbit = new THREE.Mesh(
    new THREE.TorusGeometry(
      radius * 1.43,
      radius * 0.035,
      8,
      44,
    ),
    orbitMat,
  );
  orbit.rotation.set(
    Math.PI * 0.38,
    Math.PI * 0.12,
    Math.PI * 0.08,
  );
  orbit.visible = root;
  obj.add(orbit);

  // Halo (lit when selected; same mechanism as QwenPaw glow).
  const glowMat = new THREE.MeshBasicMaterial({
    color: p.active,
    depthWrite: false,
    opacity: 0,
    side: THREE.BackSide,
    transparent: true,
  });
  const glow = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 1.28, 18, 12),
    glowMat,
  );
  glow.visible = false;
  obj.add(glow);

  // Labels: the set is precomputed by the graphData memo (since 9/17 acceptance round six = all nodes;
  // full name via hover tooltip, labels over 22 chars truncated with ellipsis).
  // SpriteText(text, textHeight in world units, color); fontSize=76 is
  // canvas resolution (sharpness), not font size (the two were once confused).
  if (s.labelSet.has(n.id)) {
    const raw = String(n.name);
    const text =
      raw.length > 22 ? `${raw.slice(0, 21)}…` : raw;
    const label = new SpriteText(
      text,
      root ? 4.3 : 3.7,
      p.label,
    );
    label.backgroundColor = root
      ? p.labelBackground
      : 'transparent';
    label.borderColor = p.labelBorder;
    label.borderRadius = 1.1;
    label.borderWidth = root ? 0.14 : 0;
    label.fontFace =
      'Geist, Inter, ui-sans-serif, system-ui, sans-serif';
    label.fontSize = 76;
    label.fontWeight = root ? '650' : '560';
    label.padding = root ? [1.05, 0.68] : [0.32, 0.1];
    label.position.set(0, -(radius + 3.6), 0);
    label.renderOrder = 4;
    obj.add(label);
  }

  return {
    obj,
    visual: {
      coreMat,
      orbit,
      orbitMat,
      glow,
      glowMat,
      pick,
      baseColor,
      isRoot: root,
      isDirect: direct,
      isVirtual: Boolean(n.virtual),
    },
  };
}
