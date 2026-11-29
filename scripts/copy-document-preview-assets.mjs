import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { preparePptxFontAssets } from './prepare-pptx-font-assets.mjs';

const require = createRequire(import.meta.url);
preparePptxFontAssets();
const target = new URL('../public/document-preview/', import.meta.url);
mkdirSync(target, { recursive: true });
for (const [source, name] of [
  ['pdfjs-dist/build/pdf.worker.min.mjs', 'pdf.worker.min.mjs'],
]) {
  copyFileSync(require.resolve(source), new URL(name, target));
}
const wasmBytes = readFileSync(require.resolve('@extend-ai/react-pptx/pptx_wasm_bg.wasm'));
const wasmName = `pptx_wasm_bg.${createHash('sha256').update(wasmBytes).digest('hex').slice(0, 16)}.wasm`;
writeFileSync(new URL(wasmName, target), wasmBytes);
writeFileSync(
  new URL('pptx-wasm-manifest.json', target),
  `${JSON.stringify({ file: wasmName, bytes: wasmBytes.byteLength }, null, 2)}\n`,
);
const pdfRoot = dirname(require.resolve('pdfjs-dist/package.json'));
copyFileSync(join(pdfRoot, 'LICENSE'), new URL('pdfjs-LICENSE', target));
for (const directory of ['cmaps', 'standard_fonts', 'wasm']) {
  cpSync(join(pdfRoot, directory), new URL(directory, target), { recursive: true });
}
const pptxRoot = dirname(require.resolve('@extend-ai/react-pptx/package.json'));
for (const name of ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'THIRD_PARTY_LICENSES']) {
  cpSync(join(pptxRoot, name), new URL(`react-pptx-${name}`, target), { recursive: true });
}
