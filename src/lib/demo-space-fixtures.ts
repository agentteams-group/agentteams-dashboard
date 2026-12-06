import type { WorkflowPayload } from '@/lib/a2ui/workflow';
import type { RuntimeConfirmationBlock, RuntimeReviewReportBlock } from '@/lib/a2ui/protocol';
import { tr } from '@/lib/tr';

/**
 * 示例空间的接力卡数据（Workflow Relay Card）。
 * 模拟 Planner -> Coder -> Reviewer 的多 Agent 流转。
 */
export const DEMO_WORKFLOW_PAYLOAD: WorkflowPayload = {
  id: 'wf-demo-checkout-001',
  get name() { return tr('多 Agent 协同：订单支付回路改造'); },
  status: 'in_progress',
  current_step_id: 'step-review',
  current_step_index: 2,
  items: [
    {
      id: 'step-plan',
      get name() { return tr('架构拆解与契约设计'); },
      get title() { return tr('架构拆解与契约设计'); },
      status: 'completed',
      worker: 'architect_agent',
      get result_summary() { return tr('已完成数据结构定义与向下兼容策略制定'); },
    },
    {
      id: 'step-code',
      get name() { return tr('核心支付状态机实现'); },
      get title() { return tr('核心支付状态机实现'); },
      status: 'completed',
      worker: 'coder_agent',
      get result_summary() { return tr('新增幂等令牌与防重入单元测试 12 条全部通过'); },
    },
    {
      id: 'step-review',
      get name() { return tr('自动化审查与安全合规核验'); },
      get title() { return tr('自动化审查与安全合规核验'); },
      status: 'in_progress',
      worker: 'security_reviewer',
    },
    {
      id: 'step-deploy',
      get name() { return tr('生产环境金丝雀发布'); },
      get title() { return tr('生产环境金丝雀发布'); },
      status: 'waiting',
      worker: 'devops_agent',
    },
  ],
};

/**
 * 示例空间的审查报告卡数据（Review Report Card）。
 */
export const DEMO_REVIEW_PAYLOAD: RuntimeReviewReportBlock['payload'] = {
  verdict: 'pass',
  get summary() { return tr('代码规范核验通过，未发现高危漏洞；发现 1 处建议优化的数据库索引提示。'); },
  round: 1,
  project_id: 'task-checkout-flow',
  issues: [
    {
      id: 'issue-01',
      severity: 'suggestion',
      anchor: 'migrations/003_orders.sql:42',
      get repro() { return tr('建议针对 (user_id, created_at) 建立复合索引以提升查询性能'); },
      owner_node: 'step-code',
    },
  ],
};

/**
 * 示例空间的人工干预卡数据（HITL Intervention Card）。
 */
export const DEMO_INTERVENTION_PAYLOAD: RuntimeConfirmationBlock['payload'] = {
  confirmation_id: 'conf-demo-db-migrate-01',
  tool_name: 'apply_database_migration',
  get question() { return tr('即将向生产库执行变更操作：订单状态枚举扩展。是否确认放行？'); },
  options: [
    { id: 'approve', get label() { return tr('确认执行迁移 (Approve)'); }, recommended: true },
    { id: 'backup_first', get label() { return tr('先备份数据快照 (Backup First)'); } },
    { id: 'reject', get label() { return tr('拒绝此次操作 (Reject)'); } },
  ],
  multi_select: false,
};
