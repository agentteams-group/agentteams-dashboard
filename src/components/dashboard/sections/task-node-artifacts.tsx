'use client';

import { useState } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { Download, FileText, Layers } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DocumentPreview } from '@/components/dashboard/document-preview';
import { isSlideDocument } from '@/lib/document-preview';
import { apiUrl, requestJson } from '@/lib/api-base';
import { ApiError } from '@/lib/api-error';
import type { BoardTask } from '@/hooks/use-task-board';

interface TaskFile {
  artifactId?: string;
  name: string;
  kind?: string;
  version: string;
}

function fileUrl(task: BoardTask, file?: TaskFile, text = false) {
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

const SQL_WORD = /\b(ALTER|TABLE|ADD|CONSTRAINT|UNIQUE|CREATE|INDEX|ON|SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|JOIN|REFERENCES|DEFAULT|NOT|NULL|PRIMARY|KEY)\b/gi;

function TaskFilePreview({ file, task }: { file: TaskFile; task: BoardTask }) {
  const url = fileUrl(task, file);
  const textUrl = fileUrl(task, file, true);
  const image = /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(file.name);
  const document = isSlideDocument(file.name);
  const sql = /\.sql$/i.test(file.name);
  const preview = useQuery({
    queryKey: ['task-file-text', textUrl],
    queryFn: ({ signal }) => requestJson<{ text: string; truncated: boolean }>(textUrl, signal),
    enabled: !image && !document,
    retry: false,
  });
  return <section aria-label="文件预览" className="min-w-0 rounded-xl border border-border/70 bg-card p-3 sm:p-4">
    <div className="mb-3 flex items-center gap-2">
      <FileText aria-hidden="true" className="size-4 shrink-0" />
      <h3 title={file.name} className="min-w-0 flex-1 truncate text-sm font-semibold">{file.name}</h3>
      <Button asChild size="sm" variant="outline"><a href={url} download={file.name}><Download className="size-3.5" />下载</a></Button>
    </div>
    {document ? <div className="h-64 overflow-auto rounded-lg"><DocumentPreview filename={file.name} url={url} /></div>
      : image ? <div className="flex min-h-40 items-center justify-center rounded-lg bg-muted/45 p-3">
        <img src={url} alt={file.name} className="max-h-72 max-w-full object-contain" /></div>
      : preview.isPending ? <p role="status" className="p-3 text-sm text-muted-foreground">正在加载预览…</p>
      : preview.isError ? preview.error instanceof ApiError && preview.error.status === 415
        ? <p className="p-3 text-sm text-muted-foreground">此文件可下载查看。</p>
        : <p role="alert" className="p-3 text-sm text-muted-foreground">预览加载失败。<Button size="sm" variant="ghost" onClick={() => void preview.refetch()}>重试</Button></p>
      : <div className="rounded-lg bg-muted/45">
        <pre className="min-h-48 max-h-[26rem] overflow-auto px-3 py-3 font-mono text-xs leading-6 text-foreground">
          {preview.data.text.split('\n').map((line, index) =>
            <span key={index} className="flex"><span aria-hidden="true" className="mr-3 w-6 shrink-0 select-none text-right tabular-nums text-muted-foreground">{index + 1}</span><span>{sql ? line.split(SQL_WORD).map((part, token) => token % 2 === 1 ? <span className="text-violet-700 dark:text-violet-300" key={token}>{part}</span> : part) : line}</span></span>,
          )}
        </pre>
        {preview.data.truncated && <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">仅预览文件开头，下载可查看完整内容。</p>}
      </div>}
  </section>;
}

export function TaskNodeArtifacts({ task, nodes, scope, onScope }: {
  task: BoardTask;
  nodes: BoardTask[];
  scope: string | null;
  onScope: (_id: string | null) => void;
}) {
  const [selectedFileKey, setSelectedFileKey] = useState<string | null>(null);
  const sources = scope ? nodes.filter(node => node.runId === scope) : nodes;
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
        retry: false,
      };
    }),
  });
  const files = sources.flatMap((node, index) => (queries[index].data?.files ?? [])
    .filter(file => file.kind !== 'input')
    .map(file => ({ task: node, file, key: JSON.stringify([node.runId, file.name, file.artifactId, file.version]) })));
  const selected = files.find(entry => entry.key === selectedFileKey) ?? files[0];
  const isLoading = queries.some(query => query.isPending);
  const failed = queries.filter(query => query.isError);
  return <div className="grid min-w-0 items-stretch gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,3.2fr)]">
    <section aria-label="节点产物" className="min-w-0 rounded-xl border border-border/70 bg-card p-3 sm:p-4">
      <h2 className="mb-3 text-sm font-semibold">节点产物</h2>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Select value={scope ? `task:${scope}` : 'all'} onValueChange={value => onScope(value === 'all' ? null : value.slice(5))}>
          <SelectTrigger aria-label="产物所属节点" className="min-w-0 max-w-full flex-1"><Layers aria-hidden="true" className="size-4 shrink-0" /><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">全部节点</SelectItem>{nodes.map(node => <SelectItem key={node.runId} value={`task:${node.runId}`}>{node.runId === task.runId ? '当前任务' : node.title}</SelectItem>)}</SelectContent>
        </Select>
        {!isLoading && <span className="text-xs tabular-nums text-muted-foreground">{files.length} 个文件</span>}
        {scope !== null && nodes.length > 1 && <Button size="sm" variant="ghost" className="h-8 text-status-done" onClick={() => onScope(null)}>查看全部</Button>}
      </div>
      {isLoading && <p role="status" className="py-2 text-sm text-muted-foreground">正在加载产物…</p>}
      {!!failed.length && <p role="alert" className="py-2 text-sm text-muted-foreground">产物暂时无法读取。<Button size="sm" variant="ghost" onClick={() => failed.forEach(query => void query.refetch())}>重试</Button></p>}
      {!isLoading && !files.length && !failed.length && <p className="py-2 text-sm text-muted-foreground">暂无产物</p>}
      <ul className="max-h-72 overflow-auto">
        {files.map(entry => <li key={entry.key} className="border-b border-border/60 last:border-0">
          <button type="button" aria-pressed={entry.key === selected?.key} title={entry.file.name}
            className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm leading-5 hover:bg-muted focus-visible:outline-ring aria-pressed:bg-[#d8ee75]/35 dark:aria-pressed:bg-[#d8ee75]/15"
            onClick={() => setSelectedFileKey(entry.key)}>
            <FileText aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{entry.file.name}</span>
            {scope === null && <span className="max-w-24 truncate text-xs text-muted-foreground">{entry.task.title}</span>}
          </button>
        </li>)}
      </ul>
    </section>
    {selected ? <TaskFilePreview key={selected.key} file={selected.file} task={selected.task} />
      : <section aria-label="文件预览" className="flex min-h-40 items-center justify-center rounded-xl border border-border/70 bg-card p-4 text-sm text-muted-foreground">选择文件后可在此预览</section>}
  </div>;
}
