'use client';

import type { WorkerResponse } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';
import { WorkerDetailPanel } from '../workers/worker-detail-panel';
import { DetailDialogShell } from './detail-dialog-shell';
import { $t } from '@/lib/i18n';

/**
 * 分区标题映射（弹窗标题 `<实体名> · <分区名>`）：与面板 detailTabs /
 * Inspector 分区列表同名同义；未命中的 initialTab 回退「基础配置」。
 */
const WORKER_SECTION_TITLES: Record<string, string> = {
  get basic() { return $t('components.dashboard.sections.team-agents.worker-detail-dialog.WORKER_SECTION_TITLES.1'); },
  mcp: 'MCP',
  get skills() { return $t('components.dashboard.sections.team-agents.worker-detail-dialog.WORKER_SECTION_TITLES.2'); },
  get runtime() { return $t('components.dashboard.sections.team-agents.worker-detail-dialog.WORKER_SECTION_TITLES.3'); },
  get 'workspace-files'() { return $t('components.dashboard.sections.team-agents.worker-detail-dialog.WORKER_SECTION_TITLES.4'); },
  get chats() { return $t('components.dashboard.sections.team-agents.worker-detail-dialog.WORKER_SECTION_TITLES.5'); },
  get tools() { return $t('components.dashboard.sections.team-agents.worker-detail-dialog.WORKER_SECTION_TITLES.6'); },
  get channels() { return $t('components.dashboard.sections.team-agents.worker-detail-dialog.WORKER_SECTION_TITLES.7'); },
  get approval() { return $t('components.dashboard.sections.team-agents.worker-detail-dialog.WORKER_SECTION_TITLES.8'); },
  'coding-cli': 'Coding CLI',
  get plugins() { return $t('components.dashboard.sections.team-agents.worker-detail-dialog.WORKER_SECTION_TITLES.9'); },
  get upgrade() { return $t('components.dashboard.sections.team-agents.worker-detail-dialog.WORKER_SECTION_TITLES.10'); },
  get checkpoints() { return $t('components.dashboard.sections.team-agents.worker-detail-dialog.WORKER_SECTION_TITLES.11'); },
};

/**
 * Agent 详情大弹窗（R1 分区直出）：以 chrome={chrome} 嵌入
 * WorkerDetailPanel —— 弹窗标题承担实体身份（`<实体名> · <分区名>`），
 * body 只渲染 initialTab 命中的分区内容；initialTab 缺失/无效时面板回退
 * 'full'（完整头部 + 动作条 + 垂直 tab 列表，行为与旧版一致）。
 * body 用 flex 定高 + overflow-hidden，分区内容由面板内部自滚。
 */
export function WorkerDetailDialog({
  open,
  onOpenChange,
  worker,
  modelOptions,
  sessionIssue,
  userLevel,
  onDm,
  onChanged,
  onDeleted,
  initialTab,
  chrome = 'section',
}: {
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  worker: WorkerResponse | null;
  modelOptions: ModelSelectionOption[];
  sessionIssue?: string | null;
  userLevel: number;
  onDm?: (_mxid: string, _roomId?: string) => void;
  onChanged?: () => void;
  /** 面板内删除 Worker 成功后：关弹窗并清选中。 */
  onDeleted?: () => void;
  /** 初始 tab（默认 basic，行为不变）；A3 Inspector 分区直达。 */
  initialTab?: string;
  chrome?: 'full' | 'section';
}) {
  if (!worker) return null;
  const sectionTitle = WORKER_SECTION_TITLES[initialTab ?? 'basic'] ?? WORKER_SECTION_TITLES.basic;
  return (
    <DetailDialogShell
      open={open}
      onOpenChange={onOpenChange}
      title={`${worker.name} · ${sectionTitle}`}
      description={$t('components.dashboard.sections.team-agents.worker-detail-dialog.WorkerDetailDialog.1')}
      bodyClassName="flex flex-col overflow-hidden"
    >
      <WorkerDetailPanel
        key={worker.name}
        worker={worker}
        modelOptions={modelOptions}
        sessionIssue={sessionIssue}
        userLevel={userLevel}
        onClose={() => onOpenChange(false)}
        onDm={onDm}
        className="min-h-0 flex-1"
        chrome={chrome}
        onChanged={onChanged}
        onDeleted={onDeleted}
        initialTab={initialTab}
      />
    </DetailDialogShell>
  );
}
