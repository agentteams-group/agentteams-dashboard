'use client';

import { useTeams } from '@/hooks/use-agentteams-teams';
import { RoomUsage } from './chat/RoomUsage';
import { TaskNavigation } from '../task-navigation';
import { lazy, Suspense, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, CircleCheck, Layers, Maximize, Minus, Plus, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ProjectDagSvg, type DagNodeDetails } from '@/components/dashboard/project-dag-svg';
import type { BoardTask } from '@/hooks/use-task-board';
import { buildTaskDag, layoutProjectDag, type ProjectDag } from '@/lib/project-dag';
import { subtasksOf, subtaskProgress } from '@/lib/task-hierarchy';
import { DAG_NODE_FILL, OutcomeBadge, StatusBadge, TASK_STATUS_COLUMNS, TaskRoomActions, TaskTraceLink, completedTaskDuration, taskMetaQuery, taskSummaryText, type TaskMetaDetail } from './task-detail-sheet';
import { TaskEventTimeline } from './task-event-timeline';
import { detailNodes, hasTaskMeta, taskFileNodes } from './task-detail-nodes';
import { isVideoFile, TaskNodeArtifacts, useNodeFiles } from './task-node-artifacts';
import { TaskExecutionRetry } from './task-execution-retry';
import { TaskWorkerDiagnostics } from './task-worker-diagnostics';
import { TaskPersist } from './task-persist';
import { TaskHandoffRetry } from './task-handoff-retry';

const SlideReview = lazy(() => import('./task-slide-review'));
const Development = lazy(() => import('./task-development'));
const Music = lazy(() => import('./task-music'));
const VideoReview = lazy(() => import('./task-video-review'));

const nodeWidth = 252;
const nodeHeight = 56;
const rowGap = 45;
const panMargin = 48;

function TaskGraph({ dag, nodeDetails, selected, onSelect }: {
  dag: ProjectDag;
  nodeDetails: ReadonlyMap<string, DagNodeDetails>;
  selected: string | null;
  onSelect: (_id: string) => void;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  function resetPan() {
    if (!scroll.current) return;
    scroll.current.scrollLeft = scroll.current.scrollTop = panMargin;
  }
  useLayoutEffect(resetPan, []);
  function startPan(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || event.isPrimary === false) return;
    const view = event.currentTarget;
    suppressClick.current = false;
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, left: view.scrollLeft, top: view.scrollTop, moved: false };
  }
  function movePan(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const view = event.currentTarget;
    if (!start.moved) {
      if (Math.hypot(dx, dy) < 5) return;
      view.setPointerCapture(event.pointerId);
      start.moved = true;
      suppressClick.current = true;
    }
    view.scrollLeft = start.left - dx;
    view.scrollTop = start.top - dy;
  }
  function endPan(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id === event.pointerId) drag.current = null;
  }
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
      <Button size="sm" variant="outline" className="h-8" onClick={() => { setZoom(null); resetPan(); }}><Maximize className="size-3.5" />适配</Button>
      <div className="flex h-8 items-center rounded-md border border-border bg-background">
        <Button size="icon" variant="ghost" className="size-8" aria-label="缩小拓扑" disabled={scale <= .35} onClick={() => change(-.15)}><Minus className="size-4" /></Button>
        <span aria-live="polite" className="w-11 text-center text-xs tabular-nums text-muted-foreground">{Math.round(scale * 100)}%</span>
        <Button size="icon" variant="ghost" className="size-8" aria-label="放大拓扑" disabled={scale >= 2} onClick={() => change(.15)}><Plus className="size-4" /></Button>
      </div>
    </div>
    <div ref={scroll} aria-label="拖动平移拓扑图" role="region"
      className="mt-12 h-56 cursor-grab touch-none overflow-auto overscroll-contain rounded-b-xl select-none active:cursor-grabbing sm:h-64 xl:h-[17.25rem]"
      onPointerDown={startPan} onPointerMove={movePan} onPointerUp={endPan} onPointerCancel={endPan}
      onLostPointerCapture={event => { if (event.target === event.currentTarget) endPan(event); }} onPointerLeave={event => { if (!drag.current?.moved) endPan(event); }}
      onDragStart={event => event.preventDefault()}
      onClickCapture={event => {
        if (suppressClick.current && event.detail > 0) { event.stopPropagation(); event.preventDefault(); }
      }}>
      <div className="grid place-items-center" style={{
        padding: panMargin + 12, width: graph.width * scale + 2 * (panMargin + 12),
        minWidth: `calc(100% + ${2 * panMargin}px)`, minHeight: `calc(100% + ${2 * panMargin}px)`,
      }}>
        <ProjectDagSvg dag={dag} nodeColors={DAG_NODE_FILL} horizontalDetails={nodeDetails} nodeWidth={nodeWidth} nodeHeight={nodeHeight}
          gapY={rowGap} neutral selectedNodeId={selected ?? undefined} scale={scale} onNodeClick={onSelect} title="任务依赖图" />
      </div>
    </div>
  </section>;
}

