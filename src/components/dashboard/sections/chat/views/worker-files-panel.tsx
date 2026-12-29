'use client';
import { AudioPreview, isAudioName } from '@/components/dashboard/sections/files/audio-preview';

import { useQueryClient } from '@tanstack/react-query';
import { changeTeamFile, editablePath, type TeamAction } from '@/lib/team-file-actions';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { FolderPlus, MoreHorizontal } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useCollaborationFiles, useUploadCollaborationFile } from '@/hooks/use-collaboration-files';
import { collaborationFilesUrl, type CollaborationFileScope } from '@/lib/collaboration-files';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useUploadWorkerFile, useWorkerFiles } from '@/hooks/use-agentteams-storage';
import { agentteamsApi } from '@/lib/agentteams-api';
import {
  File as FileIcon,
  Folder,
  RefreshCw,
  AlertCircle,
  Image as ImageIcon,
  FileText,
  Code,
  Maximize2,
  Minimize2,
  ArrowLeft,
  Upload,
  X,
  FolderOpen,
  Download,
} from 'lucide-react';
import { MarkdownMessage } from '../markdown-message';
import { SaveTaskFile } from '../save-to-human-files';
import { MermaidRenderer } from '../mermaid-renderer';
import { HtmlPreview } from '@/components/dashboard/html-preview';
import { FileThumbnail, FileVideo, isVideoName } from '../../files/file-thumbnail';
import { DocumentPreview } from '@/components/dashboard/document-preview';
import { isSlideDocument } from '@/lib/document-preview';

// 敏感过滤共享定义（知识库 v2 server 侧同款，见 lib/sensitive-files）
import { SENSITIVE_PATTERNS } from '@/lib/sensitive-files';

function isSafe(key: string): boolean {
  return !SENSITIVE_PATTERNS.some((p) => p.test(key));
}

