import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const defaultSteps = [
  { name: 'lint', command: npm, args: ['run', 'lint'], timeout: 300_000 },
  { name: 'lint:tone', command: npm, args: ['run', 'lint:tone'], timeout: 120_000 },
  { name: 'typecheck', command: npm, args: ['run', 'typecheck'], timeout: 300_000 },
  { name: 'test', command: npm, args: ['test'], timeout: 1_800_000 },
  { name: 'test:quality', command: npm, args: ['run', 'test:quality'], timeout: 120_000 },
  { name: 'test:dependencies', command: npm, args: ['run', 'test:dependencies'], timeout: 120_000 },
  { name: 'test:perf', command: npm, args: ['run', 'test:perf'], timeout: 600_000 },
  { name: 'check:assets', command: npm, args: ['run', 'check:assets'], timeout: 300_000 },
  { name: 'docs-consistency', command: 'bash', args: ['scripts/check-docs-consistency.sh'], timeout: 120_000 },
  { name: 'production-audit', command: npm, args: ['audit', '--omit=dev', '--audit-level=high'], timeout: 300_000 },
  { name: 'qemu-local-tests', command: 'bash', args: ['deploy/qemu-dashboard.sh', 'test'], timeout: 300_000 },
];

class ReleaseError extends Error {
  constructor(code) {
    super(code);
    this.name = 'ReleaseError';
    this.code = code;
  }
}

function execute(step) {
  const started = performance.now();
  const result = spawnSync(step.command, step.args, {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: step.timeout,
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, NO_COLOR: '1' },
    shell: process.platform === 'win32' && step.command === npm,
  });
  const durationMs = Math.round(performance.now() - started);
  if (result.error) {
    return { name: step.name, status: 'failed', exitCode: null, durationMs, failure: result.error.code || 'process-error' };
  }
  return {
    name: step.name,
    status: result.status === 0 ? 'passed' : 'failed',
    exitCode: result.status,
    durationMs,
    ...(result.status === 0 ? {} : { failure: result.signal ? `signal-${result.signal}` : `exit-${result.status}` }),
  };
}

function gitHead() {
  const result = spawnSync('git', ['rev-parse', 'HEAD'], {
    cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000,
  });
  if (result.status !== 0 || !/^[a-f0-9]{40}$/i.test(result.stdout.trim())) {
    throw new ReleaseError('cannot-resolve-accepted-source-tree');
  }
  return result.stdout.trim().toLowerCase();
}

function validateManifestPath(relative) {
  if (typeof relative !== 'string' || !relative || relative.includes('\\') || relative.includes('\0')
      || path.posix.isAbsolute(relative) || relative.split('/').some((part) => !part || part === '.' || part === '..')
      || relative.startsWith('.git/') || relative.startsWith('node_modules/')) {
    throw new ReleaseError('unsafe-manifest-path');
  }
  const absolute = path.resolve(repoRoot, ...relative.split('/'));
  if (!absolute.startsWith(`${repoRoot}${path.sep}`)) throw new ReleaseError('manifest-path-escapes-repository');
  return absolute;
}

export function loadTreeSpecification(value) {
  const text = existsSync(value) ? readFileSync(value, 'utf8').trim() : value;
  if (/^[a-f0-9]{40}$/i.test(text)) return { sourceTree: text.toLowerCase(), files: null };
  let parsed;
  try { parsed = JSON.parse(text); }
  catch { throw new ReleaseError('tree-must-be-a-40-hex-sha-or-json-manifest'); }
  const sourceTree = parsed?.sourceTree || parsed?.tree || parsed?.commit;
  if (typeof sourceTree !== 'string' || !/^[a-f0-9]{40}$/i.test(sourceTree)) {
    throw new ReleaseError('tree-manifest-missing-source-tree');
  }
  let files = null;
  if (parsed.files !== undefined) {
    if (!Array.isArray(parsed.files) || parsed.files.length === 0) throw new ReleaseError('tree-manifest-files-must-be-nonempty');
    files = parsed.files.map((entry) => {
      if (!entry || typeof entry.path !== 'string' || typeof entry.sha256 !== 'string'
          || !/^[a-f0-9]{64}$/i.test(entry.sha256)) throw new ReleaseError('invalid-tree-manifest-file-entry');
      return { path: entry.path, sha256: entry.sha256.toLowerCase() };
    });
    if (new Set(files.map((entry) => entry.path)).size !== files.length) throw new ReleaseError('duplicate-tree-manifest-path');
  }
  return { sourceTree: sourceTree.toLowerCase(), files };
}

