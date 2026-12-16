#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
node --input-type=module - "$@" <<'NODE'
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function withoutFences(text) {
  let fence = null;
  return text.split(/\r?\n/).map((line) => {
    const match = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (match && !fence) {
      fence = match[1];
      return '';
    }
    if (fence) {
      if (match && match[1][0] === fence[0] && match[1].length >= fence.length) fence = null;
      return '';
    }
    return line;
  }).join('\n');
}

function slug(text) {
  return text.replace(/<[^>]*>/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*_~]/g, '').trim().toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
}

function anchors(text) {
  const found = new Set();
  const counts = new Map();
  const lines = withoutFences(text).split('\n');
  for (let i = 0; i < lines.length; i++) {
    const heading = lines[i].match(/^\s{0,3}#{1,6}\s+(.+?)(?:\s+#+)?\s*$/);
    const setext = i + 1 < lines.length && /^\s{0,3}(?:=+|-+)\s*$/.test(lines[i + 1]);
    if (!heading && (!setext || !lines[i].trim())) continue;
    const base = slug(heading ? heading[1] : lines[i]);
    let candidate = base;
    let count = counts.get(base) ?? 0;
    while (found.has(candidate)) candidate = `${base}-${++count}`;
    counts.set(base, count);
    found.add(candidate);
  }
  for (const match of withoutFences(text).matchAll(/\b(?:id|name)\s*=\s*["']([^"']+)["']/g)) found.add(match[1]);
  return found;
}

function links(text) {
  const visible = withoutFences(text).replace(/(`+)[^\n]*?\1/g, '');
  const result = [];
  for (const match of visible.matchAll(/!?\[[^\]\n]*\]\(\s*(<[^>\n]+>|[^\s)]+)(?:\s+["'][^\n]*?["'])?\s*\)/g)) {
    result.push(match[1].replace(/^<|>$/g, ''));
  }
  for (const match of visible.matchAll(/^\s{0,3}\[[^\]\n]+\]:\s*(<[^>\n]+>|\S+)/gm)) {
    result.push(match[1].replace(/^<|>$/g, ''));
  }
  for (const match of visible.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/g)) result.push(match[1]);
  return result;
}

function localTarget(file, link) {
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(link)) return null;
  const [rawTarget, ...rawFragment] = link.split('#');
  const target = decodeURIComponent(rawTarget.split('?')[0]);
  const fragment = decodeURIComponent(rawFragment.join('#'));
  return {
    target: target ? path.resolve(path.dirname(file), target) : path.resolve(file),
    fragment,
  };
}

if (process.argv.includes('--self-test')) {
  assert.deepEqual(links('[ok](a.md#part) ![img](<a b.png>) ` [skip](missing.md) `\n```md\n[x](bad.md)\n```\n[ref]: b.md\n<img src="c.png">'), ['a.md#part', 'a b.png', 'b.md', 'c.png']);
  assert.deepEqual([...anchors('# 中文标题\n## Same\n## Same\n```\n# Hidden\n```\n<a id="custom"></a>')], ['中文标题', 'same', 'same-1', 'custom']);
  assert(anchors('Setext heading\n====').has('setext-heading'));
  assert.equal(slug('**Hello** [world](a.md)'), 'hello-world');
  assert.equal(localTarget('README.md', 'https://example.test/docs'), null);
  assert.equal(localTarget('README.md', 'mailto:test@example.test'), null);
  assert.equal(localTarget('docs/a.md', 'b%20c.md#中文').target, path.resolve('docs/b c.md'));
  assert.equal(localTarget('docs/a.md', '#part').target, path.resolve('docs/a.md'));
  assert.throws(() => localTarget('README.md', '%ZZ.md'), URIError);
  assert(!anchors('# Existing').has('missing'));
  assert(!anchors('```html\n<a id="example"></a>\n```').has('example'));
  console.log('docs-consistency: self-test OK');
  process.exit(0);
}

const failures = [];
const fail = (message) => failures.push(message);
const files = [];
function collect(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) collect(file);
    else if (/\.mdx?$/i.test(entry.name)) files.push(file);
  }
}
for (const entry of fs.readdirSync('.', { withFileTypes: true })) {
  if (entry.isFile() && /\.mdx?$/i.test(entry.name)) files.push(entry.name);
}
collect('docs');
collect('deploy');
collect('.github/ISSUE_TEMPLATE');
files.push('install/AGENTTEAMS_PATCH.md');
const texts = new Map(files.map((file) => [path.resolve(file), fs.readFileSync(file, 'utf8')]));

for (const [file, text] of texts) {
  for (const stale of ['724 tests', '724 个用例', 'DATABASE_URL', 'PowerShell support is planned', 'PowerShell 支持开发中']) {
    if (text.includes(stale)) fail(`${path.relative('.', file)}: stale string ${JSON.stringify(stale)}`);
  }
  for (const link of links(text)) {
    let parsed;
    try { parsed = localTarget(file, link); }
    catch { fail(`${path.relative('.', file)}: invalid URL encoding -> ${link}`); continue; }
    if (!parsed) continue;
    if (!fs.existsSync(parsed.target)) {
      fail(`${path.relative('.', file)}: broken link -> ${link}`);
      continue;
    }
    if (parsed.fragment && /\.mdx?$/i.test(parsed.target) && fs.statSync(parsed.target).isFile()) {
      const targetText = texts.get(parsed.target) ?? fs.readFileSync(parsed.target, 'utf8');
      if (!anchors(targetText).has(parsed.fragment)) fail(`${path.relative('.', file)}: missing anchor -> ${link}`);
    }
  }
}

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
if (pkg.version !== lock.version || pkg.version !== lock.packages?.['']?.version) fail('package and lockfile versions differ');
const installer = fs.readFileSync('install/agentteams-install.sh', 'utf8');
const version = installer.match(/AGENTTEAMS_DASHBOARD_VERSION:-([^"}\s]+)/)?.[1];
if (!version) fail('cannot extract installer Dashboard version');
else {
  for (const [file, label] of [['README.md', 'Installer default'], ['README.zh-CN.md', '安装器默认版本']]) {
    const text = fs.readFileSync(file, 'utf8');
    if (!text.split('\n').some((line) => line.includes(label) && line.includes(`\`${version}\``))) fail(`${file}: installer default does not match ${version}`);
  }
}
for (const file of ['README.md', 'README.zh-CN.md']) {
  const text = fs.readFileSync(file, 'utf8');
  if (!text.includes(`\`${pkg.version}\``) || !text.includes(`\`v${pkg.version}\``)) fail(`${file}: application version/release tag differs from package.json`);
  for (const entry of ['docs/INDEX.md', 'docs/OPERATIONS.md', 'docs/TROUBLESHOOTING.md', 'CONTRIBUTING.md', 'SUPPORT.md', 'SECURITY.md']) {
    if (!links(text).includes(entry)) fail(`${file}: missing documentation entry ${entry}`);
  }
}

if (failures.length) {
  failures.forEach((message) => console.error(`docs-consistency: FAIL ${message}`));
  process.exit(1);
}
console.log(`docs-consistency: OK (${texts.size} documents; links, anchors, versions and navigation)`);
NODE
