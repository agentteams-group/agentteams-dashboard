import { tr } from '@/lib/tr';

export const DEVELOPMENT_SQUAD_SKILL_BASE = 'https://agentteams.cloud/skills/development-squad/v1';

export const DEVELOPMENT_ROLES = [
  { id: 'leader', get title() { return tr('研发 Leader'); }, skillName: 'dev-squad-leader', get description() { return tr('组织 Issue 分析、开发、独立测试与 PR 交付。'); } },
  { id: 'developer', get title() { return tr('开发工程师'); }, skillName: 'dev-squad-developer', get description() { return tr('按需求实现代码、补充测试，并提交可评审的变更。'); } },
  { id: 'reviewer', get title() { return tr('Issue 分析员'); }, skillName: 'dev-squad-reviewer', get description() { return tr('分析需求、实现方案、影响范围和验收标准。'); } },
  { id: 'tester', get title() { return tr('测试工程师'); }, skillName: 'dev-squad-tester', get description() { return tr('验证功能、边界与回归，并输出可复现的测试报告。'); } },
] as const;

