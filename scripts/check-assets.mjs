import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { collectBundleMetrics } from './check-quality-gates.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const speechFiles = [
  'config.json',
  'generation_config.json',
  'preprocessor_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'onnx/encoder_model_quantized.onnx',
  'onnx/decoder_model_merged_quantized.onnx',
];
const speechLicenses = [
  'models/onnx-community/whisper-tiny/LICENSE',
  'wasm/LICENSE',
];
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function safeFile(root, relative, label) {
  if (typeof relative !== 'string' || !relative || relative.includes('\\') || relative.includes('\0')
      || path.posix.isAbsolute(relative) || relative.split('/').some((part) => !part || part === '.' || part === '..')) {
    throw new Error(`${label}: unsafe filename ${JSON.stringify(relative)}`);
  }
  const absolute = path.resolve(root, ...relative.split('/'));
  const prefix = `${path.resolve(root)}${path.sep}`;
  if (!absolute.startsWith(prefix)) throw new Error(`${label}: filename escapes asset directory`);
  const info = lstatSync(absolute);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error(`${label}: not a regular file`);
  return { absolute, bytes: readFileSync(absolute) };
}

function readNonempty(root, relative, label) {
  const asset = safeFile(root, relative, label);
  if (asset.bytes.length === 0) throw new Error(`${label}: empty file ${relative}`);
  return asset;
}

function readJson(root, relative, label) {
  const asset = readNonempty(root, relative, label);
  try {
    return { bytes: asset.bytes, value: JSON.parse(asset.bytes.toString('utf8')) };
  } catch (error) {
    throw new Error(`${label}: invalid JSON (${error.message})`);
  }
}

function walkRegularFiles(root) {
  if (!existsSync(root)) return [];
  const files = [];
  const visit = (directory) => {
    for (const name of readdirSync(directory).sort()) {
      const absolute = path.join(directory, name);
      const info = lstatSync(absolute);
      if (info.isSymbolicLink()) throw new Error(`Symlinks are not accepted in generated assets: ${absolute}`);
      if (info.isDirectory()) visit(absolute);
      else if (info.isFile()) files.push(absolute);
      else throw new Error(`Non-regular generated asset: ${absolute}`);
    }
  };
  visit(root);
  return files;
}

export function validatePptxFonts(documentRoot) {
  const root = path.join(documentRoot, 'ppt-fonts');
  const manifestPath = path.join(root, 'manifest.json');
  if (!existsSync(manifestPath)) {
    throw new Error('Missing generated PPT font manifest. Run: npm run prepare:pptx-fonts (or npm run prebuild).');
  }
  const manifest = readJson(root, 'manifest.json', 'PPT fonts');
  if (!Array.isArray(manifest.value) || manifest.value.length === 0) {
    throw new Error('PPT font manifest must be a nonempty array');
  }
  const files = new Set();
  const faces = new Set();
  let totalBytes = 0;
  let totalGzipBytes = 0;
  for (const [index, font] of manifest.value.entries()) {
    const label = `PPT font ${index}`;
    if (!font || typeof font !== 'object' || Array.isArray(font)) throw new Error(`${label}: invalid entry`);
    for (const key of ['family', 'style', 'weight', 'file']) {
      if (typeof font[key] !== 'string' || !font[key].trim()) throw new Error(`${label}: missing ${key}`);
    }
    if (!['normal', 'italic'].includes(font.style) || !['400', '700'].includes(font.weight)) {
      throw new Error(`${label}: unsupported style/weight`);
    }
    if (!/^[A-Za-z][A-Za-z0-9 -]*$/.test(font.family)) throw new Error(`${label}: unsafe family`);
    const extension = path.extname(font.file);
    if (!['.woff2', '.woff', '.ttf'].includes(extension)) throw new Error(`${label}: unsupported font extension`);
    const asset = readNonempty(root, font.file, label);
    const hash = sha256(asset.bytes).slice(0, 16);
    const expectedFile = `${font.family.toLowerCase().replaceAll(' ', '-')}-${font.style}-${font.weight}-${hash}${extension}`;
    if (font.file !== expectedFile) throw new Error(`${label}: filename/hash mismatch (expected ${expectedFile})`);
    if (font.bytes !== asset.bytes.length) throw new Error(`${label}: byte size mismatch`);
    const gzipBytes = gzipSync(asset.bytes, { level: 9 }).length;
    if (font.gzipBytes !== gzipBytes) throw new Error(`${label}: gzip size mismatch`);
    const magic = asset.bytes.subarray(0, 4).toString('ascii');
    const validMagic = (extension === '.woff2' && magic === 'wOF2')
      || (extension === '.woff' && magic === 'wOFF')
      || (extension === '.ttf' && asset.bytes.subarray(0, 4).equals(Buffer.from([0, 1, 0, 0])));
    if (!validMagic) throw new Error(`${label}: font magic does not match extension`);
    if (files.has(font.file)) throw new Error(`${label}: duplicate file ${font.file}`);
    const face = `${font.family}:${font.style}:${font.weight}`;
    if (faces.has(face)) throw new Error(`${label}: duplicate face ${face}`);
    files.add(font.file);
    faces.add(face);
    totalBytes += asset.bytes.length;
    totalGzipBytes += gzipBytes;
  }
  return { fonts: files.size, totalBytes, totalGzipBytes };
}

