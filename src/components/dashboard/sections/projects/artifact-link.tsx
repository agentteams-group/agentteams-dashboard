'use client';

import { useState, type MouseEvent as ReactMouseEvent } from 'react';
import { FolderKanban, CircleAlert, Code2, Download, Eye, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { MarkdownMessage } from '@/components/dashboard/sections/chat/markdown-message';
import { HtmlPreview } from '@/components/dashboard/html-preview';
import { DocumentPreview } from '@/components/dashboard/document-preview';
import { isSlideDocument } from '@/lib/document-preview';

// ── 产物预览（9/17 验收第六轮：任务看板产物点按=预览，行为对齐产物 tab）────
// 此前 ArtifactLink 点按=直接下载；装验反馈「加上预览」→ 点按开预览对话框
// （md 走 MarkdownMessage、图片 <img>、文本 <pre>，上限统一走 preview-limit
// 配置，F6.1），下载保留为独立图标按钮 + 对话框底部按钮。独立实现避免跨
// section 耦合（与 artifacts-section 的 ArtifactDownloadButton 同款语义约定）。
import { previewMaxBytes, previewMaxBytesLabel } from '@/lib/preview-limit';
import { ArtifactCommentPanel } from './artifact-comment-panel';
import { $t } from '@/lib/i18n';
const ARTIFACT_PREVIEW_MAX_BYTES = previewMaxBytes();
const ARTIFACT_IMAGE_EXTS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif',
]);
function artifactExt(name: string): string {
  const m = name.toLowerCase().match(/\.([a-z0-9]+)$/);
  return m ? m[1] : '';
}
interface ArtifactPreviewState {
  status: 'loading' | 'ready' | 'binary' | 'error' | 'document';
  text?: string;
  error?: string;
  isImage?: boolean;
  isHtml?: boolean;
}

function SourceView({
  text,
  anchorLine,
  onAnchor,
}: {
  text: string;
  anchorLine: number | null;
  onAnchor: (_line: number | null) => void;
}) {
  return (
    <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed">
      {text.split('\n').map((lineText, i) => {
        const lineNo = i + 1;
        const anchored = anchorLine === lineNo;
        return (
          <span
            key={lineNo}
            className={`flex ${anchored ? 'bg-sky-500/15' : 'hover:bg-accent/40'} rounded cursor-pointer`}
            onClick={() => onAnchor(anchored ? null : lineNo)}
            title={$t('components.dashboard.sections.projects.artifact-link.SourceView.3', anchored ? $t('components.dashboard.sections.projects.artifact-link.SourceView.1') : $t('components.dashboard.sections.projects.artifact-link.SourceView.2'), lineNo)}
          >
            <span className="w-8 shrink-0 select-none text-right pr-2 text-muted-foreground/60">
              {lineNo}
            </span>
            <span className="min-w-0 flex-1">{lineText || ' '}</span>
          </span>
        );
      })}
    </pre>
  );
}

