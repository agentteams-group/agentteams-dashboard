import type { WorkerResponse, TeamResponse, HumanResponse, InfrastructureInfo } from '@/lib/agentteams-api';
import { $t } from '@/lib/i18n';

export interface ClusterStatusSnapshot {
  totalWorkers: number;
  totalTeams: number;
  totalHumans: number;
  kubeMode: boolean;
}

export interface VersionSnapshot {
  controller?: string;
  dashboard?: string;
}

export interface WorkerRow {
  name: string;
  phase?: string;
}

export type Severity = 'ok' | 'warn' | 'error';

export interface CheckResult {
  id: string;
  label: string;
  severity: Severity;
  detail: string;
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

// ────────────────────────────────────────────
// Diagnostic helpers
// ────────────────────────────────────────────

export function analyzeWorkers(workers: WorkerRow[]): { distribution: Record<string, number>; failures: string[] } {
  const distribution: Record<string, number> = {};
  const failures: string[] = [];
  for (const w of workers) {
    const phase = w.phase ?? 'Unknown';
    distribution[phase] = (distribution[phase] ?? 0) + 1;
    if (phase === 'Failed' || phase === 'Updating') failures.push(`${w.name} (${phase})`);
  }
  return { distribution, failures };
}

function analyzeVersion(
  version: VersionSnapshot | null,
  cluster: ClusterStatusSnapshot | null
): string {
  if (!version) return $t('plugins.wen-tian.lib.diagnostics.analyzeVersion.1');
  const parts: string[] = [];
  if (version.controller) parts.push(`Controller ${version.controller}`);
  if (version.dashboard) parts.push(`Dashboard ${version.dashboard}`);
  if (cluster) parts.push(cluster.kubeMode ? $t('plugins.wen-tian.lib.diagnostics.analyzeVersion.2') : $t('plugins.wen-tian.lib.diagnostics.analyzeVersion.3'));
  return parts.join(' · ');
}

export function buildChecks(args: {
  cluster: ClusterStatusSnapshot | null;
  version: VersionSnapshot | null;
  workers: WorkerResponse[];
  teams: TeamResponse[];
  humans: HumanResponse[];
  infra: InfrastructureInfo | null;
}): CheckResult[] {
  const { cluster, version, workers, teams, humans, infra } = args;
  const checks: CheckResult[] = [];

  // 1. Deployment mode detection
  checks.push({
    id: 'deployment-mode',
    label: $t('plugins.wen-tian.lib.diagnostics.buildChecks.1'),
    severity: cluster ? 'ok' : 'warn',
    detail: cluster
      ? cluster.kubeMode
        ? $t('plugins.wen-tian.lib.diagnostics.buildChecks.2')
        : $t('plugins.wen-tian.lib.diagnostics.buildChecks.3')
      : $t('plugins.wen-tian.lib.diagnostics.buildChecks.4'),
  });

  // 2. Component health (Worker / team / Human)
  const componentTotals = [
    { name: 'Workers', count: cluster?.totalWorkers ?? 0 },
    { name: $t('plugins.wen-tian.lib.diagnostics.buildChecks.5'), count: cluster?.totalTeams ?? 0 },
    { name: 'Humans', count: cluster?.totalHumans ?? 0 },
  ];
  const zeroComponents = componentTotals.filter((c) => c.count === 0);
  checks.push({
    id: 'component-health',
    label: $t('plugins.wen-tian.lib.diagnostics.buildChecks.6'),
    severity: zeroComponents.length === componentTotals.length ? 'error' : zeroComponents.length > 0 ? 'warn' : 'ok',
    detail:
      zeroComponents.length === 0
        ? $t('plugins.wen-tian.lib.diagnostics.buildChecks.7', componentTotals[0].count, componentTotals[1].count, componentTotals[2].count)
        : $t('plugins.wen-tian.lib.diagnostics.buildChecks.9', zeroComponents.map((c) => c.name).join($t('plugins.wen-tian.lib.diagnostics.buildChecks.8'))),
  });

  // 3. Version consistency (Controller / Dashboard)
  checks.push({
    id: 'version-consistency',
    label: $t('plugins.wen-tian.lib.diagnostics.buildChecks.10'),
    severity: !version ? 'warn' : version.controller && version.dashboard ? 'ok' : 'warn',
    detail: analyzeVersion(version, cluster),
  });

  // 4. Worker Phase distribution
  const { distribution, failures } = analyzeWorkers(workers);
  const failedCount = distribution.Failed ?? 0;
  const pendingCount = distribution.Pending ?? 0;
  let workerSeverity: Severity = 'ok';
  let workerDetail = $t('plugins.wen-tian.lib.diagnostics.buildChecks.11', workers.length);
  if (failedCount > 0) {
    workerSeverity = 'error';
    workerDetail = $t('plugins.wen-tian.lib.diagnostics.buildChecks.12', failedCount, failures.slice(0, 3).join(', '));
  } else if (pendingCount > 0 && workers.length > 0) {
    workerSeverity = 'warn';
    workerDetail = $t('plugins.wen-tian.lib.diagnostics.buildChecks.13', pendingCount);
  }
  if (workers.length > 0) {
    workerDetail += $t('plugins.wen-tian.lib.diagnostics.buildChecks.14', Object.entries(distribution)
      .map(([k, v]) => `${k}=${v}`)
      .join(', '));
  }
  checks.push({
    id: 'worker-phase',
    label: $t('plugins.wen-tian.lib.diagnostics.buildChecks.15'),
    severity: workerSeverity,
    detail: workerDetail,
  });

  // 5. Team / Human phase fallback
  const degradedTeams = teams.filter((t) => t.phase === 'Degraded' || t.phase === 'Failed').length;
  const failedHumans = humans.filter((h) => h.phase === 'Failed').length;
  checks.push({
    id: 'team-human',
    label: $t('plugins.wen-tian.lib.diagnostics.buildChecks.16'),
    severity: degradedTeams + failedHumans === 0 ? 'ok' : degradedTeams + failedHumans > 0 ? 'warn' : 'ok',
    detail:
      degradedTeams + failedHumans === 0
        ? $t('plugins.wen-tian.lib.diagnostics.buildChecks.17', teams.length, humans.length)
        : $t('plugins.wen-tian.lib.diagnostics.buildChecks.18', degradedTeams, failedHumans),
  });

  // 6. Infrastructure connectivity
  const minioOk = !!infra?.minio?.healthy;
  const matrixOk = !!infra?.matrix?.healthy;
  const higressOk = !!infra?.higress?.healthy;
  const infraSev: Severity = !infra ? 'warn' : minioOk && matrixOk && higressOk ? 'ok' : minioOk || matrixOk ? 'warn' : 'error';
  checks.push({
    id: 'infra',
    label: $t('plugins.wen-tian.lib.diagnostics.buildChecks.19'),
    severity: infraSev,
    detail: !infra
      ? $t('plugins.wen-tian.lib.diagnostics.buildChecks.20')
      : `MinIO ${minioOk ? '✓' : '✗'} · Matrix ${matrixOk ? '✓' : '✗'} · Higress ${higressOk ? '✓' : '✗'}`,
  });

  // 7. Severity summary
  const errorCount = checks.filter((c) => c.severity === 'error').length;
  const warnCount = checks.filter((c) => c.severity === 'warn').length;
  checks.push({
    id: 'severity-rollup',
    label: $t('plugins.wen-tian.lib.diagnostics.buildChecks.21'),
    severity: errorCount > 0 ? 'error' : warnCount > 0 ? 'warn' : 'ok',
    detail:
      errorCount > 0
        ? $t('plugins.wen-tian.lib.diagnostics.buildChecks.23', errorCount, warnCount > 0 ? $t('plugins.wen-tian.lib.diagnostics.buildChecks.22', warnCount) : '')
        : warnCount > 0
          ? $t('plugins.wen-tian.lib.diagnostics.buildChecks.24', warnCount)
          : $t('plugins.wen-tian.lib.diagnostics.buildChecks.25'),
  });

  return checks;
}

export function buildReport(args: {
  cluster: ClusterStatusSnapshot | null;
  version: VersionSnapshot | null;
  workers: WorkerResponse[];
  teams: TeamResponse[];
  humans: HumanResponse[];
  infra: InfrastructureInfo | null;
  checks: CheckResult[];
}): string {
  const { cluster, version, workers, teams, humans, infra, checks } = args;
  const { distribution } = analyzeWorkers(workers);
  const lines: string[] = [];
  lines.push($t('plugins.wen-tian.lib.diagnostics.buildReport.1'));
  lines.push('');
  lines.push($t('plugins.wen-tian.lib.diagnostics.buildReport.2', new Date().toISOString()));
  lines.push('');
  lines.push($t('plugins.wen-tian.lib.diagnostics.buildReport.3'));
  lines.push($t('plugins.wen-tian.lib.diagnostics.buildReport.5', cluster ? (cluster.kubeMode ? 'Kubernetes' : 'Embedded') : $t('plugins.wen-tian.lib.diagnostics.buildReport.4')));
  lines.push($t('plugins.wen-tian.lib.diagnostics.buildReport.7', version?.controller ?? $t('plugins.wen-tian.lib.diagnostics.buildReport.6')));
  lines.push($t('plugins.wen-tian.lib.diagnostics.buildReport.9', version?.dashboard ?? $t('plugins.wen-tian.lib.diagnostics.buildReport.8')));
  lines.push($t('plugins.wen-tian.lib.diagnostics.buildReport.10', cluster?.totalWorkers ?? workers.length));
  lines.push($t('plugins.wen-tian.lib.diagnostics.buildReport.11', cluster?.totalTeams ?? teams.length));
  lines.push($t('plugins.wen-tian.lib.diagnostics.buildReport.12', cluster?.totalHumans ?? humans.length));
  lines.push('');
  lines.push($t('plugins.wen-tian.lib.diagnostics.buildReport.13'));
  if (Object.keys(distribution).length === 0) {
    lines.push($t('plugins.wen-tian.lib.diagnostics.buildReport.14'));
  } else {
    for (const [phase, count] of Object.entries(distribution)) {
      lines.push(`- ${phase}: ${count}`);
    }
  }
  lines.push('');
  lines.push($t('plugins.wen-tian.lib.diagnostics.buildReport.15'));
  lines.push($t('plugins.wen-tian.lib.diagnostics.buildReport.18', infra?.minio?.healthy ? $t('plugins.wen-tian.lib.diagnostics.buildReport.16') : $t('plugins.wen-tian.lib.diagnostics.buildReport.17'), infra?.minio?.endpoint ?? 'n/a'));
  lines.push($t('plugins.wen-tian.lib.diagnostics.buildReport.21', infra?.matrix?.healthy ? $t('plugins.wen-tian.lib.diagnostics.buildReport.19') : $t('plugins.wen-tian.lib.diagnostics.buildReport.20'), infra?.matrix?.homeserver ?? 'n/a'));
  lines.push($t('plugins.wen-tian.lib.diagnostics.buildReport.24', infra?.higress?.healthy ? $t('plugins.wen-tian.lib.diagnostics.buildReport.22') : $t('plugins.wen-tian.lib.diagnostics.buildReport.23')));
  lines.push('');
  lines.push($t('plugins.wen-tian.lib.diagnostics.buildReport.25'));
  for (const check of checks) {
    const marker = check.severity === 'error' ? '✗' : check.severity === 'warn' ? '!' : '✓';
    lines.push(`- [${marker}] ${check.label}: ${check.detail}`);
  }
  return lines.join('\n');
}

// ────────────────────────────────────────────
// SSE client
// ────────────────────────────────────────────

export function collectSSE(
  url: string,
  body: unknown,
  extraHeaders?: Record<string, string>,
  signal?: AbortSignal
): AsyncGenerator<{ event: string; data: unknown }, void, void> {
  return (async function* () {
    const res = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...extraHeaders },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
    }
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let currentEvent = 'data';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, nl);
          buffer = buffer.slice(nl + 1);
          if (line.startsWith('event:')) {
            currentEvent = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            const raw = line.slice(5).trim();
            if (!raw) continue;
            try {
              const obj = JSON.parse(raw);
              yield { event: currentEvent, data: obj };
            } catch { /* ignore */ }
          } else if (line === '') {
            // empty line = end of SSE event, reset currentEvent
            currentEvent = 'data';
          }
        }
      }
    } finally { reader.releaseLock(); }
  })();
}

// ────────────────────────────────────────────
// Log collection settings (migrated from the Settings dialog)
// ────────────────────────────────────────────

export const RANGE_OPTIONS = [
  { value: '10m', get label() { return $t('plugins.wen-tian.lib.diagnostics.RANGE_OPTIONS.1'); } },
  { value: '30m', get label() { return $t('plugins.wen-tian.lib.diagnostics.RANGE_OPTIONS.2'); } },
  { value: '1h', get label() { return $t('plugins.wen-tian.lib.diagnostics.RANGE_OPTIONS.3'); } },
  { value: '6h', get label() { return $t('plugins.wen-tian.lib.diagnostics.RANGE_OPTIONS.4'); } },
  { value: '1d', get label() { return $t('plugins.wen-tian.lib.diagnostics.RANGE_OPTIONS.5'); } },
];

export function filenameFromDisposition(disposition: string | null): string | null {
  if (!disposition) return null;
  const match = /filename="?([^";]+)"?/.exec(disposition);
  return match?.[1] ?? null;
}
