// Insights Engine for Overview Dashboard
// Automatically detects anomalies and generates actionable insights

import type { WorkerResponse, TeamResponse, ManagerResponse, InfrastructureInfo } from '@/lib/agentteams-api';
import type { DeploymentMode } from '@/components/dashboard/nav-items';
import { $t } from '@/lib/i18n';

export interface Insight {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  category: 'health' | 'capacity' | 'configuration' | 'connectivity';
  message: string;
  detail?: string;
  actionSection?: string; // section ID to navigate to
}

export function computeInsights(
  workers: WorkerResponse[] | undefined,
  teams: TeamResponse[] | undefined,
  managers: ManagerResponse[] | undefined,
  infrastructure: InfrastructureInfo | undefined,
  isConnected: boolean,
  deploymentMode?: DeploymentMode | null
): Insight[] {
  const insights: Insight[] = [];

  // Connection
  if (!isConnected) {
    insights.push({
      id: 'disconnected',
      severity: 'critical',
      category: 'connectivity',
      message: $t('lib.insights-engine.computeInsights.1'),
      detail: $t('lib.insights-engine.computeInsights.2'),
    });
  }

  if (!workers) return insights;

  // Failed workers
  const failedWorkers = workers.filter((w) => w.phase === 'Failed');
  if (failedWorkers.length > 0) {
    insights.push({
      id: 'failed-workers',
      severity: 'critical',
      category: 'health',
      message: $t('lib.insights-engine.computeInsights.3', failedWorkers.length),
      detail: failedWorkers.map((w) => w.name).join(', '),
      actionSection: 'workers',
    });
  }

  // Pending workers (stuck)
  const pendingWorkers = workers.filter((w) => w.phase === 'Pending');
  if (pendingWorkers.length > 2) {
    insights.push({
      id: 'stuck-pending',
      severity: 'warning',
      category: 'health',
      message: $t('lib.insights-engine.computeInsights.4', pendingWorkers.length),
      detail: pendingWorkers.map((w) => w.name).join(', '),
      actionSection: 'workers',
    });
  }

  // Workers without teams
  const unassignedWorkers = workers.filter((w) => !w.team);
  if (unassignedWorkers.length > 0) {
    insights.push({
      id: 'unassigned-workers',
      severity: 'info',
      category: 'configuration',
      message: $t('lib.insights-engine.computeInsights.5', unassignedWorkers.length),
      detail: unassignedWorkers.map((w) => w.name).join(', '),
      actionSection: 'teams',
    });
  }

  // Workers without model
  const noModelWorkers = workers.filter((w) => !w.model);
  if (noModelWorkers.length > 0) {
    insights.push({
      id: 'no-model-workers',
      severity: 'warning',
      category: 'configuration',
      message: $t('lib.insights-engine.computeInsights.6', noModelWorkers.length),
      detail: noModelWorkers.map((w) => w.name).join(', '),
      actionSection: 'workers',
    });
  }

  // Teams analysis
  if (teams) {
    const degradedTeams = teams.filter((t) => t.phase === 'Degraded');
    if (degradedTeams.length > 0) {
      insights.push({
        id: 'degraded-teams',
        severity: 'warning',
        category: 'health',
        message: $t('lib.insights-engine.computeInsights.7', degradedTeams.length),
        detail: degradedTeams.map((t) => t.teamName || t.name).join(', '),
        actionSection: 'teams',
      });
    }

    const failedTeams = teams.filter((t) => t.phase === 'Failed');
    if (failedTeams.length > 0) {
      insights.push({
        id: 'failed-teams',
        severity: 'critical',
        category: 'health',
        message: $t('lib.insights-engine.computeInsights.8', failedTeams.length),
        detail: failedTeams.map((t) => t.teamName || t.name).join(', '),
        actionSection: 'teams',
      });
    }

    // Teams with low readiness
    const lowReadinessTeams = teams.filter(
      (t) => t.totalWorkers > 0 && t.readyWorkers / t.totalWorkers < 0.5
    );
    if (lowReadinessTeams.length > 0) {
      insights.push({
        id: 'low-readiness',
        severity: 'warning',
        category: 'capacity',
        message: $t('lib.insights-engine.computeInsights.9', lowReadinessTeams.length),
        detail: lowReadinessTeams.map((t) => `${t.teamName || t.name} (${t.readyWorkers}/${t.totalWorkers})`).join(', '),
        actionSection: 'teams',
      });
    }
  }

  // Infrastructure
  if (infrastructure) {
    const unhealthyServices: string[] = [];
    if (infrastructure.minio && !infrastructure.minio.healthy) unhealthyServices.push('MinIO');
    if (infrastructure.higress?.gateway.state === 'unreachable') unhealthyServices.push('Higress Gateway');
    if (infrastructure.higress?.console.state === 'unreachable') unhealthyServices.push('Higress Console');
    if (infrastructure.matrix && !infrastructure.matrix.healthy) unhealthyServices.push('Matrix');
    if (deploymentMode !== 'embedded' && infrastructure.kubernetes && !infrastructure.kubernetes.healthy) unhealthyServices.push('Kubernetes');

    if (unhealthyServices.length > 0) {
      insights.push({
        id: 'unhealthy-services',
        severity: 'warning',
        category: 'connectivity',
        message: $t('lib.insights-engine.computeInsights.10', unhealthyServices.length),
        detail: unhealthyServices.join(', '),
      });
    }
  }

  // All good
  if (insights.length === 0) {
    insights.push({
      id: 'all-good',
      severity: 'info',
      category: 'health',
      message: $t('lib.insights-engine.computeInsights.11'),
    });
  }

  return insights;
}