const tabClass = 'border-b-2 border-transparent px-1 pb-2.5 pt-1 text-sm font-medium text-muted-foreground focus-visible:outline-ring data-[state=active]:border-[var(--action-primary)] data-[state=active]:text-foreground';

function TaskSummary({ task, tasks, meta }: { task: BoardTask; tasks: BoardTask[]; meta?: TaskMetaDetail }) {
  const duration = completedTaskDuration(task, meta);
  const admin = useTeams().data?.find(team => task.teamId && (team.name === task.teamId || team.teamName === task.teamId))?.admin;
  const account = (name?: string) => name ? '@' + name.replace(/^@/, '').split(':')[0] : '';
  const requester = account(meta?.task_origin?.requester || meta?.requester);
  const responsible = account(admin?.matrixUserId || admin?.name);
  const owner = account(meta?.assigned_to || task.assignedTo);
  const statement = meta?.description || meta?.spec || meta?.summary || task.spec;
  const result = meta?.result_summary || meta?.result_path;
  return <>
    <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-2 text-sm">
      <dt className="text-muted-foreground">任务编号</dt><dd className="break-all font-mono text-xs">{task.runId}</dd>
      <dt className="text-muted-foreground">{responsible && responsible === requester ? '负责人兼发起人' : '负责人'}</dt>
      <dd className="break-all">{responsible || '未指定'}</dd>
      {requester && requester !== responsible && <><dt className="text-muted-foreground">发起人</dt><dd className="break-all">{requester}</dd></>}
      <dt className="text-muted-foreground">负责 Agent</dt><dd className="break-all">{owner || '未分配'}</dd>
      {task.status === 'cancelled' && meta?.cancel_reason && <><dt className="text-muted-foreground">取消原因</dt><dd className="whitespace-pre-wrap break-words">{meta.cancel_reason}</dd></>}
      {duration && <><dt className="text-muted-foreground">总耗时</dt><dd>{duration}</dd></>}
      {!!task.dependsOn.length && <><dt className="text-muted-foreground">前置依赖</dt><dd className="break-words">{task.dependsOn.map(id => tasks.find(node => node.runId === id && node.teamId === task.teamId)?.title ?? id).join('、')}</dd></>}
    </dl>
    {task.assignedTo.trim() && !task.kind && (
      <TaskWorkerDiagnostics key={JSON.stringify([task.teamId, task.runId, task.assignedTo])} worker={task.assignedTo.trim()} />
    )}
    {statement && <section className="space-y-2"><h2 className="text-sm font-semibold">任务说明</h2><p className="whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">{statement}</p></section>}
    {result && <section className="space-y-2"><h2 className="text-sm font-semibold">执行结果</h2><p className="whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">{result}</p></section>}
  </>;
}

