'use client';
import { AudioPreview, isAudioName } from '@/components/dashboard/sections/files/audio-preview';

import { useEffect, useRef, useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { useQueries, useQuery } from '@tanstack/react-query';
import { AlertTriangle, Download, FileText, Layers, Maximize, Minimize, RefreshCw } from 'lucide-react';
import { SaveTaskFile } from './chat/save-to-human-files';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { HtmlPreview } from '@/components/dashboard/html-preview';
import { MarkdownMessage } from './chat/markdown-message';
import { DocumentPreview } from '@/components/dashboard/document-preview';
import { isSlideDocument } from '@/lib/document-preview';
import { apiUrl, requestJson } from '@/lib/api-base';
import { readBounded } from '@/lib/artifact-copies';
import { previewMaxBytes } from '@/lib/preview-limit';
import { ApiError } from '@/lib/api-error';
import type { BoardTask } from '@/hooks/use-task-board';

interface TaskFile {
  artifactId?: string;
  name: string;
  kind?: string;
  version: string;
  sensitive?: boolean;
}

export function fileUrl(task: BoardTask, file?: TaskFile, text = false) {
  const params = new URLSearchParams();
  if (task.teamId) params.set('team', task.teamId);
  if (file) {
    params.set(file.artifactId ? 'artifactId' : 'name', file.artifactId || file.name);
    if (file.version) params.set('version', file.version);
    if (text) params.set('view', 'text');
  }
  const query = params.toString();
  return apiUrl(`/api/agentteams/tasks/${encodeURIComponent(task.runId)}/files${query ? `?${query}` : ''}`);
}

export const isVideoFile = (name: string) => /\.(mp4|webm|mov|m4v)$/i.test(name);

const SQL_WORD = /\b(ALTER|TABLE|ADD|CONSTRAINT|UNIQUE|CREATE|INDEX|ON|SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|JOIN|REFERENCES|DEFAULT|NOT|NULL|PRIMARY|KEY)\b/gi;

function FileSource({ text, sql = false }: { text: string; sql?: boolean }) {
  return <pre className="h-full overflow-auto bg-muted/45 px-3 py-3 font-mono text-xs leading-6 text-foreground">
    {text.split('\n').map((line, index) =>
      <span key={index} className="flex"><span aria-hidden="true" className="mr-3 w-6 shrink-0 select-none text-right tabular-nums text-muted-foreground">{index + 1}</span><span>{sql ? line.split(SQL_WORD).map((part, token) => token % 2 === 1 ? <span className="text-violet-700 dark:text-violet-300" key={token}>{part}</span> : part) : line}</span></span>,
    )}
  </pre>;
}

function formatJson(text: string) {
  try { return JSON.stringify(JSON.parse(text), null, 2); }
  catch { return text; }
}

const previewTabClass = 'border-b-2 border-transparent px-2 py-1.5 text-sm text-muted-foreground data-[state=active]:border-primary data-[state=active]:font-medium data-[state=active]:text-foreground focus-visible:outline-ring';

type PreviewSource = Pick<NodeFile, 'task' | 'file'> | { name: string; url: string; team: string };
type TextPreview = { text: string; truncated: boolean; sensitive?: boolean };

async function teamText(url: string, signal: AbortSignal): Promise<TextPreview> {
  const blob = await readBounded(url, previewMaxBytes(), signal);
  const text = await blob.text();
  if (text.includes('\0')) throw new ApiError('二进制文件', 415, url);
  return { text, truncated: false };
}

export function ArtifactPreviewDialog({ source, onClose }: { source: PreviewSource; onClose: () => void }) {
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent aria-describedby={undefined} className="max-h-[95dvh] overflow-auto p-2 pt-12 sm:max-w-[min(94vw,80rem)]">
      <DialogTitle className="sr-only">{'file' in source ? source.file.name : source.name}</DialogTitle>
      <TaskFilePreview source={source} expanded />
    </DialogContent>
  </Dialog>;
}

function TaskFilePreview({ source, expanded, onExpand }: {
  source: PreviewSource;
  expanded: boolean;
  onExpand?: () => void;
}) {
  const file = 'file' in source ? source.file : { name: source.name, sensitive: false };
  const url = 'task' in source ? fileUrl(source.task, source.file) : source.url;
  const textUrl = 'task' in source ? fileUrl(source.task, source.file, true) : url;
  const team = 'task' in source ? source.task.teamId : source.team;
  const image = /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(file.name);
  const video = isVideoFile(file.name);
  const audio = isAudioName(file.name);
  const document = isSlideDocument(file.name);
  const html = /\.html?$/i.test(file.name);
  const markdown = /\.(md|markdown)$/i.test(file.name);
  const json = /\.json$/i.test(file.name);
  const hasTextPreview = html || markdown || json;
  const [confirmed, setConfirmed] = useState(false);
  const preview = useQuery({
    queryKey: ['task-file-text', textUrl],
    queryFn: ({ signal }) => 'task' in source ? requestJson<TextPreview>(textUrl, signal) : teamText(url, signal),
    enabled: !image && !video && !audio && !document && (!file.sensitive || confirmed),
    retry: false,
  });
  if (!confirmed && (file.sensitive || preview.data?.sensitive)) {
    return <section aria-label="文件预览" className="min-w-0 space-y-2 rounded-xl border border-amber-500/20 bg-amber-500/5 p-4">
      <h3 className="text-sm font-semibold [overflow-wrap:anywhere]">{file.name}</h3>
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <AlertTriangle aria-hidden="true" className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
        可能含有敏感信息，请确认后查看。
      </p>
      <Button size="sm" variant="outline" onClick={() => setConfirmed(true)}>确认查看</Button>
    </section>;
  }
  const canExpand = image || video || document || hasTextPreview && !!preview.data;
  const height = expanded ? 'h-[72dvh]' : 'h-[clamp(16rem,45vh,30rem)]';
  const failed = preview.isError && preview.error instanceof ApiError && preview.error.status === 415;
  const text = preview.data?.text ?? '';
  return <section aria-label="文件预览" className="min-w-0 rounded-xl border border-border/70 bg-card p-3 sm:p-4">
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <FileText aria-hidden="true" className="size-4 shrink-0" />
      <h3 title={file.name} className="min-w-0 flex-1 truncate text-sm font-semibold">{file.name}</h3>
      {canExpand && onExpand && <Button size="sm" variant="outline" aria-expanded={expanded} onClick={onExpand}>
        {expanded ? <Minimize className="size-3.5" /> : <Maximize className="size-3.5" />}{expanded ? '还原预览' : '放大预览'}
      </Button>}
      <Button asChild size="sm" variant="outline"><a href={url} download={file.name}><Download className="size-3.5" />下载</a></Button>
    </div>
    <div className="mb-3"><SaveTaskFile filename={file.name} url={url} team={team} /></div>
    {document ? <div className={`${height} overflow-hidden rounded-lg border border-border/70`}><DocumentPreview filename={file.name} url={url} /></div>
      : image ? <div className={`${height} flex items-center justify-center rounded-lg bg-muted/45 p-3`}>
        <img src={url} alt={file.name} className="max-h-full max-w-full object-contain" /></div>
      : video ? <video controls preload="metadata" className={`${height} w-full rounded-lg bg-black object-contain`} src={url} />
      : audio ? <AudioPreview name={file.name} src={url} />
      : preview.isPending ? <p role="status" className="p-3 text-sm text-muted-foreground">正在加载预览…</p>
      : failed ? <p className="p-3 text-sm text-muted-foreground">此文件可下载查看。</p>
      : preview.isError ? <p role="alert" className="p-3 text-sm text-muted-foreground">预览加载失败。<Button size="sm" variant="ghost" onClick={() => void preview.refetch()}>重试</Button></p>
      : hasTextPreview ? <Tabs.Root defaultValue="preview" activationMode="manual">
        <Tabs.List aria-label="文件查看方式" className="mb-2 flex gap-3 border-b border-border">
          <Tabs.Trigger value="preview" className={previewTabClass}>预览</Tabs.Trigger>
          <Tabs.Trigger value="source" className={previewTabClass}>源码</Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content value="preview" className={`${height} overflow-auto rounded-lg border border-border/70`}>
          {html ? <HtmlPreview html={text} title={file.name} interactive={false} className="h-full w-full bg-white" />
            : markdown ? <div className="p-4"><MarkdownMessage content={text} formattedContent={undefined} /></div>
            : <FileSource text={formatJson(text)} />}
        </Tabs.Content>
        <Tabs.Content value="source" className={`${height} overflow-hidden rounded-lg`}><FileSource text={text} /></Tabs.Content>
      </Tabs.Root> : <div className={`${height} overflow-hidden rounded-lg`}><FileSource text={text} sql={/\.sql$/i.test(file.name)} /></div>}
    {preview.data?.truncated && <p className="mt-2 text-xs text-muted-foreground">仅预览文件开头，下载可查看完整内容。</p>}
  </section>;
}

export function useNodeFiles(sources: BoardTask[], mode: 'browse' | 'discover' | 'cache' | 'live' = 'browse') {
  const queries = useQueries({
    queries: sources.map(node => {
      const url = fileUrl(node);
      return {
        queryKey: ['task-node-files', url],
        queryFn: async ({ signal }: { signal: AbortSignal }) => {
          try {
            return await requestJson<{ taskId: string; files: TaskFile[] | null }>(url, signal);
          } catch (error) {
            if (node.status === 'pending' && error instanceof ApiError && error.status === 404) {
              return { taskId: node.runId, files: [] };
            }
            throw error;
          }
        },
        staleTime: 15000,
        enabled: mode !== 'cache',
        refetchInterval: mode === 'live' && ['assigned', 'in_progress', 'revision'].includes(node.status) ? 2000
          : mode === 'discover' && ['assigned', 'in_progress', 'submitted', 'revision'].includes(node.status) ? 10000 : (false as const),
        retry: false,
      };
    }),
  });
  // A fast submission can land between polls. Read the final catalog once
  // before stopping discovery, without changing the ordinary files tab.
  const previous = useRef(new Map<string, BoardTask['status']>());
  useEffect(() => {
    const next = new Map<string, BoardTask['status']>();
    if (mode === 'discover' || mode === 'live') {
      sources.forEach((node, index) => {
        const key = fileUrl(node);
        const before = previous.current.get(key);
        next.set(key, node.status);
        if (before && before !== node.status && ['submitted', 'completed'].includes(node.status)) {
          void queries[index].refetch({ cancelRefetch: false });
        }
      });
    }
    previous.current = next;
  }, [mode, sources, queries]);
  const files = sources.flatMap((node, index) => (queries[index].data?.files ?? [])
    .filter(file => file.kind !== 'input')
    .map(file => ({ task: node, file, key: JSON.stringify([node.runId, file.name, file.artifactId, file.version]) })));
  return { queries, files };
}

export type NodeFile = ReturnType<typeof useNodeFiles>['files'][number];

export function TaskNodeArtifacts({ task, nodes, scope, onScope, compact = false }: {
  compact?: boolean;
  task: BoardTask;
  nodes: BoardTask[];
  scope: string | null;
  onScope: (_id: string | null) => void;
}) {
  const [selectedFileKey, setSelectedFileKey] = useState<string | null>(null);
  const [expandedFileKey, setExpandedFileKey] = useState<string | null>(null);
  const sources = scope ? nodes.filter(node => node.runId === scope) : nodes;
  const { queries, files } = useNodeFiles(sources);
  const selected = files.find(entry => entry.key === selectedFileKey) ?? (compact ? undefined : files[0]);
  const expanded = !compact && !!selected && expandedFileKey === selected.key;
  const isLoading = queries.some(query => query.isPending);
  const failed = queries.filter(query => query.isError);
  return <div className={compact ? 'flex h-full min-h-0 flex-col' : `grid min-w-0 items-stretch gap-3 ${expanded ? '' : 'lg:grid-cols-[minmax(0,2fr)_minmax(0,3.2fr)]'}`}>
    <section aria-label="节点产物" hidden={expanded} className={compact ? 'flex min-h-0 flex-1 flex-col px-3 py-2' : 'min-w-0 rounded-xl border border-border/70 bg-card p-3 sm:p-4'}>
      {!compact && <h2 className="mb-3 text-sm font-semibold">节点产物</h2>}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Select value={scope ? `task:${scope}` : 'all'} onValueChange={value => onScope(value === 'all' ? null : value.slice(5))}>
          <SelectTrigger aria-label="产物所属节点" className="min-w-0 max-w-full flex-1"><Layers aria-hidden="true" className="size-4 shrink-0" /><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">全部节点</SelectItem>{nodes.map(node => <SelectItem key={node.runId} value={`task:${node.runId}`}>{node.runId === task.runId ? '当前任务' : node.title}</SelectItem>)}</SelectContent>
        </Select>
        {!isLoading && <span className="text-xs tabular-nums text-muted-foreground">{files.length} 个文件</span>}
        {compact && <Button size="icon" variant="ghost" className="size-7" aria-label="刷新产物" disabled={queries.some(query => query.isFetching)}
          onClick={() => queries.forEach(query => void query.refetch())}><RefreshCw className="size-3.5" /></Button>}
        {!compact && scope !== null && nodes.length > 1 && <Button size="sm" variant="ghost" className="h-8 text-status-done" onClick={() => onScope(null)}>查看全部</Button>}
      </div>
      {isLoading && <p role="status" className="py-2 text-sm text-muted-foreground">正在加载产物…</p>}
      {!!failed.length && <p role="alert" className="py-2 text-sm text-muted-foreground">产物暂时无法读取。<Button size="sm" variant="ghost" onClick={() => failed.forEach(query => void query.refetch())}>重试</Button></p>}
      {!isLoading && !files.length && !failed.length && <p className="py-2 text-sm text-muted-foreground">暂无产物</p>}
      <ul className={compact ? 'min-h-0 flex-1 overflow-y-auto' : 'max-h-72 overflow-auto'}>
        {files.map(entry => <li key={entry.key} className="border-b border-border/60 last:border-0">
          <button type="button" aria-pressed={entry.key === selected?.key} title={entry.file.name}
            className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm leading-5 hover:bg-muted focus-visible:outline-ring aria-pressed:bg-[var(--action-primary)]/12 dark:aria-pressed:bg-[var(--action-primary)]/15"
            onClick={() => setSelectedFileKey(entry.key)}>
            {entry.file.sensitive
              ? <AlertTriangle aria-label="可能含有敏感信息" className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
              : <FileText aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />}
            <span className="min-w-0 flex-1">
              <span className={compact ? 'line-clamp-2 break-all text-sm' : 'block truncate'}>{entry.file.name}</span>
              {compact && scope === null && <span className="mt-0.5 block truncate text-xs text-muted-foreground">{entry.task.title}</span>}
            </span>
            {!compact && scope === null && <span className="max-w-24 truncate text-xs text-muted-foreground">{entry.task.title}</span>}
          </button>
        </li>)}
      </ul>
    </section>
    {compact ? selected && <ArtifactPreviewDialog key={selected.key} source={selected} onClose={() => setSelectedFileKey(null)} />
      : selected ? <TaskFilePreview key={selected.key} source={selected} expanded={expanded}
      onExpand={() => setExpandedFileKey(expanded ? null : selected.key)} />
      : <section aria-label="文件预览" className="flex min-h-40 items-center justify-center rounded-xl border border-border/70 bg-card p-4 text-sm text-muted-foreground">选择文件后可在此预览</section>}
  </div>;
}
