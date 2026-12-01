/**
 * Mermaid 12.0.0 eagerly imports Cytoscape/fcose when its architecture diagram
 * module is registered. Parsing and every other diagram type therefore pay for
 * the layout engine. Move only that engine behind the existing async draw path.
 *
 * This is an exact-version build transform, not an unpersisted node_modules edit.
 * Fail the build if Mermaid changes the expected source so an upgrade cannot
 * silently reintroduce the oversized eager dependency graph.
 */
const CYTO_SOURCE = 'import cytoscape from "cytoscape";\nimport fcose from "cytoscape-fcose";';
const CYTO_LAZY_SOURCE = `let __dashboardCytoscapePromise;
function __dashboardLoadCytoscape() {
  __dashboardCytoscapePromise ??= Promise.all([
    import("cytoscape"),
    import("cytoscape-fcose")
  ]).then(([{ default: cytoscape }, { default: fcose }]) => {
    cytoscape.use(fcose);
    return cytoscape;
  });
  return __dashboardCytoscapePromise;
}`;
const LAYOUT_SOURCE = 'function layoutArchitecture(services, junctions, groups, edges, db, { spatialMaps, groupAlignments }) {';
const LAYOUT_LAZY_SOURCE = 'async function layoutArchitecture(services, junctions, groups, edges, db, { spatialMaps, groupAlignments }) {\n  const cytoscape = await __dashboardLoadCytoscape();';

function replaceOnce(source, expected, replacement, label) {
  const first = source.indexOf(expected);
  if (first < 0 || source.indexOf(expected, first + expected.length) >= 0) {
    throw new Error(`Mermaid architecture loader expected exactly one ${label}; upgrade the pinned transform`);
  }
  return source.slice(0, first) + replacement + source.slice(first + expected.length);
}

export default function lazyMermaidArchitectureLoader(source) {
  if (typeof source !== 'string') throw new Error('Mermaid architecture loader requires JavaScript source');
  let output = replaceOnce(source, 'cytoscape.use(fcose);', '', 'eager Cytoscape registration');
  output = replaceOnce(output, CYTO_SOURCE, CYTO_LAZY_SOURCE, 'Cytoscape import');
  return replaceOnce(output, LAYOUT_SOURCE, LAYOUT_LAZY_SOURCE, 'architecture layout function');
}
