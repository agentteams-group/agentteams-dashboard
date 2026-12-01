import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const tree = 'a'.repeat(40);
const image = 'registry.example/dashboard:v1.4.1';
const check = fileURLToPath(new URL('./check-published-image.mjs', import.meta.url));
function run(manifest, error = '', status = 0) {
  const dir = mkdtempSync(join(tmpdir(), 'dashboard-reuse-'));
  try {
    const docker = join(dir, process.platform === 'win32' ? 'docker.cmd' : 'docker');
    const windows = process.platform === 'win32';
    writeFileSync(docker, windows
      ? '@echo off\r\necho %MANIFEST%\r\nif defined ERROR echo %ERROR% 1>&2\r\nexit /b %STATUS%\r\n'
      : '#!/bin/sh\nprintf "%s" "$MANIFEST"\nprintf "%s" "$ERROR" >&2\nexit "$STATUS"\n');
    chmodSync(docker, 0o755);
    return spawnSync(process.execPath, [check, image, tree], {
      encoding: 'utf8', env: { ...process.env, PATH: `${dir}${delimiter}${dirname(process.execPath)}${delimiter}${process.env.PATH}`,
        MANIFEST: JSON.stringify(manifest), ERROR: error, STATUS: String(status), GITHUB_OUTPUT: join(dir, 'output') },
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const manifest = {
  schemaVersion: 2,
  annotations: { 'io.agentteams.source-tree': tree },
  manifests: ['amd64', 'arm64'].map(architecture => ({ platform: { os: 'linux', architecture } })),
};
test('same source tree and both architectures reuse without building', () => {
  const r = run(manifest);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /ready=true/);
});
test('only an exact not-found result allows a new publication', () => {
  const r = run(null, `ERROR: ${image}: not found`, 1);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /ready=false/);
});
test('registry outages and malformed manifests stop rather than overwrite', () => {
  for (const error of ['ERROR: timeout', 'ERROR: 401 Unauthorized', 'ERROR: proxy: not found']) {
    const r = run(null, error, 1);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /Cannot verify/);
  }
  const invalid = run(null);
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /Invalid manifest/);
});
test('an existing version with different or unverifiable provenance is immutable', () => {
  for (const other of [
    { ...manifest, annotations: {} },
    { ...manifest, annotations: { 'io.agentteams.source-tree': 'b'.repeat(40) } },
    { ...manifest, manifests: manifest.manifests.slice(0, 1) },
  ]) {
    const r = run(other);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /Existing version/);
  }
});
test('Docker dependency installation opts out of optional native CUDA only in the builder', () => {
  const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
  const [builder, runner] = dockerfile.split('FROM node:22-alpine AS runner');
  assert.match(builder, /ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip/);
  assert.doesNotMatch(runner, /ONNXRUNTIME_NODE_INSTALL_CUDA/);
  assert.match(builder, /npm ci/);
});
test('Docker restores the pinned local stream-json vendor archive before npm ci', () => {
  const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
  const dockerignore = readFileSync(new URL('../.dockerignore', import.meta.url), 'utf8');
  const vendorCopy = dockerfile.indexOf('COPY vendor ./vendor');
  const install = dockerfile.indexOf('RUN npm config set registry');
  assert.ok(vendorCopy >= 0, 'vendor archive is not copied into the builder');
  assert.ok(vendorCopy < install, 'npm ci runs before the file: dependency is available');
  assert.doesNotMatch(dockerignore, /^vendor(?:\/|$)/m);
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  assert.match(manifest.overrides.minio['stream-json'], /^file:\.\.\/\.\.\/vendor\/stream-json-/);
  const local = lock.packages['node_modules/stream-json'];
  const secure = lock.packages['node_modules/stream-json-secure'];
  assert.equal(local.version, '3.9.0-minio-compat.0');
  assert.equal(local.resolved, 'file:vendor/stream-json-3.9.0-minio-compat.0.tgz');
  const archive = readFileSync(new URL('../vendor/stream-json-3.9.0-minio-compat.0.tgz', import.meta.url));
  const integrity = `sha512-${createHash('sha512').update(archive).digest('base64')}`;
  assert.equal(local.integrity, integrity, 'vendored archive changed without updating its lockfile integrity');
  assert.equal(secure.name, 'stream-json');
  assert.equal(secure.version, '3.9.0');
  assert.match(secure.resolved, /^https:\/\/registry\.npmjs\.org\/stream-json\/-\/stream-json-3\.9\.0\.tgz$/);
  assert.match(secure.integrity, /^sha512-/);
});
