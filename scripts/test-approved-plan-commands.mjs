import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { checkAssets } from './check-assets.mjs';
import { main as e2eMain, runHttpSmoke, sanitizeUrl } from './smoke-e2e.mjs';
import { loadTreeSpecification, verifyAcceptedTree } from './verify-release.mjs';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const wasmMagic = Buffer.from([0, 97, 115, 109]);

function write(root, relative, bytes) {
  const destination = join(root, ...relative.split('/'));
  mkdirSync(dirname(destination), { recursive: true });
  writeFileSync(destination, bytes);
  return destination;
}

function assetFixture() {
  const root = mkdtempSync(join(tmpdir(), 'dashboard-assets-'));
  const font = Buffer.concat([Buffer.from('wOF2'), Buffer.from('font-fixture')]);
  const hash = sha256(font).slice(0, 16);
  const file = `arimo-normal-400-${hash}.woff2`;
  write(root, `public/document-preview/ppt-fonts/${file}`, font);
  write(root, 'public/document-preview/ppt-fonts/manifest.json', JSON.stringify([{
    family: 'Arimo', style: 'normal', weight: '400', file,
    bytes: font.length, gzipBytes: gzipSync(font, { level: 9 }).length,
  }]));
  const wasm = Buffer.concat([wasmMagic, Buffer.from('wasm-fixture')]);
  const wasmFile = `pptx_wasm_bg.${sha256(wasm).slice(0, 16)}.wasm`;
  write(root, `public/document-preview/${wasmFile}`, wasm);
  write(root, 'public/document-preview/pptx-wasm-manifest.json', JSON.stringify({ file: wasmFile, bytes: wasm.length }));
  for (const file of ['pdf.worker.min.mjs', 'pdfjs-LICENSE', 'react-pptx-LICENSE', 'react-pptx-THIRD_PARTY_NOTICES.md', 'react-pptx-THIRD_PARTY_LICENSES/MIT.txt']) {
    write(root, `public/document-preview/${file}`, file);
  }
  return root;
}

function snapshot(root) {
  const rows = [];
  const visit = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = join(directory, entry.name);
      if (entry.isDirectory()) visit(absolute);
      else rows.push([absolute.slice(root.length), sha256(readFileSync(absolute))]);
    }
  };
  visit(root);
  return rows.sort();
}

