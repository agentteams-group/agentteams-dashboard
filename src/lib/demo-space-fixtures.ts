import type { WorkflowPayload } from '@/lib/a2ui/workflow';
import type { RuntimeConfirmationBlock, RuntimeReviewReportBlock } from '@/lib/a2ui/protocol';
import { $t } from '@/lib/i18n';

/**
 * Relay card data for the demo space (Workflow Relay Card).
 * Simulates multi-Agent flow Planner -> Coder -> Reviewer.
 */
export const DEMO_WORKFLOW_PAYLOAD: WorkflowPayload = {
  id: 'wf-demo-checkout-001',
  get name() { return $t('lib.demo-space-fixtures.DEMO_WORKFLOW_PAYLOAD.1'); },
  status: 'in_progress',
  current_step_id: 'step-review',
  current_step_index: 2,
  items: [
    {
      id: 'step-plan',
      get name() { return $t('lib.demo-space-fixtures.DEMO_WORKFLOW_PAYLOAD.2'); },
      get title() { return $t('lib.demo-space-fixtures.DEMO_WORKFLOW_PAYLOAD.3'); },
      status: 'completed',
      worker: 'architect_agent',
      get result_summary() { return $t('lib.demo-space-fixtures.DEMO_WORKFLOW_PAYLOAD.4'); },
    },
    {
      id: 'step-code',
      get name() { return $t('lib.demo-space-fixtures.DEMO_WORKFLOW_PAYLOAD.5'); },
      get title() { return $t('lib.demo-space-fixtures.DEMO_WORKFLOW_PAYLOAD.6'); },
      status: 'completed',
      worker: 'coder_agent',
      get result_summary() { return $t('lib.demo-space-fixtures.DEMO_WORKFLOW_PAYLOAD.7'); },
    },
    {
      id: 'step-review',
      get name() { return $t('lib.demo-space-fixtures.DEMO_WORKFLOW_PAYLOAD.8'); },
      get title() { return $t('lib.demo-space-fixtures.DEMO_WORKFLOW_PAYLOAD.9'); },
      status: 'in_progress',
      worker: 'security_reviewer',
    },
    {
      id: 'step-deploy',
      get name() { return $t('lib.demo-space-fixtures.DEMO_WORKFLOW_PAYLOAD.10'); },
      get title() { return $t('lib.demo-space-fixtures.DEMO_WORKFLOW_PAYLOAD.11'); },
      status: 'waiting',
      worker: 'devops_agent',
    },
  ],
};

/**
 * Review report card data for the demo space (Review Report Card).
 */
export const DEMO_REVIEW_PAYLOAD: RuntimeReviewReportBlock['payload'] = {
  verdict: 'pass',
  get summary() { return $t('lib.demo-space-fixtures.DEMO_REVIEW_PAYLOAD.1'); },
  round: 1,
  project_id: 'task-checkout-flow',
  issues: [
    {
      id: 'issue-01',
      severity: 'suggestion',
      anchor: 'migrations/003_orders.sql:42',
      get repro() { return $t('lib.demo-space-fixtures.DEMO_REVIEW_PAYLOAD.2'); },
      owner_node: 'step-code',
    },
  ],
};

/**
 * Human intervention card data for the demo space (HITL Intervention Card).
 */
export const DEMO_INTERVENTION_PAYLOAD: RuntimeConfirmationBlock['payload'] = {
  confirmation_id: 'conf-demo-db-migrate-01',
  tool_name: 'apply_database_migration',
  get question() { return $t('lib.demo-space-fixtures.DEMO_INTERVENTION_PAYLOAD.1'); },
  options: [
    { id: 'approve', get label() { return $t('lib.demo-space-fixtures.DEMO_INTERVENTION_PAYLOAD.2'); }, recommended: true },
    { id: 'backup_first', get label() { return $t('lib.demo-space-fixtures.DEMO_INTERVENTION_PAYLOAD.3'); } },
    { id: 'reject', get label() { return $t('lib.demo-space-fixtures.DEMO_INTERVENTION_PAYLOAD.4'); } },
  ],
  multi_select: false,
};
