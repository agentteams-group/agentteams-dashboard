import { useState } from 'react';
import { PhaseBadge } from '@/components/dashboard/phase-badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { imagePullFailure } from '@/lib/worker-activity';
import type { WorkerResponse } from '@/lib/agentteams-api';

export function WorkerPhaseSummary({ worker }: { worker: WorkerResponse }) {
  const [open, setOpen] = useState(false);
  const external = worker.containerManaged === false;
  const failed = worker.containerState === 'create_failed' || worker.phase === 'Failed';
  const phase = failed ? 'Failed'
    : worker.updating && !worker.retrying ? 'Updating'
    : !external && worker.phase === 'Pending' && worker.state === 'Running' ? 'Starting'
    : worker.phase;
  const pull = imagePullFailure(worker.message);
  const failure = worker.updating ? '更新失败' : failed ? '启动失败' : '运行异常';
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-xs">
      <PhaseBadge kind="worker" phase={phase || '未上报'} />
      {external && <span className="text-muted-foreground">外部管理</span>}
      {!external && (failed || worker.retrying) && (
        <Tooltip open={open} onOpenChange={setOpen}>
          <TooltipTrigger asChild>
            <button type="button" className="text-left text-destructive underline-offset-2 hover:underline"
              onClick={(event) => { event.preventDefault(); event.stopPropagation(); setOpen(true); }}>
              {failure}{pull && ' · 镜像拉取失败'}{worker.retrying && ' · 重试中'}
            </button>
          </TooltipTrigger>
          <TooltipContent className="max-w-72 break-all">
            {pull ?? '未上报可展示的错误详情'}
          </TooltipContent>
        </Tooltip>
      )}
    </span>
  );
}