export function validatePptxRuntime(documentRoot) {
  const manifest = readJson(documentRoot, 'pptx-wasm-manifest.json', 'PPT WASM');
  if (!manifest.value || typeof manifest.value !== 'object' || Array.isArray(manifest.value)) {
    throw new Error('PPT WASM manifest must be an object');
  }
  const { file, bytes } = manifest.value;
  const wasm = readNonempty(documentRoot, file, 'PPT WASM');
  if (wasm.bytes.length !== bytes) throw new Error('PPT WASM: byte size mismatch');
  if (!file.startsWith('pptx_wasm_bg.') || !file.endsWith('.wasm')
      || !file.includes(`.${sha256(wasm.bytes).slice(0, 16)}.`)) {
    throw new Error('PPT WASM: filename/hash mismatch');
  }
  if (!wasm.bytes.subarray(0, 4).equals(Buffer.from([0, 97, 115, 109]))) {
    throw new Error('PPT WASM: invalid WebAssembly magic');
  }
  readNonempty(documentRoot, 'pdf.worker.min.mjs', 'PDF worker');
  const licenses = [
    'pdfjs-LICENSE',
    'react-pptx-LICENSE',
    'react-pptx-THIRD_PARTY_NOTICES.md',
  ];
  for (const license of licenses) readNonempty(documentRoot, license, 'Document preview license');
  const noticeRoot = path.join(documentRoot, 'react-pptx-THIRD_PARTY_LICENSES');
  const notices = walkRegularFiles(noticeRoot);
  if (notices.length === 0) throw new Error('Document preview license: THIRD_PARTY_LICENSES is empty');
  for (const notice of notices) {
    if (lstatSync(notice).size === 0) throw new Error(`Document preview license: empty file ${notice}`);
  }
  return { wasmBytes: wasm.bytes.length, licenseFiles: licenses.length + notices.length };
}

export function validateSpeechAssets(publicRoot) {
  const root = path.join(publicRoot, 'speech');
  if (!existsSync(root)) return { status: 'skipped', reason: 'optional speech assets are not prepared' };
  let jsonFiles = 0;
  for (const file of speechFiles) {
    const relative = path.posix.join('ff41770', 'models', 'onnx-community', 'whisper-tiny', file);
    if (file.endsWith('.json')) {
      readJson(root, relative, 'Speech model');
      jsonFiles += 1;
    } else {
      readNonempty(root, relative, 'Speech model');
    }
  }
  for (const file of ['ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm']) {
    readNonempty(root, path.posix.join('ff41770', 'wasm', file), 'Speech WASM');
  }
  const wasm = readNonempty(root, 'ff41770/wasm/ort-wasm-simd-threaded.jsep.wasm', 'Speech WASM');
  if (!wasm.bytes.subarray(0, 4).equals(Buffer.from([0, 97, 115, 109]))) {
    throw new Error('Speech WASM: invalid WebAssembly magic');
  }
  for (const file of speechLicenses) {
    readNonempty(root, path.posix.join('ff41770', file), 'Speech license');
  }
  return { status: 'validated', modelFiles: speechFiles.length, jsonFiles, wasmFiles: 2, licenseFiles: 2 };
}

function withPreparation(error, command) {
  const message = error.message.replace(/\.+$/, '');
  return `${message}. Run: ${command}.`;
}

export function checkAssets(options = {}) {
  const root = options.repoRoot || repoRoot;
  const documentRoot = path.join(root, 'public', 'document-preview');
  const publicRoot = path.join(root, 'public');
  const errors = [];
  const report = { command: 'check:assets', status: 'failed', readOnly: true, pptxFonts: null, pptxRuntime: null, speech: null, bundle: null };
  try { report.pptxFonts = validatePptxFonts(documentRoot); }
  catch (error) {
    errors.push(error.message.includes('Run:') ? error.message : withPreparation(error, 'npm run prepare:pptx-fonts (or npm run prebuild)'));
  }
  try { report.pptxRuntime = validatePptxRuntime(documentRoot); }
  catch (error) { errors.push(withPreparation(error, 'npm run prebuild')); }
  try { report.speech = validateSpeechAssets(publicRoot); }
  catch (error) { errors.push(withPreparation(error, 'npm run prepare:speech')); }
  if (existsSync(path.join(root, '.next'))) {
    try {
      const metrics = collectBundleMetrics(root);
      report.bundle = { status: 'validated', fontOnlyJsChunks: metrics.fontDataChunks.length };
      if (metrics.fontDataChunks.length !== 0) {
        errors.push(`Expected PPT font-only JavaScript chunks=0; found ${metrics.fontDataChunks.length}`);
      }
    } catch (error) {
      report.bundle = { status: 'failed' };
      errors.push(withPreparation(error, 'npm run build:quality'));
    }
  } else {
    report.bundle = { status: 'skipped', reason: '.next is absent' };
  }
  report.errors = errors;
  report.status = errors.length === 0 ? 'passed' : 'failed';
  return report;
}

export function main() {
  const report = checkAssets();
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  return report.status === 'passed' ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = main();
}