export function verifyAcceptedTree(specification) {
  const head = gitHead();
  if (specification.sourceTree !== head) throw new ReleaseError('accepted-tree-does-not-match-head');
  if (!specification.files) return { sourceTree: head, fileCount: null };
  for (const entry of specification.files) {
    const absolute = validateManifestPath(entry.path);
    let info;
    try { info = lstatSync(absolute); }
    catch { throw new ReleaseError('accepted-tree-file-missing'); }
    if (!info.isFile() || info.isSymbolicLink()) throw new ReleaseError('accepted-tree-file-not-regular');
    const digest = createHash('sha256').update(readFileSync(absolute)).digest('hex');
    if (digest !== entry.sha256) throw new ReleaseError('accepted-tree-file-hash-mismatch');
  }
  return { sourceTree: head, fileCount: specification.files.length };
}

function parseArgs(argv) {
  const options = { image: null, tree: null, evidenceDir: process.env.RELEASE_EVIDENCE_DIR, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--help' || argument === '-h') options.help = true;
    else if (argument === '--image' || argument === '--tree' || argument === '--evidence-dir') {
      const value = argv[++index];
      if (!value || value.startsWith('-')) throw new ReleaseError(`missing-value-${argument.slice(2)}`);
      const key = argument === '--evidence-dir' ? 'evidenceDir' : argument.slice(2);
      if (options[key]) throw new ReleaseError(`duplicate-${argument.slice(2)}`);
      options[key] = value;
    } else throw new ReleaseError('unknown-argument');
  }
  return options;
}

function persist(directory, summary) {
  const root = path.resolve(directory || path.join(repoRoot, 'logs', 'release-verification'));
  mkdirSync(root, { recursive: true });
  const destination = path.join(root, 'summary.json');
  const temporary = path.join(root, `.summary.${process.pid}.tmp`);
  writeFileSync(temporary, `${JSON.stringify(summary, null, 2)}\n`, { mode: 0o600 });
  chmodSync(temporary, 0o600);
  renameSync(temporary, destination);
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  if (options.help) {
    process.stdout.write('Usage: node scripts/verify-release.mjs [--image <reference>] [--tree <sha|manifest.json>] [--evidence-dir <dir>]\n');
    return 0;
  }
  const summary = {
    command: 'verify:release',
    status: 'running',
    imageProvided: Boolean(options.image),
    treeProvided: Boolean(options.tree),
    evidence: 'Redacted command outcomes only; command output and environment values are never persisted.',
    steps: [],
  };
  let acceptedTree = null;
  if (options.tree) {
    try {
      acceptedTree = loadTreeSpecification(options.tree);
      summary.steps.push({ name: 'accepted-tree', status: 'passed', ...verifyAcceptedTree(acceptedTree) });
    } catch (error) {
      summary.steps.push({ name: 'accepted-tree', status: 'failed', failure: error instanceof ReleaseError ? error.code : 'verification-error' });
    }
  } else if (options.image) {
    try {
      acceptedTree = { sourceTree: gitHead(), files: null };
      summary.steps.push({ name: 'accepted-tree', status: 'passed', sourceTree: acceptedTree.sourceTree, fileCount: null });
    } catch (error) {
      summary.steps.push({ name: 'accepted-tree', status: 'failed', failure: error.code });
    }
  }
  for (const step of defaultSteps) {
    const result = execute(step);
    summary.steps.push(result);
    process.stdout.write(`${result.name}: ${result.status}${result.failure ? ` (${result.failure})` : ''}\n`);
  }
  if (options.image) {
    if (!acceptedTree || summary.steps.find((step) => step.name === 'accepted-tree')?.status !== 'passed') {
      summary.steps.push({ name: 'published-image', status: 'skipped', reason: 'accepted-tree-unavailable' });
    } else {
      const result = execute({
        name: 'published-image',
        command: process.execPath,
        args: ['scripts/check-published-image.mjs', options.image, acceptedTree.sourceTree],
        timeout: 120_000,
      });
      summary.steps.push(result);
      process.stdout.write(`published-image: ${result.status}${result.failure ? ` (${result.failure})` : ''}\n`);
    }
  }
  const failed = summary.steps.filter((step) => step.status === 'failed');
  summary.status = failed.length === 0 ? 'passed' : 'failed';
  summary.failedSteps = failed.map((step) => step.name);
  summary.evidenceFile = 'summary.json';
  persist(options.evidenceDir, summary);
  process.stdout.write(`verify:release: ${summary.status}; redacted summary: ${summary.evidenceFile}\n`);
  return summary.status === 'passed' ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().then((code) => { process.exitCode = code; }).catch((error) => {
    process.stderr.write(`verify:release error: ${error instanceof ReleaseError ? error.code : 'internal-error'}\n`);
    process.exitCode = 2;
  });
}
