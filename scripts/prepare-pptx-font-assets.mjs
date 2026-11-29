import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';

export function preparePptxFontAssets() {
  const root = new URL('../public/document-preview/', import.meta.url);
  const dist = new URL('../node_modules/@extend-ai/react-pptx/dist/', import.meta.url);
  const output = new URL('ppt-fonts/', root);
  mkdirSync(output, { recursive: true });
  const fonts = [];
  const familyByPrefix = {
    arimo: 'Arimo', carlito: 'Carlito', cousine: 'Cousine',
    intos: 'Intos', 'intos-narrow': 'Intos Narrow', tinos: 'Tinos',
  };

  for (const name of readdirSync(dist).filter((entry) => /-data-.*\.js$/.test(entry))) {
    const source = readFileSync(new URL(name, dist), 'utf8');
    const pattern = /"?source"?:\s*"data:font\/(woff2|woff|ttf);base64,([A-Za-z0-9+/=]+)"/g;
    for (const match of source.matchAll(pattern)) {
      // The module stores the complete object on one line; read its nearby metadata.
      const objectStart = source.lastIndexOf('{', match.index);
      const objectText = source.slice(objectStart, source.indexOf('}', match.index) + 1);
      const prefix = name.split('-data-')[0];
      const family = familyByPrefix[prefix];
      const style = /"?style"?:\s*["']([^"']+)/.exec(objectText)?.[1];
      const weight = /"?weight"?:\s*["']([^"']+)/.exec(objectText)?.[1];
      if (!family || !style || !weight) throw new Error(`Cannot read font metadata from ${name}`);
      const data = Buffer.from(match[2], 'base64');
      const hash = createHash('sha256').update(data).digest('hex').slice(0, 16);
      const extension = match[1] === 'woff' ? 'woff' : match[1] === 'ttf' ? 'ttf' : 'woff2';
      const file = `${family.toLowerCase().replaceAll(' ', '-')}-${style}-${weight}-${hash}.${extension}`;
      writeFileSync(new URL(file, output), data);
      fonts.push({ family, style, weight, file, bytes: data.length, gzipBytes: gzipSync(data, { level: 9 }).length });
    }
  }

  fonts.sort((a, b) => a.family.localeCompare(b.family) || a.weight.localeCompare(b.weight) || a.style.localeCompare(b.style));
  writeFileSync(new URL('manifest.json', output), `${JSON.stringify(fonts, null, 2)}\n`);
  process.stdout.write(`Prepared ${fonts.length} hashed PPT font assets (${fonts.reduce((sum, font) => sum + font.gzipBytes, 0)} bytes gzip total).\n`);
}