export function ArtifactLink({
  href,
  label,
  roomId,
  assignee,
}: {
  href: string;
  label: string;
  /** 来源房间（F6.2 评论载体）；缺省只读预览。 */
  roomId?: string;
  /** 责任 Agent（F6.3 批量派单默认指派对象）。 */
  assignee?: string;
}) {
  const [downloading, setDownloading] = useState(false);
  const [preview, setPreview] = useState<ArtifactPreviewState | null>(null);
  const [anchorLine, setAnchorLine] = useState<number | null>(null);
  const [anchorCoordinate, setAnchorCoordinate] = useState<{ x: number; y: number } | null>(null);
  const [showSource, setShowSource] = useState(false);
  const openPreview = () => {
    if (isSlideDocument(label)) {
      setPreview({ status: 'document' });
      return;
    }
    setPreview({ status: 'loading' });
    setShowSource(false);
    setAnchorLine(null);
    setAnchorCoordinate(null);
    void (async () => {
      try {
        const res = await fetch(href, { cache: 'no-store' });
        if (!res.ok) {
          // 代理透传 controller JSON 错误体——surface 真实原因。
          let detail = `HTTP ${res.status}`;
          try {
            const body = (await res.json()) as { error?: string; message?: string };
            if (typeof body?.message === 'string' && body.message) detail = body.message;
            else if (typeof body?.error === 'string' && body.error) detail = body.error;
          } catch {
            // non-JSON error body; keep the status
          }
          setPreview({ status: 'error', error: detail });
          return;
        }
        const ctype = res.headers.get('content-type') ?? '';
        if (ctype.startsWith('image/') || ARTIFACT_IMAGE_EXTS.has(artifactExt(label))) {
          setPreview({ status: 'ready', isImage: true });
          return;
        }
        const blob = await res.blob();
        if (blob.size > ARTIFACT_PREVIEW_MAX_BYTES) {
          setPreview({ status: 'binary' });
          return;
        }
        const text = await blob.text();
        if (text.includes('\u0000')) {
          setPreview({ status: 'binary' });
          return;
        }
        const isHtml =
          ctype.includes('text/html') || ['html', 'htm'].includes(artifactExt(label));
        setPreview({ status: 'ready', text, isHtml });
      } catch (err) {
        setPreview({ status: 'error', error: err instanceof Error ? err.message : $t('components.dashboard.sections.projects.artifact-link.openPreview.1') });
      }
    })();
  };
  const handleImageAnchor = (event: ReactMouseEvent<HTMLImageElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    // 再点同一处（±1%）视为取消，避免只能靠关窗口清锚点。
    setAnchorCoordinate((prev) =>
      prev && Math.abs(prev.x - x) < 0.01 && Math.abs(prev.y - y) < 0.01 ? null : { x, y },
    );
    setAnchorLine(null);
  };
  const closePreview = () => {
    setPreview(null);
    setAnchorLine(null);
    setAnchorCoordinate(null);
  };
  const handleDownload = async () => {
    setDownloading(true);
    try {
      const res = await fetch(href, { cache: 'no-store' });
      if (!res.ok) {
        // The proxy passes through the controller's JSON error body — surface
        // the real reason instead of letting the browser render it as content.
        let detail = `HTTP ${res.status}`;
        try {
          const body = (await res.json()) as { error?: string; message?: string };
          if (typeof body?.message === 'string' && body.message) detail = body.message;
          else if (typeof body?.error === 'string' && body.error) detail = body.error;
        } catch {
          // non-JSON error body; keep the status
        }
        toast.error($t('components.dashboard.sections.projects.artifact-link.handleDownload.1'), { description: detail });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = label;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error($t('components.dashboard.sections.projects.artifact-link.handleDownload.2'), {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setDownloading(false);
    }
  };
  return (
    <>
      {/* 9/17 装验第 7 轮：下载图标并入产物芯片（一体两键）——独立小按钮
          挨在芯片旁分不清下载的是哪个产物；现在下载键与产物名同框。 */}
      <span className="inline-flex items-center overflow-hidden rounded border border-amber-500/30 bg-amber-500/5 text-amber-700 dark:text-amber-400 transition-colors">
        <button
          type="button"
          onClick={openPreview}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 text-xs hover:bg-amber-500/15"
          title={$t('components.dashboard.sections.projects.artifact-link.ArtifactLink.1', href)}
        >
          <FolderKanban className="h-3 w-3" />
          {label}
        </button>
        <button
          type="button"
          onClick={() => void handleDownload()}
          disabled={downloading}
          className="inline-flex h-[22px] w-5 items-center justify-center border-l border-amber-500/30 hover:bg-amber-500/15 disabled:opacity-50"
          title={$t('components.dashboard.sections.projects.artifact-link.ArtifactLink.2', label)}
        >
          {downloading ? (
            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
          ) : (
            <Download className="h-3 w-3" aria-hidden="true" />
          )}
        </button>
      </span>
      <Dialog open={!!preview} onOpenChange={(open) => !open && closePreview()}>
        {/* 9/17 装验第 7 轮：对话框 90vh 封顶 + 自身可滚——内容再高也不
            超出窗口（此前超高内容把对话框顶破视口）。 */}
        <DialogContent className={preview?.status === 'document'
          ? 'inset-y-0 left-auto right-0 top-0 flex h-dvh w-[min(52rem,100vw)] max-w-none translate-x-0 translate-y-0 flex-col rounded-none overflow-y-auto sm:max-w-none'
          : 'sm:max-w-5xl max-w-[95vw] max-h-[90vh] overflow-y-auto'}>
          <DialogHeader>
            <DialogTitle className="truncate">{$t('components.dashboard.sections.projects.artifact-link.ArtifactLink.3', label)}</DialogTitle>
            <DialogDescription className="truncate font-mono">{href}</DialogDescription>
          </DialogHeader>
          {preview?.status === 'document' && (
            <div className="min-h-0 flex-1 overflow-hidden rounded-md border">
              <DocumentPreview url={href} filename={label} />
            </div>
          )}
          {/* 双轴滚动：宽内容（代码/表格/长 URL）横向滚而不撑破对话框 */}
          {preview && preview.status !== 'document' && (
            <div className="max-h-[70vh] min-w-0 overflow-auto rounded-md border bg-muted/20 p-3">
              {preview.status === 'loading' && (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  {$t('components.dashboard.sections.projects.artifact-link.ArtifactLink.4')}
                </div>
              )}
              {preview.status === 'error' && (
                <p className="flex items-center gap-2 text-xs text-red-600 dark:text-red-400">
                  <CircleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {$t('components.dashboard.sections.projects.artifact-link.ArtifactLink.5')}{preview.error}
                </p>
              )}
              {preview.status === 'binary' && (
                <p className="flex items-center gap-2 text-xs text-muted-foreground">
                  <CircleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {$t('components.dashboard.sections.projects.artifact-link.ArtifactLink.6', previewMaxBytesLabel())}
                </p>
              )}
              {preview.status === 'ready' &&
                (preview.isImage ? (
                  <div className="space-y-1">
                    <div className="relative inline-block max-w-full">
                      <img
                        src={href}
                        alt={label}
                        onClick={handleImageAnchor}
                        className="max-w-full max-h-[60vh] rounded-md object-contain cursor-crosshair"
                        title={$t('components.dashboard.sections.projects.artifact-link.ArtifactLink.7')}
                      />
                      {anchorCoordinate && (
                        <span
                          className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-sky-500 shadow"
                          style={{
                            left: `${anchorCoordinate.x * 100}%`,
                            top: `${anchorCoordinate.y * 100}%`,
                          }}
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    {roomId && (
                      <p className="text-xs text-muted-foreground">
                        {anchorCoordinate
                          ? $t('components.dashboard.sections.projects.artifact-link.ArtifactLink.8', Math.round(anchorCoordinate.x * 100), Math.round(anchorCoordinate.y * 100))
                          : $t('components.dashboard.sections.projects.artifact-link.ArtifactLink.9')}
                      </p>
                    )}
                  </div>
                ) : preview.isHtml ? (
                  <div className="space-y-2">
                    <div className="flex justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => void handleDownload()}
                        disabled={downloading}
                      >
                        {downloading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {$t('components.dashboard.sections.projects.artifact-link.ArtifactLink.10')}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => setShowSource((v) => !v)}
                      >
                        {showSource ? (
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {showSource ? $t('components.dashboard.sections.projects.artifact-link.ArtifactLink.11') : $t('components.dashboard.sections.projects.artifact-link.ArtifactLink.12')}
                      </Button>
                    </div>
                    {showSource ? (
                      <SourceView
                        text={preview.text ?? ''}
                        anchorLine={anchorLine}
                        onAnchor={setAnchorLine}
                      />
                    ) : (
                      <HtmlPreview
                        html={preview.text ?? ''}
                        title={$t('components.dashboard.sections.projects.artifact-link.ArtifactLink.13', label)}
                        baseHref={href}
                      />
                    )}
                  </div>
                ) : ['md', 'markdown'].includes(artifactExt(label)) ? (
                  <MarkdownMessage content={preview.text ?? ''} formattedContent={undefined} />
                ) : (
                  <SourceView
                    text={preview.text ?? ''}
                    anchorLine={anchorLine}
                    onAnchor={setAnchorLine}
                  />
                ))}
            </div>
          )}
          {/* F6.2/F6.3 位置级评论 + 批量派发（绑定房间的任务可用） */}
          {roomId && preview?.status === 'ready' && (
            <ArtifactCommentPanel
              roomId={roomId}
              artifact={label}
              anchorLine={anchorLine}
              anchorCoordinate={anchorCoordinate}
              defaultAssignee={assignee}
            />
          )}
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleDownload()}
              disabled={downloading}
            >
              {downloading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {$t('components.dashboard.sections.projects.artifact-link.ArtifactLink.14')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