function NodeOverview({ node, nodes, statusLabel }: { node: BoardTask; nodes: BoardTask[]; statusLabel?: string }) {
  const detail = useQuery({ ...taskMetaQuery(node.runId, node.teamId), enabled: hasTaskMeta(node) });
  return <section aria-label="所选节点" className="space-y-4 rounded-xl border border-border/70 bg-card p-4">
    <div className="flex flex-wrap items-center gap-2">
      <h2 className="min-w-0 break-words font-semibold">{node.title}</h2>
      {node.status === 'pending' && statusLabel && statusLabel !== '待办'
        ? <span className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">{statusLabel}</span>
        : <StatusBadge status={node.status} />}
      {!detail.isError && (node.status === 'in_progress' || node.status === 'assigned') &&
        <TaskExecutionRetry node={node} meta={detail.data} />}
    </div>
    <TaskSummary task={node} tasks={nodes} meta={detail.data} />
    {detail.isLoading && <p role="status" className="text-sm text-muted-foreground">正在加载子任务概要…</p>}
    {detail.isError && <p role="alert" className="text-sm text-muted-foreground">子任务详情暂时无法读取。<Button variant="ghost" size="sm" onClick={() => void detail.refetch()}>重试</Button></p>}
  </section>;
}

export function TaskDetailPage({ task, tasks, teamId, teamName, collaborationHref, onClose, onOpenTask, onOpenProject }: {
  task: BoardTask;
  tasks: BoardTask[];
  teamId?: string;
  teamName?: string;
  collaborationHref?: string;
  onClose: () => void;
  onOpenTask?: (_task: BoardTask) => void;
  onOpenProject?: () => void;
}) {
  const focusTask = useContext(TaskNavigation);
  useLayoutEffect(() => {
    focusTask?.(true);
    return () => focusTask?.(false);
  }, [focusTask]);
  const [scope, setScope] = useState<string | null>(task.runId);
  const [nodeTab, setNodeTab] = useState('overview');
  const [view, setView] = useState('overview');
  const [keepTopology, setKeepTopology] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const detail = useQuery({
    ...taskMetaQuery(task.runId, task.teamId ?? teamId),
    enabled: hasTaskMeta(task),
    refetchInterval: task.kind === 'main' ? 5000 : undefined,
    throwOnError: false,
  });
  const graphNodes = useMemo(() => detailNodes(task, tasks, detail.data), [task, tasks, detail.data]);
  const dag = useMemo(() => buildTaskDag(graphNodes), [graphNodes]);
  const detailsTasks = task.kind === 'main' && detail.data?.tasks?.length ? [task, ...graphNodes] : tasks;
  const filesNodes = taskFileNodes(task, graphNodes, teamId);
  // Probe node catalogs only for likely media work. Other tasks can still expose
  // media through the shared file cache when the user browses node outputs.
  const metaFiles = Object.values(detail.data?.task_files?.artifacts ?? {});
  const hints = [detail.data?.summary, detail.data?.description, detail.data?.spec,
    ...filesNodes.flatMap(node => [node.title, node.spec]),
    ...metaFiles.map(file => file.name),
    ...(detail.data?.deliverables ?? []).map(item => typeof item === 'string' ? item : item.name || item.path)];
  // Only untagged plans need discovery. An explicit [] opts out of all workbenches.
  const selection = detail.data?.workbenches;
  const tagged = Array.isArray(selection);
  const legacy = !tagged && !(hasTaskMeta(task) && detail.isPending);
  const discover = legacy && hints.some(value => typeof value === 'string' && /ppt|演示稿|演示文稿|幻灯片|slides?|powerpoint|视频|短剧|分镜|成片|短片|剪辑|审片|video|storyboard|\.(mp4|webm|mov|m4v)\b/i.test(value));
  // A reference in the brief can trigger discovery, but only a requested
  // deliverable or production title opens a workspace before any file exists.
  const titles = [task.title, ...graphNodes.map(node => node.title)];
  const expected = (detail.data?.deliverables ?? []).map(item => typeof item === 'string' ? item : item.name || item.path || '');
  const pendingReview = task.kind !== 'project-summary' && ['pending', 'planned', 'assigned', 'in_progress', 'submitted', 'revision', 'blocked'].includes(detail.data?.status ?? task.status);
  const wantsSlides = expected.some(name => /\.pptx?$/i.test(name)) || titles.some(title => /(?:pptx?|幻灯片|演示文稿|演示稿|powerpoint|\bslides?\b)/i.test(title));
  const wantsVideo = expected.some(isVideoFile) || titles.some(title => /短剧|分镜|审片|视频(?:生成|剪辑|制作|创作|审阅|合成|任务|返工|工作台|$)|(?:制作|创作|生成|剪辑|合成|交付).{0,14}视频|\b(?:storyboard|video (?:editing|production|generation))\b/i.test(title));
  const { files } = useNodeFiles(filesNodes.filter(hasTaskMeta), view === 'slides' || view === 'review' || view === 'music' ? 'live' : discover ? 'discover' : 'cache');
  const locators = files.filter(entry => entry.file.name === 'preview/current.json');
  const reviewers = [task, ...graphNodes].map(node => node.assignedTo).filter(Boolean);
  const decks = files.filter(({ file }) => /\.pptx?$/i.test(file.name))
    .sort((a, b) => Number(a.file.name.includes('/')) - Number(b.file.name.includes('/')));
  const videos = files.filter(({ file }) => isVideoFile(file.name))
    .sort((a, b) => Number(a.file.name.includes('/')) - Number(b.file.name.includes('/')));
  const storyboard = files.find(({ file }) => !file.sensitive && /(?:storyboard|分镜).*\.md$/i.test(file.name) && !/prompt|提示词/i.test(file.name));
  const isAudio = (name: string) => /\.(mp3|wav|flac|m4a|ogg|aac)$/i.test(name);
  const tracks = files.filter(({ file }) => !file.sensitive && isAudio(file.name));
  const showMusic = tagged ? selection.includes('music') : legacy && task.kind !== 'project-summary' &&
    (view === 'music' || expected.some(isAudio) || titles.some(title => /音乐制作|写歌|改歌|创作歌曲|制作配乐|\bmusic production\b/i.test(title)));
  const showSlides = tagged ? selection.includes('ppt') : legacy && (decks.length > 0 || (pendingReview && wantsSlides) || view === 'slides');
  const showVideo = tagged ? selection.includes('video') : legacy && (videos.length > 0 || (pendingReview && (wantsVideo || !!storyboard)) || view === 'review');
  const showDevelopment = task.kind !== 'project-summary' && (tagged ? selection.includes('development') :
    legacy && (view === 'development' ||
    [...titles, ...expected, task.spec, detail.data?.description].some(text =>
      text && /研发|开发|编程|代码|重构|单元测试|前端|后端|修复.{0,10}(问题|缺陷|故障)|\b(bugfix|bug|coding|refactor|implement|github|git|repository|pull request)\b|\.(tsx?|jsx?|go|py|rs|java|vue)\b/i.test(text))));
  const selectedNode = filesNodes.find(node => node.runId === scope);
  const activeScope = selectedNode?.runId ?? null;
  const nodeDetails = useMemo(() => {
    const meta = detail.data;
    const reworked = new Set(meta?.tasks?.filter(node => node.rework_of).map(node => node.task_id));
    const descriptions = new Map(graphNodes.map(node => [node.runId, node.spec?.trim()]));
    return new Map(dag.nodes.map(node => {
      const status = node.status === 'pending' && dag.edges.some(edge => edge.target === node.id) && !node.ready
        ? '等待上游验收'
        : node.status === 'pending' && reworked.has(node.id)
          ? '待返工'
          : TASK_STATUS_COLUMNS.find(column => column.key === node.status)?.label ?? '状态未知';
      const description = (node.id === task.runId ? meta?.description || meta?.spec || meta?.summary : undefined)
        || descriptions.get(node.id) || '';
      const summary = taskSummaryText(node.id === task.runId ? meta?.summary || description : description);
      return [node.id, { status, summary, description }];
    }));
  }, [dag, detail.data, graphNodes, task.runId]);
  const progress = subtaskProgress(task, detailsTasks);
  const meta = detail.data;
  const children = graphNodes.filter(node => node.runId !== task.runId);
  const linkable = new Set(subtasksOf(task, tasks).map(node => node.runId));
  const parent = tasks.find(node => node.runId === task.parentTaskId && node.teamId === task.teamId && node.projectId === task.projectId);

  return <section aria-labelledby="task-page-title" className="min-w-0 space-y-4">
    {collaborationHref
      ? <Button asChild size="sm" variant="outline"><a href={collaborationHref}><ArrowLeft className="size-4" />返回协作房间</a></Button>
      : <Button size="sm" variant="outline" onClick={onClose}><ArrowLeft className="size-4" />返回看板</Button>}
    <header className="space-y-2.5">
      <div className="flex min-w-0 items-center gap-3">
        <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--action-primary)]/12 text-[color-mix(in_srgb,var(--action-primary)_65%,var(--foreground))] dark:bg-[var(--action-primary)]/15"><Layers className="size-5" aria-hidden="true" /></div>
        <h1 tabIndex={-1} ref={heading} id="task-page-title" className="min-w-0 break-words text-2xl font-semibold tracking-tight focus:outline-none">{task.title}</h1>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
        {(teamName || task.teamId || teamId) && <span className="inline-flex items-center gap-1.5"><Users className="size-4" />{teamName || task.teamId || teamId}</span>}
        <StatusBadge status={meta?.status === 'submitted' && task.status !== 'completed' ? 'submitted' : task.status} progress={progress} />
        {task.kind === 'main' && <RoomUsage room={(task.executionRoomId || meta?.room_id)?.replace(/^room:/, '')} />}
        {!!progress.total && <span className="inline-flex items-center gap-1.5 tabular-nums" aria-label={`已完成 ${progress.completed} / ${progress.total} 个子任务`}><CircleCheck className="size-4" />{progress.completed} / {progress.total}</span>}
      </div>
    </header>
    {task.kind === 'main' && task.status === 'pending' &&
      <TaskHandoffRetry taskId={task.runId} teamId={task.teamId ?? teamId} />}
    <Tabs.Root value={view} activationMode="manual" onValueChange={value => {
      setView(value);
      if (value === 'topology') setKeepTopology(true);
    }}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-b border-border">
        <Tabs.List aria-label="任务详情视图" className="flex flex-wrap gap-x-5">
          <Tabs.Trigger value="overview" className={tabClass}>任务概要</Tabs.Trigger>
          {showSlides && <Tabs.Trigger value="slides" className={tabClass}>PPT 审稿</Tabs.Trigger>}
          {showVideo && <Tabs.Trigger value="review" className={tabClass}>视频审片</Tabs.Trigger>}
          {showMusic && <Tabs.Trigger value="music" className={tabClass}>音乐制作</Tabs.Trigger>}
          {showDevelopment &&
            <Tabs.Trigger value="development" className={tabClass}>研发工作台</Tabs.Trigger>}
          <Tabs.Trigger value="topology" className={tabClass}>拓扑图</Tabs.Trigger>
          <Tabs.Trigger value="events" className={tabClass}>任务事件</Tabs.Trigger>
        </Tabs.List>
        <div className="flex min-w-0 flex-wrap items-center gap-1 pb-2">
          <TaskRoomActions onArchived={onClose} task={task} tasks={detailsTasks} />
          <TaskTraceLink task={task} teamId={task.teamId ?? teamId} />
        </div>
      </div>
      <Tabs.Content value="overview" className="max-w-4xl space-y-5 py-3">
        {(task.outcome || (parent && onOpenTask) || onOpenProject) && <div className="flex flex-wrap items-center gap-3">
          {task.outcome && <OutcomeBadge outcome={task.outcome} />}
          {parent && onOpenTask && <Button variant="outline" size="sm" onClick={() => onOpenTask(parent)}>返回主任务</Button>}
          {onOpenProject && <Button variant="outline" size="sm" onClick={onOpenProject}>查看项目详情</Button>}
        </div>}
        {task.kind === 'main' && meta && !['completed', 'cancelled', 'revision'].includes(meta.status ?? task.status) &&
          <TaskPersist key={task.runId + task.teamId} id={task.runId} team={task.teamId ?? teamId} meta={meta} />}
        <TaskSummary task={task} tasks={detailsTasks} meta={meta} />
        {detail.isLoading && <p role="status" className="text-sm text-muted-foreground">正在加载任务概要…</p>}
        {detail.isError && <p role="alert" className="text-sm text-muted-foreground">任务概要暂时无法加载。<Button variant="ghost" size="sm" onClick={() => void detail.refetch()}>重试</Button></p>}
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
      </Tabs.Content>
      <Tabs.Content value="music">
        <Suspense fallback={<p role="status">正在打开音乐制作工作台…</p>}>
          <Music task={task} tracks={tracks} reviewers={reviewers} onClose={() => setView('overview')}
            roomId={task.executionRoomId || meta?.room_id || children.find(child => child.executionRoomId)?.executionRoomId} />
        </Suspense>
      </Tabs.Content>
      <Tabs.Content value="development">
        <Suspense fallback={<p role="status">正在打开研发工作台…</p>}>
          <Development task={task} plan={children} reviewers={reviewers} description={meta?.description || meta?.spec || task.spec}
            roomId={task.executionRoomId || meta?.room_id || children.find(child => child.executionRoomId)?.executionRoomId}
            onClose={() => setView('overview')} />
        </Suspense>
      </Tabs.Content>
      <Tabs.Content value="slides">
        <Suspense fallback={<p role="status">正在打开 PPT 工作台…</p>}>
          <SlideReview task={task} reviewers={reviewers} locators={locators} decks={decks} onClose={() => setView('overview')}
            roomId={task.executionRoomId || meta?.room_id || children.find(child => child.executionRoomId)?.executionRoomId} />
        </Suspense>
      </Tabs.Content>
      <Tabs.Content value="review">
        <Suspense fallback={<p role="status">正在打开审片工作台…</p>}>
          <VideoReview task={task} reviewers={reviewers} locators={locators} videos={videos} onClose={() => setView('overview')}
            storyboard={storyboard}
            roomId={task.executionRoomId || meta?.room_id || children.find(child => child.executionRoomId)?.executionRoomId} />
        </Suspense>
      </Tabs.Content>
      <Tabs.Content value="topology" forceMount={keepTopology ? true : undefined} className="space-y-3 data-[state=inactive]:hidden">
        {dag.nodes.length > 0 && <TaskGraph dag={dag} nodeDetails={nodeDetails} selected={activeScope} onSelect={id => {
          setScope(id);
          setNodeTab('overview');
        }} />}
        <Tabs.Root value={nodeTab} onValueChange={setNodeTab} activationMode="manual">
          <Tabs.List aria-label="拓扑节点详情" className="mb-3 flex gap-5 border-b border-border">
            <Tabs.Trigger value="overview" className={tabClass}>子任务概要</Tabs.Trigger>
            <Tabs.Trigger value="artifacts" className={tabClass}>节点产物</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="overview">
            {selectedNode && dag.nodes.some(node => node.id === selectedNode.runId)
              ? <NodeOverview node={selectedNode} nodes={filesNodes} statusLabel={nodeDetails.get(selectedNode.runId)?.status} />
              : <p className="rounded-xl border border-border/70 bg-card p-4 text-sm text-muted-foreground">选择拓扑节点查看子任务概要。</p>}
          </Tabs.Content>
          <Tabs.Content value="artifacts">
            <TaskNodeArtifacts task={task} nodes={filesNodes} scope={activeScope} onScope={setScope} />
          </Tabs.Content>
        </Tabs.Root>
      </Tabs.Content>
      <Tabs.Content value="events" className="py-3">
        <TaskEventTimeline task={task} meta={meta} nodeTasks={children.map(node => node.teamId || !teamId ? node : { ...node, teamId })}
          rootLoading={detail.isLoading} rootRetry={detail.isError ? () => void detail.refetch() : undefined} />
      </Tabs.Content>
    </Tabs.Root>
  </section>;
}
