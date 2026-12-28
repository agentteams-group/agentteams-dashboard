'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useTeams } from '@/hooks/use-agentteams-teams';
import { isTeamAdmin } from '@/lib/team-access';
import { useMatrixStore } from '@/lib/matrix-store';
import { apiUrl, extractErrorDetail } from '@/lib/api-base';
import type { BoardTask } from '@/hooks/use-task-board';
import type { TaskMetaDetail } from './task-detail-sheet';

export function TaskExecutionRetry({ node, meta }: { node: BoardTask; meta?: TaskMetaDetail }) {
  const level = useAgentTeamsStore(s => s.userLevel);
  if (level === 3) return <EligibleRetry node={node} meta={meta} />;
  if (level !== 2 || !node.teamId) return null;
  return <TeamRetry node={node} meta={meta} />;
}

function TeamRetry({ node, meta }: { node: BoardTask; meta?: TaskMetaDetail }) {
  const user = useAgentTeamsStore(s => s.sessionUser);
  const mxid = useMatrixStore(s => s.userId);
  const { data } = useTeams();
  const matches = data?.filter(t => t.name === node.teamId || t.teamName === node.teamId);
  if (matches?.length !== 1 || !isTeamAdmin(matches[0], user, mxid)) return null;
  return <EligibleRetry node={node} meta={meta} />;
}

function EligibleRetry({ node, meta }: { node: BoardTask; meta?: TaskMetaDetail }) {
  const { teamId, runId, parentTaskId } = node;
  const execution = meta?.execution;
  if (!teamId || !parentTaskId || meta?.task_kind !== 'execution' || meta.task_id !== runId ||
    meta.main_task_id !== parentTaskId || meta.team_id !== teamId || meta.status !== 'in_progress' ||
    !execution || execution.state !== 'active' || !Number.isSafeInteger(execution.generation) || execution.generation < 1) return null;
  const cp = execution.checkpoint;
  if (execution.interrupted_operation || node.executionIssue?.kind === 'EXECUTION_INTERRUPTED' ||
    cp?.result || cp?.delivery === 'pending' || (cp?.operation && cp.operation.state !== 'verified')) {
    return <p className="text-sm text-muted-foreground">请先核实工具操作或已保存的结果，再重新执行。</p>;
  }
  return <RetryDialog key={JSON.stringify([teamId, parentTaskId, runId, execution.generation])}
    id={runId} team={teamId} title={node.title} mainTaskId={parentTaskId} generation={execution.generation} />;
}

function RetryDialog({ id, team, title, mainTaskId, generation }: {
  id: string; team: string; title: string; mainTaskId: string; generation: number;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const client = useQueryClient();
  const change = useMutation({
    retry: false,
    mutationFn: async () => {
      const response = await fetch(apiUrl(`/api/agentteams/tasks/${encodeURIComponent(id)}/retry-execution?team=${encodeURIComponent(team)}`), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mainTaskId, generation, reason: reason.trim() }),
      });
      if (response.status === 404 || response.status === 405) throw new Error('未找到执行节点或当前 Controller 不支持重新执行。');
      if (!response.ok) throw new Error(await extractErrorDetail(response, '无法重新执行，请刷新任务状态。'));
      const receipt = await response.json();
      if (!receipt?.replacementTaskId || !['ready', 'pending'].includes(receipt.dispatchStatus)) {
        throw new Error('未收到有效回执，请刷新任务状态。');
      }
      return receipt.dispatchStatus;
    },
    onSuccess: status => {
      setOpen(false);
      toast.success(status === 'pending' ? '已提交重新执行请求，正在同步任务' : '已创建新的执行节点');
    },
    onSettled: () => {
      for (const task of [id, mainTaskId]) void client.invalidateQueries({ queryKey: ['task-detail', task, team] });
      void client.invalidateQueries({ queryKey: ['agentteams-task-index'] });
      void client.invalidateQueries({ queryKey: ['team-tasks'] });
    },
  });

  function changeOpen(next: boolean) {
    if (change.isPending) return;
    if (!next) { setReason(''); change.reset(); }
    setOpen(next);
  }
  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild>
      <Button type="button" size="sm" variant="outline" aria-label={`重新执行节点 ${title}`}
        disabled={change.isPending || change.isSuccess}>
        <RotateCcw className="size-4" aria-hidden="true" />重新执行
      </Button>
    </DialogTrigger>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle className="break-words">重新执行「{title}」？</DialogTitle>
        <DialogDescription>
          原节点将留在历史记录中，由同一负责人重新执行。已完成的结果会保留，下游任务将等待新结果。
          已启动的工具可能仍在运行，请确认重复执行不会造成额外影响。
        </DialogDescription>
      </DialogHeader>
      <Textarea aria-label="重新执行原因" placeholder="重新执行原因（必填）" rows={3} value={reason}
        disabled={change.isPending} onChange={event => setReason(event.target.value)} />
      {change.error && <p role="alert" className="text-sm text-destructive">{change.error.message}</p>}
      <DialogFooter>
        <Button variant="ghost" disabled={change.isPending} onClick={() => changeOpen(false)}>关闭</Button>
        <Button disabled={!reason.trim() || change.isPending} onClick={() => change.mutate()}>确认重新执行</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