function getFileIcon(key: string) {
  const ext = key.split('.').pop()?.toLowerCase();
  if (['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext || '')) return <ImageIcon className="h-4 w-4 text-blue-500" />;
  if (['md', 'markdown', 'txt'].includes(ext || '')) return <FileText className="h-4 w-4 text-green-500" />;
  if (['json', 'yaml', 'yml', 'toml', 'xml'].includes(ext || '')) return <Code className="h-4 w-4 text-yellow-500" />;
  if (['mermaid', 'mmd', 'mm'].includes(ext || '')) return <Code className="h-4 w-4 text-purple-500" />;
  return <FileIcon className="h-4 w-4 text-muted-foreground" />;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function dirName(prefixKey: string): string {
  const trimmed = prefixKey.endsWith('/') ? prefixKey.slice(0, -1) : prefixKey;
  return trimmed.split('/').pop() || trimmed;
}

export function computeNextPrefix(currentPrefix: string, prefixKey: string): string {
  const basePrefix = currentPrefix ? `${currentPrefix}` : '';
  const subName = prefixKey.endsWith('/') ? prefixKey.slice(0, -1) : prefixKey;
  const rel = basePrefix ? subName.slice(basePrefix.length) : subName;
  const cleanRel = rel.endsWith('/') ? rel.slice(0, -1) : rel;
  if (!cleanRel || cleanRel.includes('//')) {
    return basePrefix;
  }
  return basePrefix ? `${basePrefix}${cleanRel}/` : `${cleanRel}/`;
}

export function FilesBrowserPanel({ filter = "", scope, manageTeam = false, readOnly = false, compact = false }: { filter?:string; scope: CollaborationFileScope | { worker: string }; manageTeam?: boolean; readOnly?: boolean; compact?: boolean }) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [lastSyncTime, setLastSyncTime] = useState<Date | null>(null);
  const [currentPrefix, setCurrentPrefix] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const userLevel = useAgentTeamsStore(state => state.userLevel);
  const worker = 'worker' in scope ? scope.worker : undefined;
  const workerQuery = useWorkerFiles(worker ?? '', currentPrefix);
  const collaboration = useCollaborationFiles('worker' in scope ? undefined : scope, currentPrefix);
  const { isLoading, error, refetch } = worker ? workerQuery : collaboration;
  const teamUpload = useUploadCollaborationFile();
  const workerUpload = useUploadWorkerFile();
  const team = 'team' in scope ? scope.team : undefined;
  const client = useQueryClient();
  const canManage = manageTeam && team && !readOnly && userLevel >= 3 && editablePath(currentPrefix);
  const [op, setOp] = useState<{action:TeamAction; key:string; file?:File} | null>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  function start(action: TeamAction, key: string, file?: File) {
    setInput(action === '复制' ? currentPrefix : '');
    setFailure('');
    setOp({ action, key, file });
  }
  async function submit() {
    if (!op || !canManage || !team || busy) return;
    setBusy(true);
    setFailure('');
    try {
      const path = op.action === '新建文件夹' ? currentPrefix + input.trim()
        : op.file ? currentPrefix + op.file.name : input;
      await changeTeamFile(team, op.action, op.key, path, op.file);
      if (op.action === '移动' || op.action === '删除') setSelectedKey(null);
      setOp(null);
    } catch (err) {
      setFailure(err instanceof Error ? err.message : '操作失败，请刷新重试');
    } finally {
      setBusy(false);
      void client.invalidateQueries({queryKey:['collaboration-files', {team}]});
    }
  }
  function menu(key: string) {
    if (!canManage || !editablePath(key)) return null;
    return <DropdownMenu>
      <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" aria-label={'管理 ' + key}><MoreHorizontal /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {(['复制','移动','删除'] as const).map(action =>
          <DropdownMenuItem key={action} className={action === '删除' ? 'text-destructive' : ''} onSelect={() => start(action,key)}>{action}</DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>;
  }
  const title = worker ? 'Agent 存储' : team ? '团队共享文件' : '任务文件';
  const root = worker ?? collaboration.data?.root;
  const objects = worker ? workerQuery.data : collaboration.data?.objects;
  const safeObjects = objects?.filter((obj) => !(team && !obj.isPrefix && !obj.size && /(^|\/)\.(agentteams-)?keep$/.test(obj.key)) && isSafe(obj.key) && obj.key.toLowerCase().includes(filter.trim().toLowerCase())) ?? [];
  const dirs = safeObjects.filter((o) => o.isPrefix);
  const files = safeObjects.filter((o) => !o.isPrefix);

  const handleRefresh = async () => {
    await refetch();
    setLastSyncTime(new Date());
  };

  const navigateInto = (prefixKey: string) => {
    setCurrentPrefix(computeNextPrefix(currentPrefix, prefixKey));
    setSelectedKey(null);
  };

  const navigateUp = () => {
    const trimmed = currentPrefix.endsWith('/') ? currentPrefix.slice(0, -1) : currentPrefix;
    const parts = trimmed.split('/');
    parts.pop();
    setCurrentPrefix(parts.length > 0 ? `${parts.join('/')}/` : '');
    setSelectedKey(null);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (manageTeam) {
      if (canManage) start('上传',file.name,file);
      e.target.value = '';
      return;
    }
    try {
      if (worker) await workerUpload.mutateAsync({ workerName: worker, file, prefix: currentPrefix });
      else if (team) await teamUpload.mutateAsync({ team, file, prefix: currentPrefix });
      setLastSyncTime(new Date());
    } catch {
      // error handled by mutation state
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const downloadUrl = useCallback((key: string) => 'worker' in scope
    ? agentteamsApi.downloadWorkerFileUrl(scope.worker, key)
    : collaborationFilesUrl(scope, { key }), [scope]);

  return (
    <div className={`flex h-full flex-col ${compact ? 'gap-1 px-2 pt-1' : 'gap-3'}`}>
      {/* Toolbar */}
      <div className="flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {currentPrefix ? (
            <>
              <Button variant="ghost" size="sm" className="h-7 px-2 shrink-0" onClick={navigateUp} title="返回上级">
                <ArrowLeft className="h-3.5 w-3.5" />
              </Button>
              <FolderOpen className="h-4 w-4 text-emerald-500 shrink-0" />
              <span className="text-xs font-mono truncate" title={`/${currentPrefix}`}>/ {currentPrefix}</span>
            </>
          ) : !compact && (
            <>
              <Folder className="h-5 w-5 text-emerald-500 shrink-0" />
              <Badge variant="secondary" className="text-xs shrink-0">{title}</Badge>
              <span className="text-xs font-mono text-muted-foreground truncate" title={root}>{root}</span>
            </>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {lastSyncTime && (
            <span className="text-xs text-muted-foreground hidden sm:inline">
              同步于 {lastSyncTime.toLocaleTimeString('zh-CN')}
            </span>
          )}
          {canManage && <Button size="icon" variant="ghost" title="新建文件夹" onClick={() => start('新建文件夹',currentPrefix)}><FolderPlus /></Button>}
          {canManage && op && <Dialog open onOpenChange={open => { if (!open && !busy) setOp(null); }}>
            <DialogContent>
              <DialogTitle>{op.action}</DialogTitle>
              <DialogDescription className="break-all">{op.key || '团队文件'}{op.action === '删除' && ' 将从团队共享目录永久删除，无法撤销。'}</DialogDescription>
              <form onSubmit={e => { e.preventDefault(); void submit(); }} className="space-y-4">
                {op.action !== '删除' && op.action !== '上传' && <Input autoFocus disabled={busy} required={op.action === '新建文件夹'}
                  aria-label={op.action === '新建文件夹' ? '文件夹名称' : '目标目录'}
                  placeholder={op.action === '新建文件夹' ? '文件夹名称' : '目标目录，留空表示根目录'}
                  value={input} onChange={e => setInput(e.target.value)} />}
                {failure && <p role="alert" className="text-sm text-destructive">{failure}</p>}
                <DialogFooter>
                  <Button type="button" variant="ghost" disabled={busy} onClick={() => setOp(null)}>取消</Button>
                  <Button variant={op.action === '删除' ? 'destructive' : 'default'} disabled={busy} type="submit">{busy ? '处理中…' : '确认' + op.action}</Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>}
          {(manageTeam ? canManage : !readOnly && (team || worker) && userLevel >= 3) && <>
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            onChange={handleFileUpload}
          />
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => fileInputRef.current?.click()}
            disabled={teamUpload.isPending || workerUpload.isPending}
            title="上传文件"
          >
            <Upload className="h-3.5 w-3.5" />
          </Button>
          </>}
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={handleRefresh}
            disabled={isLoading}
            aria-label="刷新文件列表"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div className="flex-1 min-h-0 flex flex-col gap-3">
        {/* File list */}
        <Card className={`flex min-h-0 flex-col ${compact ? 'gap-0 rounded-none border-0 py-0 shadow-none' : ''}`} style={{ flex: compact && !selectedKey ? '1 1 0' : `0 0 ${selectedKey && isSlideDocument(selectedKey) ? '25%' : '45%'}` }}>
          {!compact && <CardHeader className="py-2 px-3 shrink-0">
            <CardTitle className="text-sm flex items-center gap-2">
              <Folder className="h-4 w-4" />
              文件列表
            </CardTitle>
          </CardHeader>}
          <CardContent className="flex-1 min-h-0 p-0 overflow-hidden">
            <ScrollArea className="h-full">
              {isLoading ? (
                <div className="p-3 space-y-2">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Skeleton key={i} className="h-8 w-full" />
                  ))}
                </div>
              ) : error ? (
                <div className="p-4 text-center text-sm text-red-500 flex items-center justify-center gap-2">
                  <AlertCircle className="h-4 w-4" />
                  {error instanceof Error ? error.message : '加载失败'}
                </div>
              ) : dirs.length === 0 && files.length === 0 ? (
                <div className="p-6 text-center text-sm text-muted-foreground">
                  <Folder className="h-8 w-8 mx-auto mb-2 opacity-50" />
                  <p>该目录为空</p>
                </div>
              ) : (
                <div className="py-1">
                  {/* Directories first */}
                  {dirs.map((obj) => (
                    <div key={obj.key} className="flex items-center">
                    <button
                      onClick={() => navigateInto(obj.key)}
                      className="min-w-0 flex-1 flex items-center gap-3 px-3 py-2 text-sm hover:bg-accent transition-colors"
                    >
                      <span className="grid size-11 shrink-0 place-items-center"><Folder className="size-5 text-blue-500" /></span>
                      <span className="flex-1 text-left truncate text-sm">
                        {dirName(obj.key)}/
                      </span>
                    </button>
                    {menu(obj.key)}
                    </div>
                  ))}
                  {/* Then files */}
                  {files.map((obj) => (
                    <div
                      key={obj.key}
                      className={`w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-accent transition-colors group ${
                        selectedKey === obj.key ? 'bg-accent ring-1 ring-inset ring-primary' : ''
                      }`}
                    >
                      <button
                        onClick={() => setSelectedKey(obj.key)}
                        className="flex items-center gap-3 flex-1 min-w-0"
                      >
                        <span className="grid size-11 shrink-0 place-items-center"><FileThumbnail url={downloadUrl(obj.key)} name={obj.key} path={obj.key} size={obj.size}>{getFileIcon(obj.key)}</FileThumbnail></span>
                        <span className="flex-1 text-left truncate text-sm">
                          {obj.key.split('/').pop() || obj.key}
                        </span>
                        <span className="text-xs text-muted-foreground shrink-0">
                          {formatSize(obj.size)}
                        </span>
                      </button>
                      {menu(obj.key)}
                      <Button
                        variant="ghost"
                        size="sm"
                        className="shrink-0 opacity-0 group-hover:opacity-100 h-6 w-6 p-1"
                        asChild
                      >
                        <a
                          href={downloadUrl(obj.key)}
                          download
                          title="下载文件"
                          aria-label={`下载文件 ${obj.key.split('/').pop() || obj.key}`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Download className="h-3.5 w-3.5" />
                        </a>
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </ScrollArea>
          </CardContent>
        </Card>

        {/* File preview */}
        {(!compact || selectedKey) && <Card className="flex flex-col flex-1 min-h-0">
          <CardHeader className="py-2 px-3 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-sm flex items-center gap-2 min-w-0">
                <FileText className="h-4 w-4 shrink-0" />
                <span className="truncate">{selectedKey ? selectedKey.split('/').pop() : '预览'}</span>
              </CardTitle>
              {selectedKey && (
                <Button variant="ghost" size="sm" className="h-6 shrink-0 px-2 text-xs" asChild>
                  <a
                    href={downloadUrl(selectedKey)}
                    download
                    title={`下载 ${selectedKey.split('/').pop() || selectedKey}`}
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    下载
                  </a>
                </Button>
              )}
              {compact && selectedKey && <Button size="icon" variant="ghost" aria-label="关闭预览" onClick={()=>setSelectedKey(null)}><X className="size-4"/></Button>}
            </div>
            {selectedKey && !worker && (!team || selectedKey.startsWith('tasks/')) && (
              <SaveTaskFile filename={selectedKey.split('/').pop() || selectedKey} url={downloadUrl(selectedKey)} team={team} />
            )}
          </CardHeader>
          <CardContent className="flex-1 min-h-0 p-0 overflow-hidden">
            {selectedKey ? (
              <FilePreview key={selectedKey} url={downloadUrl(selectedKey)} objectKey={selectedKey} />
            ) : (
              <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
                <div className="text-center">
                  <FileIcon className="h-12 w-12 mx-auto mb-2 opacity-30" />
                  <p>选择文件查看预览</p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>}
      </div>
    </div>
  );
}

export function FilePreview({ url, objectKey }: { url: string; objectKey: string }) {
  const [expanded, setExpanded] = useState(false);
  const ext = objectKey.split('.').pop()?.toLowerCase();
  const isTextFile = ['md', 'markdown', 'txt', 'json', 'yaml', 'yml', 'toml', 'xml', 'html', 'htm', 'js', 'ts', 'jsx', 'tsx', 'py', 'sh', 'bash', 'log', 'csv', 'mermaid', 'mmd', 'mm'].includes(ext || '');
  const isImage = ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext || '');

  if (isAudioName(objectKey)) return <AudioPreview name={objectKey.split('/').pop() || objectKey} src={url} />;
  if (isVideoName(objectKey)) return <FileVideo file={{url, key:objectKey, name:objectKey.split('/').pop() || objectKey}} />;
  if (isSlideDocument(objectKey)) {
    return <DocumentPreview url={url} filename={objectKey.split('/').pop() || objectKey} />;
  }

  if (isImage) {
    return (
      <div className="p-4">
        <img
          src={url}
          alt={objectKey}
          className={`max-w-full rounded border ${expanded ? 'max-h-none' : 'max-h-[400px] object-contain'}`}
        />
        <Button
          variant="ghost"
          size="sm"
          className="mt-2 text-xs"
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <Minimize2 className="h-3 w-3 mr-1" /> : <Maximize2 className="h-3 w-3 mr-1" />}
          {expanded ? '缩小' : '放大'}
        </Button>
      </div>
    );
  }

  if (ext === 'svg') {
    return (
      <iframe
        src={url}
        sandbox=""
        referrerPolicy="no-referrer"
        className="w-full h-[400px] border rounded"
        title={objectKey}
      />
    );
  }

  if (!isTextFile) {
    return (
      <div className="p-4">
        <a
          href={url}
          download
          className="inline-flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm hover:bg-primary/90"
        >
          <FileIcon className="h-4 w-4" />
          下载文件
        </a>
      </div>
    );
  }

  return <TextViewer url={url} objectKey={objectKey} ext={ext} />;
}

function TextViewer({ url, objectKey, ext }: { url: string; objectKey: string; ext?: string }) {
  const [content, setContent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then((text) => {
        if (!cancelled) {
          setContent(text);
          setError(null);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : String(e));
          setContent(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [url]);

  if (error) {
    return (
      <div className="p-4 text-sm text-red-500 flex items-center gap-2">
        <AlertCircle className="h-4 w-4" />
        加载失败: {error}
      </div>
    );
  }

  if (!content) {
    return <div className="p-4 text-sm text-muted-foreground">加载中...</div>;
  }

  if (ext === 'html' || ext === 'htm') {
    return (
      <div className="p-2">
        <HtmlPreview
          html={content}
          title={objectKey}
          baseHref={url}
          className="h-[560px] min-h-[320px] w-full rounded-md border bg-white"
        />
      </div>
    );
  }

  if (ext === 'md' || ext === 'markdown') {    return (
      <div className="p-4 overflow-auto max-h-[500px]">
        <MarkdownMessage content={content} formattedContent={undefined} />
      </div>
    );
  }

  if (ext === 'mermaid' || ext === 'mmd' || ext === 'mm') {
    return (
      <div className="p-4 overflow-auto max-h-[500px]">
        <MermaidRenderer content={content} />
      </div>
    );
  }

  if (ext === 'json') {
    let jsonContent: string;
    try {
      const parsed = JSON.parse(content);
      jsonContent = JSON.stringify(parsed, null, 2);
    } catch {
      jsonContent = content;
    }
    return <pre className="p-4 text-xs font-mono overflow-auto max-h-[500px] bg-muted rounded">{jsonContent}</pre>;
  }

  return (
    <pre className="p-4 text-xs font-mono overflow-auto max-h-[500px] bg-muted rounded whitespace-pre-wrap">
      {content}
    </pre>
  );
}
