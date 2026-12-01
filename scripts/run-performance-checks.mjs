import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vitestBin = path.join(repoRoot, 'node_modules', 'vitest', 'vitest.mjs');
const qualityGate = path.join(repoRoot, 'scripts', 'check-quality-gates.mjs');
const targetedFiles = [
  'src/hooks/use-incremental-matrix-timeline.test.tsx',
  'src/hooks/use-global-matrix-sync.test.tsx',
  'src/hooks/use-project-workflow-batch.test.tsx',
  'src/hooks/use-task-board-polling.test.tsx',
  'src/lib/section-refresh.test.tsx',
];

function run(command, args, timeout) {
  const started = performance.now();
  const result = spawnSync(command, args, {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout,
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, NODE_ENV: 'test', NO_COLOR: '1' },
  });
  return { ...result, durationMs: Math.round(performance.now() - started) };
}

function failureDetail(result) {
  if (result.error) return result.error.code || result.error.name || 'process-error';
  if (result.status === null) return 'terminated';
  return `exit-${result.status}`;
}

export function main() {
  const temporary = mkdtempSync(path.join(tmpdir(), 'dashboard-perf-'));
  const reportFile = path.join(temporary, 'vitest.json');
  let tests;
  let vitest = null;
  let parseError = null;
  try {
    tests = run(process.execPath, [vitestBin, 'run', ...targetedFiles, '--reporter=json', `--outputFile=${reportFile}`], 300_000);
    try {
      const report = JSON.parse(readFileSync(reportFile, 'utf8'));
      vitest = {
        success: report.success === true,
        total: report.numTotalTests ?? 0,
        passed: report.numPassedTests ?? 0,
        failed: report.numFailedTests ?? 0,
        pending: report.numPendingTests ?? 0,
        durationMs: Math.round(report.testResults?.reduce((total, file) => total + (file.endTime || 0) - (file.startTime || 0), 0)
          ?? tests.durationMs),
      };
    } catch {
      parseError = 'Vitest did not emit a valid JSON report';
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }

  const bundleRun = run(process.execPath, [qualityGate, 'bundle', '--json'], 120_000);
  let bundle = null;
  let bundleParseError = null;
  try {
    const report = JSON.parse(bundleRun.stdout);
    bundle = {
      success: bundleRun.status === 0 && report.violations.length === 0,
      initialFiles: report.metrics.initial.files,
      initialGzipBytes: report.metrics.initial.gzipBytes,
      asyncGroups: report.metrics.asyncGroups.length,
      maxAsyncGzipBytes: Math.max(0, ...report.metrics.asyncGroups.map((group) => group.gzipBytes)),
      fontOnlyJsChunks: report.metrics.fontDataChunks?.length ?? 0,
      violations: report.violations,
    };
  } catch {
    bundleParseError = 'Bundle gate did not emit a valid JSON report';
  }

  const testsPassed = tests.status === 0 && vitest?.success === true
    && vitest.total > 0 && vitest.failed === 0;
  const bundlePassed = bundleRun.status === 0 && bundle?.success === true;
  const summary = {
    command: 'test:perf',
    status: testsPassed && bundlePassed ? 'passed' : 'failed',
    evidence: 'Targeted jsdom/Vitest mechanism checks and JavaScript gzip budgets only; not real-device p95 evidence.',
    files: targetedFiles,
    vitest: vitest ?? { status: 'invalid-report', error: parseError || failureDetail(tests) },
    bundle: bundle ?? {
      status: 'invalid-report',
      exitCode: bundleRun.status,
      error: bundleParseError || failureDetail(bundleRun),
      detail: bundleRun.stderr.trim().split(/\r?\n/).at(-1) || null,
    },
  };
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  return summary.status === 'passed' ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = main();
}
