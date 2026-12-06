'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, CircleCheck, Layers, Maximize, Minus, Plus, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ProjectDagSvg } from '@/components/dashboard/project-dag-svg';
import type { BoardTask } from '@/hooks/use-task-board';
import { buildTaskDag, layoutProjectDag, type ProjectDag } from '@/lib/project-dag';
import { subtasksOf, subtaskProgress } from '@/lib/task-hierarchy';
import { DAG_NODE_FILL, StatusBadge, TASK_STATUS_COLUMNS, TaskRoomActions, TaskTraceLink, completedTaskDuration, taskMetaQuery, type TaskMetaDetail } from './task-detail-sheet';
import { TaskNodeArtifacts } from './task-node-artifacts';

const taskStates = new Map<string, BoardTask['status']>(TASK_STATUS_COLUMNS.map(column => [column.key, column.key]));
const nodeWidth = 252;
const nodeHeight = 56;
const rowGap = 45;

function detailNodes(task: BoardTask, tasks: BoardTask[], meta?: TaskMetaDetail) {
  const descendants = subtasksOf(task, tasks);
  if (task.kind !== 'main' || !Array.isArray(meta?.tasks) || !meta.tasks.length) return descendants.length ? descendants : [task];
  const byId = new Map(descendants.map(node => [node.runId, node]));
  return meta.tasks.filter(node => node.task_id && node.task_id !== task.runId).map(node => ({
    ...byId.get(node.task_id),
    runId: node.task_id,
    parentTaskId: task.runId,
    title: node.title || node.task_id,
    status: node.status === 'planned' ? 'pending' as const : taskStates.get(node.status) ?? 'unknown' as const,
    assignedTo: node.assigned_to ?? '',
    projectId: task.projectId,
    teamId: task.teamId,
    roomId: task.roomId,
    dependsOn: node.depends_on ?? [],
    createdAt: byId.get(node.task_id)?.createdAt ?? 0,
    outcome: byId.get(node.task_id)?.outcome ?? null,
    source: task.source,
  }));
}

