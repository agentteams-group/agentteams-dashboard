'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale } from '@/lib/dashboard-locale';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { StatusDot } from '@/components/dashboard/status-dot';
import { PhaseBadge, RuntimeBadge } from '@/components/dashboard/phase-badge';
import { RUNTIME_LABELS } from '@/lib/phase-colors';
import { getRuntimeMeta } from '@/lib/runtime-meta';
import { countToolCalls24h } from '@/lib/tool-call-counter';
import { formatAgoZh, formatDurationZh } from '@/lib/worker-activity';
import { useNowTick } from '@/hooks/use-now-tick';
import type { WorkerResponse } from '@/lib/agentteams-api';

const DETAIL_FIELDS: Array<[string, (_w: WorkerResponse) => string]> = [
  ['名称', (w) => w.name],
  ['状态', (w) => w.state],
  ['运行时', (w) => RUNTIME_LABELS[w.runtime] || w.runtime],
  ['运行时说明', (w) => getRuntimeMeta(w.runtime)?.description || '-'],
  ['模型', (w) => w.model || '-'],
  ['镜像', (w) => w.image || '-'],
  ['团队', (w) => w.team || '-'],
  ['角色', (w) => w.role || '-'],
  ['关联 Agents', (w) => w.agents || '-'],
  ['Matrix 用户', (w) => w.matrixUserID || '-'],
  ['房间 ID', (w) => w.roomID || '-'],
  ['容器管理', (w) => (w.containerManaged ? tr('是') : tr('否'))],
  ['容器状态', (w) => w.containerState || '-'],
  ['消息', (w) => w.message || '-'],
  ['最近任务', (w) => w.lastTaskSummary || '-'],
];

/**
 * 只读详情弹窗。配置项（运行配置 / 技能 / 审批 / 频道 / 工具 / Coding CLI /
 * LLM 调优…）已迁到右侧详情抽屉 WorkerDrawer；这里只回答「这个 Worker 是什么」。
 */
export function WorkerDetailDialog({
  worker,
  onOpenChange,
}: {
  worker: WorkerResponse | null;
  onOpenChange: (_open: boolean) => void;
}) {
  const { t: translate } = useDashboardLocale();
  const now = useNowTick(30_000);
  const activityFields = worker ? [
    [tr('持续时长'), worker.stateStartedAt ? formatDurationZh(worker.stateStartedAt, now) || '-' : '-'],
    [tr('最近活动'), worker.lastActivityAt ? formatAgoZh(worker.lastActivityAt, now) || '-' : '-'],
    [tr('工具调用（24 小时）'), tr('{1} 次', { 1: String(countToolCalls24h(worker.name, now)) })],
  ] : [];
  return (
    <Dialog open={!!worker} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[min(100%-2rem,40rem)] sm:max-w-[min(100%-2rem,40rem)] max-h-[85vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader>
          <DialogTitle>{translate('Worker 详情 -')} {worker?.name}</DialogTitle>
        </DialogHeader>
        {worker && (
          <div className="min-w-0 space-y-3 py-2 text-sm">
            <div className="flex items-center gap-2 mb-3">
              <StatusDot phase={worker.phase} />
              <PhaseBadge kind="worker" phase={worker.phase} />
              <RuntimeBadge runtime={worker.runtime} />
            </div>
                  {[...DETAIL_FIELDS.map(([label, read]) => [label, read(worker)]), ...activityFields].map(([label, value]) => (
              <div
                key={label}
                className="flex justify-between py-1 border-b border-border/50"
              >
                <span className="text-muted-foreground">{tr(String(label))}</span>
                <span className="font-mono text-xs max-w-[75%] text-right break-all">
                  {value}
                </span>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