test('asset validation accepts consistent generated assets and never mutates them', () => {
  const root = assetFixture();
  try {
    const before = snapshot(root);
    const report = checkAssets({ repoRoot: root });
    assert.equal(report.status, 'passed', JSON.stringify(report));
    assert.equal(report.pptxFonts.fonts, 1);
    assert.equal(report.pptxRuntime.wasmBytes > 0, true);
    assert.equal(report.speech.status, 'skipped');
    assert.equal(report.bundle.status, 'skipped');
    assert.deepEqual(snapshot(root), before);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('asset validation rejects hash drift and gives preparation commands', () => {
  const root = assetFixture();
  try {
    const manifestPath = join(root, 'public/document-preview/ppt-fonts/manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    write(root, `public/document-preview/ppt-fonts/${manifest[0].file}`, Buffer.from('wOF2tampered'));
    const report = checkAssets({ repoRoot: root });
    assert.equal(report.status, 'failed');
    assert.match(report.errors.join('\n'), /filename\/hash mismatch/);
    rmSync(manifestPath);
    const missing = checkAssets({ repoRoot: root });
    assert.match(missing.errors.join('\n'), /npm run prepare:pptx-fonts/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('partial speech preparation fails instead of silently passing', () => {
  const root = assetFixture();
  try {
    write(root, 'public/speech/ff41770/wasm/ort-wasm-simd-threaded.jsep.wasm', wasmMagic);
    const report = checkAssets({ repoRoot: root });
    assert.equal(report.status, 'failed');
    assert.match(report.errors.join('\n'), /npm run prepare:speech/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('an existing incomplete Next build fails with a build command', () => {
  const root = assetFixture();
  try {
    mkdirSync(join(root, '.next'), { recursive: true });
    const report = checkAssets({ repoRoot: root });
    assert.equal(report.bundle.status, 'failed');
    assert.match(report.errors.join('\n'), /npm run build:quality/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('URL sanitization removes credentials, query, and fragment', () => {
  assert.equal(sanitizeUrl('https://user:password@example.test/dashboard/?token=secret#password'), 'https://example.test/dashboard/');
});

test('HTTP smoke asserts anonymous boundary, headers, basePath, and build identity', async () => {
  const requests = [];
  const server = createServer((request, response) => {
    requests.push({ method: request.method, url: request.url });
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'SAMEORIGIN');
    response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    response.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');
    response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    response.setHeader('Content-Security-Policy-Report-Only', "default-src 'self'; object-src 'none'; frame-ancestors 'self'; base-uri 'self'");
    response.setHeader('Set-Cookie', 'at_dash_sess=do-not-persist; HttpOnly');
    if (request.url === '/dashboard/') {
      response.end('<!doctype html><html><body>password=do-not-persist</body></html>');
    } else if (request.url === '/dashboard/api/dashboard-build/') {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ buildId: 'build-fixture', builtAt: '2026-11-27T00:00:00.000Z', version: '1.4.3' }));
    } else if (request.url === '/dashboard/api/agentteams/status/') {
      response.statusCode = 401;
      response.end('{}');
    } else if (request.url === '/dashboard/api/auth/session/') {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ authenticated: false }));
    } else if (request.url === '/dashboard/api/agentteams/mode/') {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ authMode: 'stateful' }));
    } else {
      response.statusCode = 404;
      response.end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    const target = new URL(`http://127.0.0.1:${address.port}/dashboard/`);
    const report = await runHttpSmoke({ url: target, basePath: '/dashboard', displayUrl: target.href }, {
      expectedBuildId: 'build-fixture', expectedVersion: '1.4.3',
    });
    assert.equal(report.checks.every((check) => check.status === 'passed'), true, JSON.stringify(report));
    assert.equal(requests.every((request) => request.method === 'GET'), true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('E2E evidence is sanitized and mutation opt-in requires both controls', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'dashboard-e2e-'));
  const server = createServer((request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'SAMEORIGIN');
    response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    response.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');
    response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    response.setHeader('Content-Security-Policy-Report-Only', "default-src 'self'; object-src 'none'; frame-ancestors 'self'; base-uri 'self'");
    response.setHeader('Set-Cookie', 'at_dash_sess=do-not-persist; HttpOnly');
    if (request.url === '/') response.end('<html></html>');
    else if (request.url === '/api/dashboard-build/') response.end(JSON.stringify({ buildId: 'fixture', version: '1.4.3' }));
    else if (request.url === '/api/agentteams/status/') { response.statusCode = 403; response.end('{}'); }
    else if (request.url === '/api/auth/session/') response.end(JSON.stringify({ authenticated: false }));
    else if (request.url === '/api/agentteams/mode/') response.end(JSON.stringify({ authMode: 'stateless' }));
    else { response.statusCode = 404; response.end(); }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    const env = { E2E_BASE_URL: `http://127.0.0.1:${address.port}/`, E2E_EVIDENCE_DIR: directory };
    const code = await e2eMain([], env, { write() {} });
    assert.equal(code, 0);
    const evidence = readFileSync(join(directory, 'e2e-smoke.json'), 'utf8');
    assert.doesNotMatch(evidence, /do-not-persist|set-cookie|password/i);
    assert.equal(JSON.parse(evidence).browser.status, 'skipped');
    await assert.rejects(e2eMain(['--allow-mutation'], env), /mutation-opt-in-requires-both/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    rmSync(directory, { recursive: true, force: true });
  }
});

test('accepted-tree manifests validate identity and file hashes', () => {
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  assert.match(head, /^[a-f0-9]{40}$/);
  const file = 'package.json';
  const specification = loadTreeSpecification(JSON.stringify({
    sourceTree: head,
    files: [{ path: file, sha256: sha256(readFileSync(new URL(`../${file}`, import.meta.url))) }],
  }));
  assert.deepEqual(verifyAcceptedTree(specification), { sourceTree: head, fileCount: 1 });
  assert.throws(() => verifyAcceptedTree({ sourceTree: head, files: [{ path: file, sha256: '0'.repeat(64) }] }), /hash-mismatch/);
  assert.throws(() => verifyAcceptedTree({ sourceTree: head, files: [{ path: '../escape', sha256: '0'.repeat(64) }] }), /unsafe-manifest-path/);
});
