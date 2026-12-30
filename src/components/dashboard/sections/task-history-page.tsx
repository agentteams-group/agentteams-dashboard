import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import type { BoardTask } from '@/hooks/use-task-board';
import { taskMetaQuery } from './task-meta-query';

// Project node IDs were local to their project. Only display embedded snapshots.
// Looking them up as current Task IDs could resolve unrelated executions.
export function TaskHistoryPage({ task, onClose }: { task: Pick<BoardTask, 'runId' | 'teamId' | 'title' | 'legacyStatus'>; onClose?: () => void }) {
  const query = useQuery(taskMetaQuery(task.runId, task.teamId));
  const meta = query.data;
  const matches = meta?.task_kind === 'history' && meta.task_id === task.runId &&
    (meta.team_id || '') === (task.teamId || '');
  return <section className="space-y-4" aria-label="历史任务详情">
    {onClose && <>
      <Button variant="outline" size="sm" onClick={onClose}>返回看板</Button>
      <h1 className="break-words text-2xl font-semibold">{task.title}</h1>
    </>}
    <p className="text-sm text-muted-foreground">历史任务只读，未完成的步骤不会自动执行。</p>
    {query.isPending ? <p>正在读取历史记录…</p> : !matches ? <p role="alert">无法读取历史记录</p> : <>
      <p>原项目 {meta.legacy_project_id} · 原状态 {meta.legacy_status || task.legacyStatus || '未知'}</p>
      <ol className="space-y-2">
        {meta.tasks?.map((node, index) => <li key={index} className="break-words rounded-lg border p-3">
          <h2 className="font-medium">{node.title || node.task_id}</h2>
          <p className="text-sm text-muted-foreground">{node.assigned_to} · {node.status}</p>
          {!!node.depends_on?.length && <p className="text-sm">依赖 {node.depends_on.join('、')}</p>}
        </li>)}
      </ol>
    </>}
  </section>;
}
