import { $t } from '@/lib/i18n';
/**
 * Loop definition model (PRD F5.2/F5.3/F5.5, §7.1 对象模型).
 *
 * 循环 = 可发布、可复用、带条件退回的 Agent 工作流定义；执行永远由上游
 * Controller 承载，Dashboard 只做定义/发布/视图/复用（D6 决策）。
 *
 * 状态机（§7.2）：draft → published → archived；已发布版本不可变，
 * 修改生成新草稿/新版本；发布与回滚仅管理员。
 *
 * 存储（§8.3 Stateless 兼容）：Matrix 房间状态事件
 * `com.agentteams.loop.definition`（stateKey = `loop:<id>:v<version>`，
 * 历史天然不覆盖）+ JSON 导出/导入（G3：上游 loops 写 API 未接通时的
 * 降级载体与模板分发通道）。
 */

export type LoopNodeType = 'start' | 'agent' | 'human' | 'review' | 'condition' | 'end';

export interface LoopNode {
  id: string;
  type: LoopNodeType;
  label: string;
  /** agent 节点：责任 Agent（worker 名）。 */
  assignee?: string;
  /** 审查节点：通过判定流向的下游 id（退回路由见 edges 的 conditional）。 */
  description?: string;
}

export interface LoopEdge {
  id: string;
  source: string;
  target: string;
  /** 条件边 = 退回路由（F5.2：单一退回维度，R2 范围控制）。 */
  conditional?: boolean;
  /** 条件边标注（如「不通过退回实现」）。 */
  label?: string;
}

export interface LoopDefinition {
  /** 稳定 id（发布后不变；版本递增）。 */
  id: string;
  name: string;
  description?: string;
  version: number;
  status: 'draft' | 'published' | 'archived' | 'rolled_back';
  nodes: LoopNode[];
  edges: LoopEdge[];
  /** 画布位置快照（F5.2 手动微调持久化；缺省用自动初排）。 */
  layout?: Record<string, { x: number; y: number }>;
  /** 发布元数据（draft 时缺省）。 */
  publishedBy?: string;
  publishedAt?: number;
  updatedBy?: string;
  updatedAt: number;
}

export const LOOP_STATE_EVENT = 'com.agentteams.loop.definition';

