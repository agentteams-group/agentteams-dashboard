/**
 * B10a: the PPTX package ships optional Office fallback fonts as base64 JavaScript
 * modules. The dashboard serves the same faces as hashed font assets and passes
 * explicit font sources to the viewer, so these bundled fallback modules must not
 * enter the client graph.
 */
export default function emptyPptxFontDataLoader() {
  return 'export const faces = [];';
}