function TaskGraph({ dag, labels, selected, onSelect }: {
  dag: ProjectDag;
  labels: ReadonlyMap<string, string>;
  selected: string | null;
  onSelect: (_id: string) => void;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState<number | null>(null);
  useEffect(() => {
    const element = scroll.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setViewport({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const graph = useMemo(() => layoutProjectDag(dag, { direction: 'horizontal', nodeWidth, nodeHeight, gapX: 96, gapY: rowGap, padding: 20 }), [dag]);
  const fit = viewport.width ? Math.min(1, (viewport.width - 24) / graph.width, (viewport.height - 24) / graph.height) : 1;
  const scale = zoom ?? Math.max(.35, fit);
  const change = (delta: number) => setZoom(Math.min(2, Math.max(.35, Math.round((scale + delta) * 100) / 100)));
  return <section aria-label="任务拓扑" className="relative min-w-0 rounded-xl border border-border/80 bg-card bg-[radial-gradient(circle,var(--border)_0.65px,transparent_0.65px)] bg-size-[16px_16px]">
    <div className="absolute right-3 top-3 z-10 flex flex-wrap justify-end gap-2">
      <Button size="sm" variant="outline" className="h-8" onClick={() => { setZoom(null); scroll.current?.scrollTo?.(0, 0); }}><Maximize className="size-3.5" />适配</Button>
      <div className="flex h-8 items-center rounded-md border border-border bg-background">
        <Button size="icon" variant="ghost" className="size-8" aria-label="缩小拓扑" disabled={scale <= .35} onClick={() => change(-.15)}><Minus className="size-4" /></Button>
        <span aria-live="polite" className="w-11 text-center text-xs tabular-nums text-muted-foreground">{Math.round(scale * 100)}%</span>
        <Button size="icon" variant="ghost" className="size-8" aria-label="放大拓扑" disabled={scale >= 2} onClick={() => change(.15)}><Plus className="size-4" /></Button>
      </div>
    </div>
    <div ref={scroll} className="mt-12 h-56 overflow-auto rounded-b-xl sm:h-64 xl:h-[17.25rem]">
      <div className="grid min-h-full min-w-full place-items-center p-3" style={{ width: graph.width * scale + 24 }}>
        <ProjectDagSvg dag={dag} nodeColors={DAG_NODE_FILL} horizontalLabels={labels} nodeWidth={nodeWidth} nodeHeight={nodeHeight}
          gapY={rowGap} neutral selectedNodeId={selected ?? undefined} scale={scale} onNodeClick={onSelect} title="任务依赖图" />
      </div>
    </div>
  </section>;
}

const tabClass = 'border-b-2 border-transparent px-1 pb-2.5 pt-1 text-sm font-medium text-muted-foreground focus-visible:outline-ring data-[state=active]:border-[#a8c438] data-[state=active]:text-foreground';

export function TaskDetailPage({ task, tasks, teamId, teamName, onClose, onOpenTask, onOpenProject }: {
  task: BoardTask;
  tasks: BoardTask[];
  teamId?: string;
  teamName?: string;
  onClose: () => void;
  onOpenTask?: (_task: BoardTask) => void;
  onOpenProject?: () => void;
}) {
  const [scope, setScope] = useState<string | null>(task.runId);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const detail = useQuery({
    ...taskMetaQuery(task.runId, task.teamId ?? teamId),
    enabled: task.kind !== 'project-summary' && (task.kind === 'main' || task.status !== 'pending' || !!task.executionRoomId),
    refetchInterval: task.kind === 'main' ? 5000 : undefined,
    throwOnError: false,
  });
  const graphNodes = useMemo(() => detailNodes(task, tasks, detail.data), [task, tasks, detail.data]);
  const dag = useMemo(() => buildTaskDag(graphNodes), [graphNodes]);
  const detailsTasks = task.kind === 'main' && detail.data?.tasks?.length ? [task, ...graphNodes] : tasks;
  const filesNodes = (graphNodes.some(node => node.runId === task.runId) || task.kind === 'project-summary' ? graphNodes : [task, ...graphNodes])
    .map(node => node.teamId || !teamId ? node : { ...node, teamId });
  const activeScope = scope && filesNodes.some(node => node.runId === scope) ? scope : null;
  const labels = useMemo(() => {
    const reworked = new Set(detail.data?.tasks?.filter(node => node.rework_of).map(node => node.task_id));
    return new Map(dag.nodes.map(node => [node.id, node.status === 'pending' && dag.edges.some(edge => edge.target === node.id) && !node.ready
      ? '等待上游验收'
      : node.status === 'pending' && reworked.has(node.id)
        ? '待返工'
        : TASK_STATUS_COLUMNS.find(column => column.key === node.status)?.label ?? '状态未知']));
  }, [dag, detail.data?.tasks]);
  const duration = completedTaskDuration(task, detail.data);
  const progress = subtaskProgress(task, detailsTasks);
  const meta = detail.data;
  const statement = meta?.description || meta?.spec || meta?.summary || task.spec;
  const children = graphNodes.filter(node => node.runId !== task.runId);
  const linkable = new Set(subtasksOf(task, tasks).map(node => node.runId));
  const parent = tasks.find(node => node.runId === task.parentTaskId && node.teamId === task.teamId && node.projectId === task.projectId);

  return <section aria-labelledby="task-page-title" className="min-w-0 space-y-4">
    <Button size="sm" variant="outline" onClick={onClose}><ArrowLeft className="size-4" />返回看板</Button>
    <header className="space-y-2.5">
      <div className="flex min-w-0 items-center gap-3">
        <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#d8ee75]/40 dark:bg-[#d8ee75]/15"><Layers className="size-5" aria-hidden="true" /></div>
        <h1 tabIndex={-1} ref={heading} id="task-page-title" className="min-w-0 break-words text-2xl font-semibold tracking-tight focus:outline-none">{task.title}</h1>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
        {(teamName || task.teamId || teamId) && <span className="inline-flex items-center gap-1.5"><Users className="size-4" />{teamName || task.teamId || teamId}</span>}
        <StatusBadge status={meta?.status === 'submitted' && task.status !== 'completed' ? 'submitted' : task.status} progress={progress} />
        {!!progress.total && <span className="inline-flex items-center gap-1.5 tabular-nums" aria-label={`已完成 ${progress.completed} / ${progress.total} 个子任务`}><CircleCheck className="size-4" />{progress.completed} / {progress.total}</span>}
      </div>
    </header>
    <Tabs.Root defaultValue="topology" activationMode="manual">
      <Tabs.List aria-label="任务详情视图" className="mb-3 flex gap-6 border-b border-border">
        <Tabs.Trigger value="topology" className={tabClass}>拓扑与产物</Tabs.Trigger>
        <Tabs.Trigger value="history" className={tabClass}>执行记录</Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content value="topology" forceMount className="space-y-3 data-[state=inactive]:hidden">
        {dag.nodes.length > 0 && <TaskGraph dag={dag} labels={labels} selected={activeScope} onSelect={setScope} />}
        <TaskNodeArtifacts task={task} nodes={filesNodes} scope={activeScope} onScope={setScope} />
      </Tabs.Content>
      <Tabs.Content value="history" className="max-w-4xl space-y-5 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <TaskRoomActions task={task} tasks={detailsTasks} />
          <TaskTraceLink task={task} teamId={task.teamId ?? teamId} />
          {parent && onOpenTask && <Button variant="outline" size="sm" onClick={() => onOpenTask(parent)}>返回主任务</Button>}
          {onOpenProject && <Button variant="outline" size="sm" onClick={onOpenProject}>查看项目详情</Button>}
        </div>
        <dl className="grid grid-cols-[5rem_minmax(0,1fr)] gap-2 text-sm">
          <dt className="text-muted-foreground">任务编号</dt><dd className="break-all font-mono text-xs">{task.runId}</dd>
          <dt className="text-muted-foreground">负责人</dt><dd>{task.assignedTo || (children.length ? '团队 Leader 协调' : '未分配')}</dd>
          {duration && <><dt className="text-muted-foreground">总耗时</dt><dd>{duration}</dd></>}
          {!!task.dependsOn.length && <><dt className="text-muted-foreground">前置依赖</dt><dd className="break-words">{task.dependsOn.map(id => tasks.find(node => node.runId === id && node.teamId === task.teamId)?.title ?? id).join('、')}</dd></>}
        </dl>
        {detail.isLoading && <p role="status" className="text-sm text-muted-foreground">正在加载执行记录…</p>}
        {detail.isError && <p role="alert" className="text-sm text-muted-foreground">执行记录暂时无法加载。<Button variant="ghost" size="sm" onClick={() => void detail.refetch()}>重试</Button></p>}
        {statement && <section className="space-y-2"><h2 className="text-sm font-semibold">任务说明</h2><p className="whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">{statement}</p></section>}
        {(meta?.result_summary || meta?.result_path) && <section className="space-y-2"><h2 className="text-sm font-semibold">执行结果</h2><p className="whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">{meta.result_summary || meta.result_path}</p></section>}
        {!!children.length && onOpenTask && <section className="space-y-2"><h2 className="text-sm font-semibold">子任务</h2><ul className="divide-y divide-border rounded-lg border border-border">
          {children.map(child => <li key={child.runId}>
            {linkable.has(child.runId) ? <button type="button" onClick={() => onOpenTask(child)} className="flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-muted">
              <span className="min-w-0 break-words">{child.title}</span><StatusBadge status={child.status} />
            </button> : <div className="flex items-center justify-between gap-2 px-3 py-2 text-sm"><span>{child.title}</span><StatusBadge status={child.status} /></div>}
          </li>)}
        </ul></section>}
        {!!meta?.deliverables?.length && <section className="space-y-2"><h2 className="text-sm font-semibold">交付记录</h2><ul className="space-y-1 break-words text-sm text-muted-foreground">
          {meta.deliverables.map((file, index) => <li key={index}>{typeof file === 'string' ? file : file.name || file.path || file.description || '交付文件'}</li>)}
        </ul></section>}
        {!!meta?.history?.length && <section className="space-y-2"><h2 className="text-sm font-semibold">状态变更</h2><ol className="divide-y divide-border rounded-lg border border-border">
          {meta.history.slice().reverse().map((event, index) => <li key={index} className="space-y-1 px-3 py-2 text-sm">
            <div className="flex flex-wrap justify-between gap-2"><span>{TASK_STATUS_COLUMNS.find(column => column.key === event.to)?.label ?? event.action}</span>{event.ts && <time dateTime={event.ts} className="text-xs text-muted-foreground">{new Date(event.ts).toLocaleString('zh-CN')}</time>}</div>
            {event.note && <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">{event.note}</p>}
          </li>)}
        </ol></section>}
      </Tabs.Content>
    </Tabs.Root>
  </section>;
}
