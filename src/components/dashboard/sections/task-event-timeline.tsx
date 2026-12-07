'use client';

import { tr } from '@/lib/tr';
import { useQueries } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api-error';
import type { BoardTask } from '@/hooks/use-task-board';
import type { TaskTransition } from '@/lib/agentteams-projects-api';
import { TASK_STATUS, taskStatus } from '@/lib/task-status';
import { taskMetaQuery, type TaskMetaDetail } from './task-detail-sheet';

const timeFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'medium', hour12: false });

function recordedTime(value?: string | number): number | undefined {
  const time = typeof value === 'number' ? value : Date.parse(value ?? '');
  return Number.isFinite(time) && time > 0 ? time : undefined;
}

function isCreation(action: string) {
  return action === 'create_task' || action === 'task_created';
}

function eventLabel({ action, from, to }: TaskTransition): string {
  if (isCreation(action)) return tr('任务创建');
  if (action === 'report_progress') return tr('汇报进度');
  if (action === 'request_attention') return tr('请求协助');
  if (action.startsWith('amend:') && from === to) return tr('补充任务');
  if (to === 'in_progress' || to === 'in-progress' || to === 'running') {
    return from === to ? tr('更新执行状态') : tr('开始执行');
  }
  if (to === 'prepared') return tr('准备执行');
  if (to === 'submitted') return tr('提交结果');
  if (to === 'revision') return tr('要求返工');
  if (to === 'completed' && action === 'review_task') return tr('验收通过');
  const status = taskStatus(to);
  return status === TASK_STATUS.unknown ? tr('任务更新') : status.label;
}

function taskEvents(task: BoardTask, meta?: TaskMetaDetail) {
  if (task.kind === 'project-summary') return [];
  const history = meta?.history ?? [];
  const events = history.flatMap((event, index) => {
    const time = recordedTime(event.ts);
    if (time === undefined) return [];
    return [{
      id: index, time, order: event.seq || index + 1, label: eventLabel(event), actor: event.actor,
      note: event.note || (event.action.startsWith('amend:') ? event.action.slice(6).trim() : undefined),
    }];
  });
  const indexedCreation = task.source === 'matrix-live' ? undefined : task.createdAt;
  const created = recordedTime(meta?.created_at) ?? recordedTime(indexedCreation);
  if (created !== undefined && !history.some(event => isCreation(event.action) && recordedTime(event.ts) !== undefined)) {
    events.push({ id: -1, time: created, order: 0, label: tr('任务创建'), actor: undefined, note: undefined });
  }
  const completed = recordedTime(meta?.completed_at) ?? recordedTime(task.completedAt);
  if (completed !== undefined && !history.some(event => event.to === 'completed' && recordedTime(event.ts) !== undefined)) {
    events.push({ id: -2, time: completed, order: Number.MAX_SAFE_INTEGER, label: tr('已完成'), actor: undefined, note: undefined });
  }
  return events.map(event => ({ ...event, task }));
}

export function TaskEventTimeline({ task, meta, nodeTasks, rootLoading, rootRetry }: {
  task: BoardTask;
  meta?: TaskMetaDetail;
  nodeTasks: BoardTask[];
  rootLoading: boolean;
  rootRetry?: () => void;
}) {
  const nodes = nodeTasks.filter(node => node.status !== 'pending' || node.executionRoomId || node.createdAt > 0);
  const queries = useQueries({
    queries: nodes.map(node => ({
      ...taskMetaQuery(node.runId, node.teamId),
      refetchInterval: ['assigned', 'in_progress', 'submitted', 'revision', 'blocked'].includes(node.status) ? 15000 : false as const,
    })),
  });
  const events = [
    ...taskEvents(task, meta),
    ...nodes.flatMap((node, index) => taskEvents(node, queries[index].data)),
  ].sort((a, b) => a.time - b.time
    || Number(a.task.runId !== task.runId) - Number(b.task.runId !== task.runId)
    || a.task.runId.localeCompare(b.task.runId)
    || a.order - b.order);
  const loading = rootLoading || queries.some(query => query.isPending);
  const failed = queries.filter(query => query.isError && !(query.error instanceof ApiError && query.error.status === 404));

  return <div className="max-w-4xl space-y-3">
    {(rootRetry || failed.length > 0) && <p role="alert" className="text-sm text-muted-foreground">
      {events.length ? tr('部分任务事件无法读取。') : tr('任务事件暂时无法读取。')}
      <Button variant="ghost" size="sm" onClick={() => { rootRetry?.(); failed.forEach(query => void query.refetch()); }}>{tr('重试')}</Button>
    </p>}
    {events.length > 0 && <ol aria-label={tr('任务事件时间线')} className="ml-1.5 space-y-5 border-l border-border pb-2 pl-5 sm:pl-6">
      {events.map(event => <li key={JSON.stringify([event.task.runId, event.id])} className="relative space-y-1">
        <span aria-hidden="true" className="absolute top-1.5 -left-[25px] size-2 rounded-full bg-primary ring-4 ring-background sm:-left-[29px]" />
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <strong className="text-sm font-semibold">{event.label}</strong>
          <span className="min-w-0 break-words text-sm text-muted-foreground">{event.task.runId === task.runId ? tr('当前任务') : event.task.title}</span>
          <time dateTime={new Date(event.time).toISOString()} className="text-xs tabular-nums text-muted-foreground sm:ml-auto">{timeFormat.format(event.time)}</time>
        </div>
        {event.actor && <p className="break-words text-xs text-muted-foreground">{event.actor.replace(/^@([^:]+):.+$/, '$1')}</p>}
        {event.note && <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{event.note}</p>}
      </li>)}
    </ol>}
    {loading && <p role="status" className="text-sm text-muted-foreground">{tr('正在加载任务事件…')}</p>}
    {!loading && !events.length && !rootRetry && !failed.length && <p className="text-sm text-muted-foreground">{tr('暂无已记录的任务事件。')}</p>}
  </div>;
}
