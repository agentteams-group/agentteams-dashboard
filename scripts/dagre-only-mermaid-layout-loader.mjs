/**
 * Mermaid 12.0.0's optional ELK renderer pulls a 440 KB gzip bundled layout
 * engine into the Mermaid group. The dashboard uses Mermaid's bounded parser
 * and Dagre-compatible rendering, so route ELK renderer registration to the
 * already-supported Dagre renderer. ELK-specific layout appearance is a safe,
 * explicit degradation; parsing and diagram output remain available.
 *
 * The hashed target is pinned by package-lock.json. The quality test verifies
 * the Mermaid version and target export so upgrades fail instead of silently
 * breaking diagram rendering.
 */
export default function dagreOnlyMermaidLayoutLoader() {
  return 'export { render } from "./dagre-6A5THRUB.mjs";';
}