/** 内置模板（F5.5：≥5 个）。一键实例化为草稿。 */
export const LOOP_TEMPLATES: Array<Omit<LoopDefinition, 'version' | 'status' | 'updatedAt'>> = [
  {
    id: 'tpl-product-page',
    get name() { return $t('lib.loop-definition.LOOP_TEMPLATES.1'); },
    get description() { return $t('lib.loop-definition.LOOP_TEMPLATES.2'); },
    nodes: [
      { id: 'start', type: 'start', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.3'); } },
      { id: 'arch', type: 'agent', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.4'); }, assignee: 'arch-bot' },
      { id: 'visual', type: 'agent', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.5'); }, assignee: 'vision-bot' },
      { id: 'build', type: 'agent', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.6'); }, assignee: 'dev-bot' },
      { id: 'content', type: 'agent', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.7'); }, assignee: 'content-bot' },
      { id: 'review', type: 'review', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.8'); }, assignee: 'review-bot' },
      { id: 'end', type: 'end', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.9'); } },
    ],
    edges: [
      { id: 'e1', source: 'start', target: 'arch' },
      { id: 'e2', source: 'start', target: 'visual' },
      { id: 'e3', source: 'arch', target: 'build' },
      { id: 'e4', source: 'visual', target: 'build' },
      { id: 'e5', source: 'build', target: 'content' },
      { id: 'e6', source: 'content', target: 'review' },
      { id: 'e7', source: 'review', target: 'end' },
      { id: 'e8', source: 'review', target: 'build', conditional: true, get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.10'); } },
    ],
  },
  {
    id: 'tpl-code-review',
    get name() { return $t('lib.loop-definition.LOOP_TEMPLATES.11'); },
    get description() { return $t('lib.loop-definition.LOOP_TEMPLATES.12'); },
    nodes: [
      { id: 'start', type: 'start', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.13'); } },
      { id: 'lint', type: 'agent', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.14'); }, assignee: 'lint-bot' },
      { id: 'human', type: 'human', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.15'); } },
      { id: 'fix', type: 'agent', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.16'); }, assignee: 'dev-bot' },
      { id: 'recheck', type: 'review', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.17'); }, assignee: 'review-bot' },
      { id: 'end', type: 'end', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.18'); } },
    ],
    edges: [
      { id: 'e1', source: 'start', target: 'lint' },
      { id: 'e2', source: 'lint', target: 'human' },
      { id: 'e3', source: 'human', target: 'fix', conditional: true, get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.19'); } },
      { id: 'e4', source: 'human', target: 'end' },
      { id: 'e5', source: 'fix', target: 'recheck' },
      { id: 'e6', source: 'recheck', target: 'end' },
      { id: 'e7', source: 'recheck', target: 'fix', conditional: true, get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.20'); } },
    ],
  },
  {
    id: 'tpl-data-report',
    get name() { return $t('lib.loop-definition.LOOP_TEMPLATES.21'); },
    get description() { return $t('lib.loop-definition.LOOP_TEMPLATES.22'); },
    nodes: [
      { id: 'start', type: 'start', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.23'); } },
      { id: 'fetch', type: 'agent', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.24'); }, assignee: 'data-bot' },
      { id: 'clean', type: 'agent', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.25'); }, assignee: 'data-bot' },
      { id: 'analyze', type: 'agent', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.26'); }, assignee: 'analyst-bot' },
      { id: 'report', type: 'agent', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.27'); }, assignee: 'writer-bot' },
      { id: 'review', type: 'review', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.28'); }, assignee: 'review-bot' },
      { id: 'end', type: 'end', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.29'); } },
    ],
    edges: [
      { id: 'e1', source: 'start', target: 'fetch' },
      { id: 'e2', source: 'fetch', target: 'clean' },
      { id: 'e3', source: 'clean', target: 'analyze' },
      { id: 'e4', source: 'analyze', target: 'report' },
      { id: 'e5', source: 'report', target: 'review' },
      { id: 'e6', source: 'review', target: 'end' },
      { id: 'e7', source: 'review', target: 'analyze', conditional: true, get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.30'); } },
    ],
  },
  {
    id: 'tpl-weekly-report',
    get name() { return $t('lib.loop-definition.LOOP_TEMPLATES.31'); },
    get description() { return $t('lib.loop-definition.LOOP_TEMPLATES.32'); },
    nodes: [
      { id: 'start', type: 'start', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.33'); } },
      { id: 'collect', type: 'agent', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.34'); }, assignee: 'ops-bot' },
      { id: 'draft', type: 'agent', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.35'); }, assignee: 'writer-bot' },
      { id: 'polish', type: 'human', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.36'); } },
      { id: 'end', type: 'end', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.37'); } },
    ],
    edges: [
      { id: 'e1', source: 'start', target: 'collect' },
      { id: 'e2', source: 'collect', target: 'draft' },
      { id: 'e3', source: 'draft', target: 'polish' },
      { id: 'e4', source: 'polish', target: 'end' },
    ],
  },
  {
    id: 'tpl-doc-polish',
    get name() { return $t('lib.loop-definition.LOOP_TEMPLATES.38'); },
    get description() { return $t('lib.loop-definition.LOOP_TEMPLATES.39'); },
    nodes: [
      { id: 'start', type: 'start', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.40'); } },
      { id: 'terms', type: 'agent', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.41'); }, assignee: 'doc-bot' },
      { id: 'polish', type: 'agent', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.42'); }, assignee: 'writer-bot' },
      { id: 'final', type: 'review', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.43'); }, assignee: 'review-bot' },
      { id: 'end', type: 'end', get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.44'); } },
    ],
    edges: [
      { id: 'e1', source: 'start', target: 'terms' },
      { id: 'e2', source: 'terms', target: 'polish' },
      { id: 'e3', source: 'polish', target: 'final' },
      { id: 'e4', source: 'final', target: 'end' },
      { id: 'e5', source: 'final', target: 'polish', conditional: true, get label() { return $t('lib.loop-definition.LOOP_TEMPLATES.45'); } },
    ],
  },
];

export function templateToDraft(tpl: (typeof LOOP_TEMPLATES)[number], actor: string): LoopDefinition {
  return {
    ...tpl,
    version: 1,
    status: 'draft',
    updatedAt: Date.now(),
    updatedBy: actor,
  };
}

/** 与 loop-canvas NODE_TYPE_STYLES/NODE_TYPE_LABELS 同款六枚举（f5-2）：
 *  未知 type 的节点会在画布取样式时 TypeError，在结构校验阶段直接拒绝。 */
const VALID_NODE_TYPES: ReadonlySet<string> = new Set([
  'start',
  'agent',
  'human',
  'review',
  'condition',
  'end',
]);

/** 结构校验（导入/状态事件读取共用）：start/end 恰各一、边引用存在节点。 */
export function isValidLoopDefinition(value: unknown): value is LoopDefinition {
  if (!value || typeof value !== 'object') return false;
  const d = value as Partial<LoopDefinition>;
  if (typeof d.id !== 'string' || !d.id) return false;
  if (typeof d.name !== 'string' || !d.name) return false;
  if (typeof d.version !== 'number' || d.version < 1) return false;
  // rolled_back 为回滚产物（类型定义 :44），不得在 readDrafts/导入时被静默过滤。
  if (
    d.status !== 'draft' &&
    d.status !== 'published' &&
    d.status !== 'archived' &&
    d.status !== 'rolled_back'
  ) {
    return false;
  }
  if (!Array.isArray(d.nodes) || d.nodes.length === 0) return false;
  if (!Array.isArray(d.edges)) return false;
  const ids = new Set(d.nodes.map((n) => n.id));
  if (!ids.has('start') || !ids.has('end')) return false;
  for (const n of d.nodes) {
    if (typeof n.id !== 'string' || typeof n.label !== 'string') return false;
    if (!VALID_NODE_TYPES.has(n.type)) return false;
    if (!ids.has(n.id)) return false;
  }
  for (const e of d.edges) {
    if (typeof e.id !== 'string' || typeof e.source !== 'string' || typeof e.target !== 'string') return false;
    if (!ids.has(e.source) || !ids.has(e.target)) return false;
  }
  if (typeof d.updatedAt !== 'number') return false;
  return true;
}

/** 发布前置校验（F5.3）：至少 start→end 可达；draft 才可发布。 */
export function canPublish(def: LoopDefinition): { ok: boolean; reason?: string } {
  if (def.status !== 'draft') return { ok: false, reason: $t('lib.loop-definition.canPublish.1') };
  const adjacency = new Map<string, string[]>();
  for (const e of def.edges) {
    adjacency.set(e.source, [...(adjacency.get(e.source) ?? []), e.target]);
  }
  const seen = new Set<string>(['start']);
  const queue = ['start'];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const next of adjacency.get(cur) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  if (!seen.has('end')) return { ok: false, reason: $t('lib.loop-definition.canPublish.2') };
  return { ok: true };
}

/** 回滚前置校验（F-3）：已发布且版本 > 1 允许回滚至上一稳定版本。 */
export function canRollback(def: LoopDefinition): { ok: boolean; reason?: string } {
  if (def.status !== 'published') {
    return { ok: false, reason: $t('lib.loop-definition.canRollback.1') };
  }
  if (def.version <= 1) {
    return { ok: false, reason: $t('lib.loop-definition.canRollback.2') };
  }
  return { ok: true };
}

export interface DryRunStep {
  stepNumber: number;
  nodeId: string;
  nodeLabel: string;
  nodeType: LoopNodeType;
  assignee?: string;
  isConditional?: boolean;
}

export interface DryRunResult {
  reachable: boolean;
  steps: DryRunStep[];
  warnings: string[];
}

interface DryRunEdge {
  target: string;
  conditional?: boolean;
  label?: string;
}

/**
 * 循环预演执行路径拓扑模拟（F-3 预演）：
 * 从 start 节点出发，遍历主干分支推演模拟流转序列；识别孤立节点与条件分流，
 * 让循环作者在正式发布前预先审视拓扑闭环。
 */
export function simulateLoopDryRun(def: LoopDefinition): DryRunResult {
  const warnings: string[] = [];
  const nodeMap = new Map(def.nodes.map((n) => [n.id, n]));
  const adjacency = new Map<string, DryRunEdge[]>();

  for (const e of def.edges) {
    const list = adjacency.get(e.source) ?? [];
    list.push({ target: e.target, conditional: e.conditional, label: e.label });
    adjacency.set(e.source, list);
  }

  const steps: DryRunStep[] = [];
  const visited = new Set<string>();
  let currentId: string | null = 'start';
  let stepCount = 0;

  while (currentId && stepCount < 50) {
    const node = nodeMap.get(currentId);
    if (!node) {
      warnings.push($t('lib.loop-definition.simulateLoopDryRun.1', currentId));
      break;
    }

    stepCount++;
    steps.push({
      stepNumber: stepCount,
      nodeId: node.id,
      nodeLabel: node.label,
      nodeType: node.type,
      assignee: node.assignee,
    });

    visited.add(currentId);
    if (node.type === 'end') break;

    const outgoing: DryRunEdge[] = adjacency.get(currentId) ?? [];
    if (outgoing.length === 0) {
      warnings.push($t('lib.loop-definition.simulateLoopDryRun.2', node.label));
      break;
    }

    // 优先选择主干（非条件退回边）
    const primary: DryRunEdge | undefined =
      outgoing.find((candidate) => !candidate.conditional) ?? outgoing[0];
    if (!primary) break;
    if (outgoing.some((candidate) => candidate.conditional)) {
      warnings.push($t('lib.loop-definition.simulateLoopDryRun.3', node.label));
    }

    if (visited.has(primary.target)) {
      warnings.push($t('lib.loop-definition.simulateLoopDryRun.4', currentId, primary.target));
      break;
    }

    currentId = primary.target;
  }

  const reachable = steps.some((s) => s.nodeType === 'end');
  return { reachable, steps, warnings };
}
