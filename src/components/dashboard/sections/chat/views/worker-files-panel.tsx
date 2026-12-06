'use client';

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
  FolderOpen,
  Download,
} from 'lucide-react';
import { MarkdownMessage } from '../markdown-message';
import { MermaidRenderer } from '../mermaid-renderer';
import { HtmlPreview } from '@/components/dashboard/html-preview';
import { DocumentPreview } from '@/components/dashboard/document-preview';
import { isSlideDocument } from '@/lib/document-preview';

// Shared sensitive-filter definition (same as the knowledge base v2 server side, see lib/sensitive-files)
import { SENSITIVE_PATTERNS } from '@/lib/sensitive-files';
import { $t, getLocale } from '@/lib/i18n';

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

export function FilesBrowserPanel({ scope, readOnly = false }: { scope: CollaborationFileScope | { worker: string }; readOnly?: boolean }) {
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
  const title = worker ? $t('components.dashboard.sections.chat.views.worker-files-panel.FilesBrowserPanel.1') : team ? $t('components.dashboard.sections.chat.views.worker-files-panel.FilesBrowserPanel.2') : $t('components.dashboard.sections.chat.views.worker-files-panel.FilesBrowserPanel.3');
  const root = worker ?? collaboration.data?.root;
  const objects = worker ? workerQuery.data : collaboration.data?.objects;
  const safeObjects = objects?.filter((obj) => isSafe(obj.key)) ?? [];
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
    <div className="flex h-full flex-col gap-3">
      {/* Toolbar */}
      <div className="flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {currentPrefix ? (
            <>
              <Button variant="ghost" size="sm" className="h-7 px-2 shrink-0" onClick={navigateUp} title={$t('components.dashboard.sections.chat.views.worker-files-panel.FilesBrowserPanel.4')}>
                <ArrowLeft className="h-3.5 w-3.5" />
              </Button>
              <FolderOpen className="h-4 w-4 text-emerald-500 shrink-0" />
              <span className="text-xs font-mono truncate" title={`/${currentPrefix}`}>/ {currentPrefix}</span>
            </>
          ) : (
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
              {$t('components.dashboard.sections.chat.views.worker-files-panel.FilesBrowserPanel.5', lastSyncTime.toLocaleTimeString(getLocale()))}
            </span>
          )}
          {!readOnly && (team || worker) && userLevel >= 3 && <>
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
            title={$t('components.dashboard.sections.chat.views.worker-files-panel.FilesBrowserPanel.6')}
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
            aria-label={$t('components.dashboard.sections.chat.views.worker-files-panel.FilesBrowserPanel.7')}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div className="flex-1 min-h-0 flex flex-col gap-3">
        {/* File list */}
        <Card className="flex flex-col min-h-0" style={{ flex: `0 0 ${selectedKey && isSlideDocument(selectedKey) ? '25%' : '45%'}` }}>
          <CardHeader className="py-2 px-3 shrink-0">
            <CardTitle className="text-sm flex items-center gap-2">
              <Folder className="h-4 w-4" />
              {$t('components.dashboard.sections.chat.views.worker-files-panel.FilesBrowserPanel.8')}
            </CardTitle>
          </CardHeader>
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
                  {error instanceof Error ? error.message : $t('components.dashboard.sections.chat.views.worker-files-panel.FilesBrowserPanel.9')}
                </div>
              ) : dirs.length === 0 && files.length === 0 ? (
                <div className="p-6 text-center text-sm text-muted-foreground">
                  <Folder className="h-8 w-8 mx-auto mb-2 opacity-50" />
                  <p>{$t('components.dashboard.sections.chat.views.worker-files-panel.FilesBrowserPanel.10')}</p>
                </div>
              ) : (
                <div className="py-1">
                  {/* Directories first */}
                  {dirs.map((obj) => (
                    <button
                      key={obj.key}
                      onClick={() => navigateInto(obj.key)}
                      className="w-full flex items-center gap-3 px-3 py-2 text-sm hover:bg-accent transition-colors"
                    >
                      <Folder className="h-4 w-4 text-blue-500 shrink-0" />
                      <span className="flex-1 text-left truncate font-mono text-xs">
                        {dirName(obj.key)}/
                      </span>
                    </button>
                  ))}
                  {/* Then files */}
                  {files.map((obj) => (
                    <div
                      key={obj.key}
                      className={`w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-accent transition-colors group ${
                        selectedKey === obj.key ? 'bg-accent border-l-2 border-primary' : ''
                      }`}
                    >
                      <button
                        onClick={() => setSelectedKey(obj.key)}
                        className="flex items-center gap-3 flex-1 min-w-0"
                      >
                        {getFileIcon(obj.key)}
                        <span className="flex-1 text-left truncate font-mono text-xs">
                          {obj.key.split('/').pop() || obj.key}
                        </span>
                        <span className="text-xs text-muted-foreground shrink-0">
                          {formatSize(obj.size)}
                        </span>
                      </button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="shrink-0 opacity-0 group-hover:opacity-100 h-6 w-6 p-1"
                        asChild
                      >
                        <a
                          href={downloadUrl(obj.key)}
                          download
                          title={$t('components.dashboard.sections.chat.views.worker-files-panel.FilesBrowserPanel.11')}
                          aria-label={$t('components.dashboard.sections.chat.views.worker-files-panel.FilesBrowserPanel.12', obj.key.split('/').pop() || obj.key)}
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
        <Card className="flex flex-col flex-1 min-h-0">
          <CardHeader className="py-2 px-3 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-sm flex items-center gap-2 min-w-0">
                <FileText className="h-4 w-4 shrink-0" />
                <span className="truncate">{selectedKey ? selectedKey.split('/').pop() : $t('components.dashboard.sections.chat.views.worker-files-panel.FilesBrowserPanel.13')}</span>
              </CardTitle>
              {selectedKey && (
                <Button variant="ghost" size="sm" className="h-6 shrink-0 px-2 text-xs" asChild>
                  <a
                    href={downloadUrl(selectedKey)}
                    download
                    title={$t('components.dashboard.sections.chat.views.worker-files-panel.FilesBrowserPanel.14', selectedKey.split('/').pop() || selectedKey)}
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    {$t('components.dashboard.sections.chat.views.worker-files-panel.FilesBrowserPanel.15')}
                  </a>
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="flex-1 min-h-0 p-0 overflow-hidden">
            {selectedKey ? (
              <FilePreview key={selectedKey} url={downloadUrl(selectedKey)} objectKey={selectedKey} />
            ) : (
              <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
                <div className="text-center">
                  <FileIcon className="h-12 w-12 mx-auto mb-2 opacity-30" />
                  <p>{$t('components.dashboard.sections.chat.views.worker-files-panel.FilesBrowserPanel.16')}</p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function FilePreview({ url, objectKey }: { url: string; objectKey: string }) {
  const [expanded, setExpanded] = useState(false);
  const ext = objectKey.split('.').pop()?.toLowerCase();
  const isTextFile = ['md', 'markdown', 'txt', 'json', 'yaml', 'yml', 'toml', 'xml', 'html', 'htm', 'js', 'ts', 'jsx', 'tsx', 'py', 'sh', 'bash', 'log', 'csv', 'mermaid', 'mmd', 'mm'].includes(ext || '');
  const isImage = ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext || '');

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
          {expanded ? $t('components.dashboard.sections.chat.views.worker-files-panel.FilePreview.1') : $t('components.dashboard.sections.chat.views.worker-files-panel.FilePreview.2')}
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
          {$t('components.dashboard.sections.chat.views.worker-files-panel.FilePreview.3')}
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
        {$t('components.dashboard.sections.chat.views.worker-files-panel.TextViewer.1', error)}
      </div>
    );
  }

  if (!content) {
    return <div className="p-4 text-sm text-muted-foreground">{$t('components.dashboard.sections.chat.views.worker-files-panel.TextViewer.2')}</div>;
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
