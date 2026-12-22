'use client';

import { downloadOriginal, useChatSource } from '@/lib/chat-media-client';
import { useContext, useMemo, useState, useEffect, useRef, type ReactNode } from 'react';
import { WebPreviewContext } from './components/WebPreview';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeHighlight from 'rehype-highlight';
import rehypeRaw from 'rehype-raw';
import rehypeKatex from 'rehype-katex';
import rehypeSanitize from 'rehype-sanitize';
import type { Root, RootContent } from 'mdast';
import { escapeHtml } from '@/lib/utils';
import { chatMarkdownSchema } from './sanitize-schema';
import { Copy, Check, Download, Play, Volume2, Pause, Maximize, Minimize, VolumeX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MermaidRenderer } from './mermaid-renderer';
import { MediaViewer } from './media-viewer';
import { mxcToDownloadUrl } from '@/lib/matrix-media';
import type { DisplayMessage } from '@/hooks/use-matrix';
import { useMatrixStore } from '@/lib/matrix-store';
import {
  renderFormattedContent,
  resolveMentionsInHtml,
  resolveMentionsToDisplayNames,
} from './format';
import { unwrapFencedTables, convertFencedTablesInHtml } from './fenced-table';
import { AttachmentCard, ChatAttachmentActions } from './attachment-card';
import { SaveToHumanFiles } from './save-to-human-files';
import { VideoAttachmentActions } from './video-attachment-actions';
import { parseObservabilityLink } from '@/lib/observability-links';
import { markdownUrl } from '@/lib/markdown-url';

// Stable renderers preserve native disclosure state and focus across chat updates.
function MarkdownDetails({ children }: { children?: ReactNode }) {
  return <details className="my-2 overflow-hidden rounded-lg border border-border/50 px-3 open:pb-2">{children}</details>;
}

function MarkdownSummary({ children }: { children?: ReactNode }) {
  return <summary className="-mx-3 cursor-pointer px-3 py-2 text-sm font-medium transition-colors hover:bg-accent/50">{children}</summary>;
}

interface MarkdownMessageProps {
  content: string;
  formattedContent?: string | null;
  msgType?: string;
  mediaUrl?: string;
  mediaFilename?: string;
  saveImage?: boolean;
  outgoingImage?: boolean;
  outgoingFile?: boolean;
  mediaInfo?: DisplayMessage['mediaInfo'];
  homeserver?: string;
  memberMap?: Record<string, string>;
  mentionedUserIds?: string[];
  /** Streaming placeholder path: lightweight text render + trailing cursor. */
  isStreaming?: boolean;
}

function CodeBlock({ language, children }: { language?: string; children: ReactNode }) {
  const [copied, setCopied] = useState(false);
  const codeRef = useRef<HTMLElement>(null);

  const handleCopy = () => {
    navigator.clipboard.writeText((codeRef.current?.textContent ?? '').replace(/\n$/, ''));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="relative group my-2 rounded-lg overflow-hidden border bg-muted/50">
      <div className="flex items-center justify-between px-3 py-1.5 bg-muted text-xs text-muted-foreground">
        <span>{language || 'code'}</span>
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 transition-opacity"
          onClick={handleCopy}
          aria-label={copied ? '已复制' : '复制代码'}
        >
          {copied ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
        </Button>
      </div>
      <pre className="p-3 overflow-x-auto m-0">
        <code ref={codeRef} className={`text-xs ${language ? `language-${language}` : ''}`}>{children}</code>
      </pre>
    </div>
  );
}

/** Block-level Markdown features that must keep the full renderer while streaming. */
function hasBlockFeatures(text: string): boolean {
  return (
    /(?:^|\n)\s*```/.test(text) ||
    /(?:^|\n)\s*#{1,6}\s/.test(text) ||
    /(?:^|\n)\s*>\s/.test(text) ||
    /(?:^|\n)\s*(?:[-*+]|\d+[.)])\s+/.test(text) ||
    /\|.*\|/.test(text) ||
    /\$\$/.test(text)
  );
}

/** GFM table separator row, e.g. "| --- | --- |" or "|:--|--:|". */
const GFM_SEPARATOR_ROW = /^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/m;

/** Whether the text carries a Markdown GFM table (pipe header + separator row). */
function hasMarkdownTable(text: string): boolean {
  return text.includes('|') && GFM_SEPARATOR_ROW.test(text);
}

/** Strips HTML markup so a formatted_body can be inspected as plain text. */
function htmlToPlainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|tr|h[1-6]|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

/** Typing effect: reveals text character by character during streaming. */
function TypingEffect({ text, speed }: { text: string; speed?: number }) {
  const [count, setCount] = useState(0);
  const [seenText, setSeenText] = useState(text);

  // Reset the typing head when the message text is replaced; streaming appends
  // extend the same text (the new text starts with what we already saw), so
  // they must keep the head where it is. Adjusting state during render is the
  // documented pattern for deriving state from a changing prop.
  if (seenText !== text && !text.startsWith(seenText)) {
    setSeenText(text);
    setCount(0);
  }

  useEffect(() => {
    if (count >= text.length) return;
    const timer = setTimeout(() => setCount((c) => c + 1), speed ?? 12);
    return () => clearTimeout(timer);
  }, [count, text.length, speed]);

  return (
    <span>
      {text.slice(0, count)}
      <span className="inline-block w-[0.4em] h-[1em] ml-0.5 align-text-bottom rounded-sm bg-current animate-pulse" />
    </span>
  );
}

/** Bare mxc:// URIs in plain-text bodies → clickable markdown download links. */
function linkifyMxcUris(text: string, homeserver?: string): string {
  if (!text.includes('mxc://')) return text;
  return text.replace(/mxc:\/\/([a-zA-Z0-9._-]+)\/([a-zA-Z0-9._-]+)/g, (match) => {
    const url = mxcToDownloadUrl(match, homeserver, { download: true });
    return url ? `[${match}](${url})` : match;
  });
}

/**
 * 引用块（回复时带进来的原消息）在气泡内的唯一一套版式（方案 v3 B-4）。
 *
 * 原来两处各写一份 `border-l-4 border-emerald-500/50 pl-4 italic`（一份在流式
 * 渲染的 [&_blockquote] 变体里，一份在 react-markdown 的 components 里），
 * 颜色写死绿色不跟随主题，缩进也比消息里其它次级信息宽一档。引用是「别人的
 * 话」而不是正文，统一成细左边线 + 12px 缩进 + 次要色。
 */
const QUOTE_CLASS = 'my-2 border-l-2 border-border pl-3 italic text-muted-foreground';
const EVIDENCE_CLASS = 'my-3 min-w-0 rounded-xl border border-border bg-card p-4 text-foreground not-italic shadow-none [&_pre]:max-h-56 [&_pre]:whitespace-pre-wrap [&_pre]:break-words';
const MENTION_CLASS = 'matrix-mention rounded bg-blue-500/10 px-1 font-medium text-blue-600 dark:text-blue-400';

function remarkMentions(memberMap?: Record<string, string>, prefixHtml?: string) {
  return () => (tree: Root) => {
    function walk(parent: { children: RootContent[] }) {
      parent.children = parent.children.flatMap<RootContent>(node => {
        if (node.type === 'link' || node.type === 'linkReference') return [node];
        if (node.type !== 'text') {
          if ('children' in node) walk(node as { children: RootContent[] });
          return [node];
        }
        return node.value.split(/((?<![\p{L}\p{N}._])@[\p{L}\p{N}._:/-]+)/u).filter(Boolean).map(part => {
          const name = resolveMentionsToDisplayNames(part, memberMap);
          return part.startsWith('@') && name !== part
            ? { type: 'html' as const, value: `<span class="${MENTION_CLASS}">@${escapeHtml(name)}</span>` }
            : { type: 'text' as const, value: part };
        });
      });
    }
    walk(tree);
    if (prefixHtml) {
      const firstParagraph = tree.children.find(node => node.type === 'paragraph');
      const prefix = { type: 'html' as const, value: prefixHtml };
      if (firstParagraph) firstParagraph.children.unshift(prefix);
      else tree.children.unshift({ type: 'paragraph', children: [prefix] });
    }
  };
}

function hasEvidenceLink(node: unknown): boolean {
  if (!node || typeof node !== 'object') return false;
  const element = node as { properties?: { href?: string }; children?: unknown[] };
  return Boolean(parseObservabilityLink(element.properties?.href)) || Boolean(element.children?.some(hasEvidenceLink));
}

export function MarkdownMessage({ content, formattedContent, msgType, mediaUrl, mediaFilename, saveImage, outgoingImage, outgoingFile, mediaInfo, homeserver, memberMap, mentionedUserIds, isStreaming }: MarkdownMessageProps) {
  const openWeb = useContext(WebPreviewContext);
  // Prop takes precedence; fall back to the logged-in homeserver from the
  // store so media URLs resolve even when the caller omits the prop.
  const { homeserver: storeHomeserver, historySession } = useMatrixStore();
  const resolvedHomeserver = homeserver || storeHomeserver;
  // Resolve mxc:// URL to HTTP URL via Matrix media API
  const remote = useMemo(() => {
    return mxcToDownloadUrl(mediaUrl ?? '', resolvedHomeserver);
  }, [mediaUrl, resolvedHomeserver]);

  const isVideo = msgType === 'm.video' || (msgType === 'm.file' && mediaInfo?.mimetype?.startsWith('video/'));
  const inline = isVideo || msgType === 'm.image' || msgType === 'm.audio';
  const { src, warm } = useChatSource(inline ? remote : undefined, historySession);
  const resolvedMediaUrl = inline ? src : remote;

  const mentionPrefix = useMemo(() => {
    const tokens = new Set(content.match(/@[\p{L}\p{N}._:/-]+/gu) ?? []);
    return [...new Set(mentionedUserIds)].filter(id => {
      const name = memberMap?.[id] ?? id.slice(1).split(':')[0];
      return ![id, `@${id.slice(1).split(':')[0]}`, `@${name}`].some(token => tokens.has(token))
        && !formattedContent?.includes(encodeURIComponent(id)) && !formattedContent?.includes(id);
    }).map(id => `<span class="${MENTION_CLASS}">@${escapeHtml(memberMap?.[id] ?? id.slice(1).split(':')[0])}</span> `).join('');
  }, [content, formattedContent, memberMap, mentionedUserIds]);

  const html = useMemo(() => {
    if (formattedContent) {
      const formatted = renderFormattedContent(formattedContent, content).html;
      let mentionResolved = resolveMentionsInHtml(
        formatted,
        memberMap,
        (name) => `<span class="${MENTION_CLASS}">@${name}</span>`
      ).replace(/<a\b[^>]*href=["']https:\/\/matrix\.to\/#\/(?:@|%40)[^"']+["'][^>]*>([\s\S]*?)<\/a>/gi,
        (_link, label: string) => `<span class="${MENTION_CLASS}">@${label.replace(/<[^>]*>/g, '').replace(/^@/, '')}</span>`);
      if (mentionPrefix) {
        mentionResolved = /<p(?:\s[^>]*)?>/i.test(mentionResolved)
          ? mentionResolved.replace(/<p(?:\s[^>]*)?>/i, paragraph => paragraph + mentionPrefix)
          : mentionPrefix + mentionResolved;
      }
      // Runtimes that wrap GFM tables in <pre><code> blocks render as literal
      // pipes; convert them to real tables before the HTML path renders.
      return convertFencedTablesInHtml(mentionResolved);
    }
    return undefined;
  }, [formattedContent, content, memberMap, mentionPrefix]);

  const resolvedContent = useMemo(
    () => linkifyMxcUris(
      unwrapFencedTables(content),
      resolvedHomeserver,
    ),
    [content, resolvedHomeserver]
  );

  // Full-screen image preview (element-web lightbox)
  const [viewerOpen, setViewerOpen] = useState(false);
  const videoElement = useRef<HTMLVideoElement>(null);
  const [playingSource, setPlayingSource] = useState<string | null>(null);
  const [videoDuration, setVideoDuration] = useState<{ source: string; seconds: number } | null>(null);

  // Render media messages (m.image, m.video, m.audio, m.file)
  if (inline && remote && !resolvedMediaUrl) return null;
  if (msgType === 'm.image' && resolvedMediaUrl) {
    const filename = mediaFilename || content;
    const caption = Boolean(mediaFilename && content && content !== mediaFilename);
    return (
      <div className="matrix-message-content min-w-0">
        {caption && <div data-chat-text className="mb-2 break-words">
          <MarkdownMessage content={content} formattedContent={formattedContent} memberMap={memberMap} mentionedUserIds={mentionedUserIds} />
        </div>}
        <div className={outgoingImage ? 'relative aspect-video w-80 max-w-full rounded-xl bg-muted' : 'relative aspect-video w-full max-w-80 rounded-xl bg-muted'}>
          <button
            type="button"
            className="absolute inset-0 block h-full w-full max-w-full cursor-zoom-in rounded-xl focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setViewerOpen(true)}
            title={outgoingImage ? `${filename} · 点击查看大图` : '点击查看大图'}
          >
            <img
              src={resolvedMediaUrl}
              alt={filename}
              className="h-full w-full rounded-xl object-contain"
              loading="lazy" onLoad={warm}
            />
          </button>
          <ChatAttachmentActions overlay>
            <p className="truncate text-muted-foreground" title={filename}>{filename}</p>
            <a
              onClick={event => downloadOriginal(event, filename || "图片")}
              href={mxcToDownloadUrl(mediaUrl ?? '', resolvedHomeserver, { download: true })}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-primary"
            >
              <Download className="size-3" aria-hidden="true" /> 下载图片
            </a>
            {saveImage && mediaUrl?.startsWith('mxc://') && (
              <SaveToHumanFiles key={mediaUrl} filename={filename || '图片'} mediaUrl={mediaUrl} homeserver={resolvedHomeserver} />
            )}
          </ChatAttachmentActions>
        </div>
        {viewerOpen && (
          <MediaViewer
            src={resolvedMediaUrl}
            filename={filename || '图片'}
            onClose={() => setViewerOpen(false)}
          />
        )}
      </div>
    );
  }


  if (isVideo && resolvedMediaUrl) {
    const thumbnail = mediaInfo?.thumbnail_url;
    const poster = !resolvedMediaUrl.startsWith('blob:') && typeof thumbnail === 'string' && thumbnail.startsWith('mxc://')
      ? mxcToDownloadUrl(thumbnail, resolvedHomeserver)
      : undefined;
    const caption = mediaFilename && content.trim() !== mediaFilename ? content : '';
    const videoName = mediaFilename || content;
    const showCover = playingSource !== resolvedMediaUrl;
    const seconds = videoDuration?.source === resolvedMediaUrl ? Math.round(videoDuration.seconds) : null;
    const durationLabel = seconds == null ? null : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    return (
      <div className="matrix-message-content">
        {caption && <div data-chat-text className="mb-2 break-words">
          <MarkdownMessage content={caption} formattedContent={formattedContent} memberMap={memberMap} mentionedUserIds={mentionedUserIds} />
        </div>}
        <div data-video-stage className="group/video relative aspect-video w-full max-w-80 fullscreen:max-w-none fullscreen:grid fullscreen:place-items-center fullscreen:bg-black">
          <video
            ref={videoElement}
            src={poster || resolvedMediaUrl.includes('#') ? resolvedMediaUrl : `${resolvedMediaUrl}#t=0.001`}
            poster={poster}
            onDoubleClick={event => event.currentTarget.closest('[data-video-stage]')?.querySelector<HTMLButtonElement>('[data-video-fullscreen]')?.click()}
            playsInline
            preload="metadata"
            onLoadedMetadata={event => {
              const value = event.currentTarget.duration;
              if (Number.isFinite(value) && value > 0) setVideoDuration({ source: resolvedMediaUrl, seconds: value });
            }}
            onPlay={() => { setPlayingSource(resolvedMediaUrl); warm(); }}
            className="block h-full w-full rounded-xl bg-black object-contain group-[:fullscreen]/video:max-h-screen group-[:fullscreen]/video:w-screen group-[:fullscreen]/video:h-screen group-[:fullscreen]/video:object-contain"
          />
          {!showCover && <VideoControls key={resolvedMediaUrl} videoRef={videoElement} />}
          {showCover && (
            <button type="button" aria-label="播放视频"
              onClick={() => { void videoElement.current?.play().catch(() => undefined); }}
              className="absolute inset-0 grid place-items-center rounded-xl focus-visible:ring-2 focus-visible:ring-ring">
              <span className="grid size-11 place-items-center rounded-full bg-black/65 text-white">
                <Play className="size-5 fill-current" aria-hidden="true" />
              </span>
              {durationLabel && <span className="absolute bottom-1.5 left-1.5 rounded bg-black/65 px-1.5 py-0.5 text-xs tabular-nums text-white">{durationLabel}</span>}
            </button>
          )}
          {videoName && (
            <div className="pointer-events-none absolute inset-x-2 top-2 mr-10 hidden group-focus-within/video:block group-hover/video:block">
              <span className="block w-fit max-w-full truncate rounded bg-black/70 px-2 py-1 text-xs text-white">{videoName}</span>
            </div>
          )}
          {mediaUrl && <VideoAttachmentActions key={mediaUrl} filename={videoName || '视频.mp4'} mediaUrl={mediaUrl}
            homeserver={resolvedHomeserver} mimetype={mediaInfo?.mimetype} />}
        </div>
      </div>
    );
  }

  if (msgType === 'm.audio' && resolvedMediaUrl) {
    return (
      <div className="matrix-message-content">
        <audio onPlay={warm} src={resolvedMediaUrl} controls preload="metadata" className="max-w-full h-8" />
        <div className="flex items-center gap-2 mt-1">
          <Volume2 className="w-3 h-3 text-muted-foreground shrink-0" />
          {content && <p className="text-xs text-muted-foreground truncate">{content}</p>}
        </div>
      </div>
    );
  }

  if (msgType === 'm.file' && mediaUrl && resolvedMediaUrl) {
    const filename = mediaFilename || content;
    const caption = mediaFilename && content.trim() !== mediaFilename ? content : '';
    return (
      <div className="matrix-message-content">
        {caption && <div data-chat-text className="mb-2 break-words">
          <MarkdownMessage content={caption} formattedContent={formattedContent} memberMap={memberMap} mentionedUserIds={mentionedUserIds} />
        </div>}
        <AttachmentCard chat outgoing={outgoingFile} homeserver={resolvedHomeserver} payload={{
          url: mediaUrl, filename, mimetype: mediaInfo?.mimetype ?? '', size: mediaInfo?.size,
        }} />
      </div>
    );
  }

  // For HTML formatted_body, render directly (card/thinking already split off
  // at the normalization layer, so a text block is plain HTML content).
  // Exception: some runtimes (e.g. openclaw) ship a formatted_body whose GFM
  // tables were never converted to <table> markup — the pipes are plain text
  // inside <p>/<br>. Rendering that as raw HTML shows literal pipes, so detect
  // the case (no real table element while the text has a Markdown table) and
  // fall through to the Markdown renderer below, where remark-gfm builds the
  // table.
  // Matrix formatted_body and plain Markdown use the same evidence renderer.
  // Other formatted messages retain their existing lightweight HTML path.
  const evidenceHtml = html && /#console\/governance\/(?:monitoring|tracing)(?:[?"'<>\s]|$)/.test(html) ? html : null;
  if (html && !evidenceHtml) {
    const hasRealHtmlTable = /<table[\s>]/i.test(html);
    const mdTableOnly = !hasRealHtmlTable && hasMarkdownTable(htmlToPlainText(html));

    if (!mdTableOnly) {
      const mermaidChart = html.match(/```mermaid\n([\s\S]*?)\n```/);
      const hasMermaid = !!mermaidChart;

      if (isStreaming && !mentionPrefix && !hasBlockFeatures(html) && !hasMermaid) {
        return (
          <div className="matrix-message-content text-sm whitespace-pre-wrap break-words">
            <TypingEffect text={content} speed={10} />
          </div>
        );
      }

      // Ensure HTML tables carry the shared table styling (runtimes may send
      // bare <table> markup without any classes). The lookahead keeps <thead>
      // from being mangled into <th ... ead>.
      const enhancedHtml = html
        .replace(
          /<table(?=[\s>])/g,
          '<table class="text-xs border-collapse border border-border"'
        )
        .replace(
          /<th(?=[\s>])/g,
          '<th class="border border-border px-2 py-1 bg-muted"'
        )
        .replace(
          /<td(?=[\s>])/g,
          '<td class="border border-border px-2 py-1"'
        )
        .replace(
          /(<table[\s\S]*?<\/table>)/gi,
          '<div class="my-2 max-w-full overflow-x-auto">$1</div>'
        );

      return (
        <div className="matrix-message-content text-sm space-y-1">
          {hasMermaid && <MermaidRenderer content={html} />}
          <div
            dangerouslySetInnerHTML={{ __html: enhancedHtml }}
            className="[&>p]:mb-1 [&>br]:block
              [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-2
              [&_img]:max-w-full [&_img]:max-h-64 [&_img]:rounded-lg
              [&_pre]:bg-muted/50 [&_pre]:rounded-lg [&_pre]:p-3
              [&_code]:bg-muted/50 [&_code]:px-1 [&_code]:py-0.5 [&_code]:rounded
              [&_h1]:text-base [&_h1]:font-semibold [&_h1]:mt-2 [&_h1]:mb-1
              [&_h2]:text-sm [&_h2]:font-semibold [&_h2]:mt-2 [&_h2]:mb-1
              [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:mt-1.5 [&_h3]:mb-0.5
              [&_h4]:text-sm [&_h4]:font-medium [&_h4]:mt-1 [&_h4]:mb-0.5
              [&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:italic [&_blockquote]:text-muted-foreground"
          />
        </div>
      );
    }
    // mdTableOnly → the Markdown renderer below owns this message.
  }

  const markdownContent = evidenceHtml || resolvedContent;
  const mermaidChart = markdownContent.match(/```mermaid\n([\s\S]*?)\n```/);
  const hasMermaid = !!mermaidChart;
  const plainContent = hasMermaid ? markdownContent.replace(/```mermaid\n[\s\S]*?\n```/g, '').trim() : markdownContent;

  // Streaming lightweight path: no block-level features → plain pre + cursor.
  if (isStreaming && !mentionPrefix && !evidenceHtml && !hasBlockFeatures(plainContent) && !hasMermaid) {
    return (
      <div className="matrix-message-content text-sm">
        <pre className="whitespace-pre-wrap break-words m-0 font-inherit text-inherit">
          <TypingEffect text={plainContent} speed={10} />
        </pre>
      </div>
    );
  }

  return (
    <div className="matrix-message-content text-sm space-y-1">
      {hasMermaid && <MermaidRenderer content={resolvedContent} />}
      <ReactMarkdown
        urlTransform={markdownUrl}
        remarkPlugins={[remarkGfm, remarkMath, remarkMentions(memberMap, evidenceHtml ? undefined : mentionPrefix)]}
        rehypePlugins={[
          rehypeRaw,
          [rehypeSanitize, chatMarkdownSchema],
          rehypeHighlight,
          rehypeKatex,
        ]}
        components={{
          code({ className, children, ...props }) {
            const language = /\blanguage-([^\s]+)/.exec(className ?? '')?.[1];
            if (className?.includes('language-')) {
              return <CodeBlock language={language}>{children}</CodeBlock>;
            }
            return (
              <code className="bg-muted px-1 py-0.5 rounded text-xs" {...props}>{children}</code>
            );
          },
          pre({ children }) {
            return <div className="my-1">{children}</div>;
          },
          p({ children }) {
            return <p className="mb-1 last:mb-0 leading-relaxed">{children}</p>;
          },
          h1({ children }) {
            return <h1 className="text-base font-semibold mt-2 mb-1 first:mt-0">{children}</h1>;
          },
          h2({ children }) {
            return <h2 className="text-sm font-semibold mt-2 mb-1 first:mt-0">{children}</h2>;
          },
          h3({ children }) {
            return <h3 className="text-sm font-semibold mt-1.5 mb-0.5 first:mt-0">{children}</h3>;
          },
          h4({ children }) {
            return <h4 className="text-sm font-medium mt-1 mb-0.5 first:mt-0">{children}</h4>;
          },
          ul({ children }) {
            return <ul className="list-disc pl-4 mb-1">{children}</ul>;
          },
          ol({ children }) {
            return <ol className="list-decimal pl-4 mb-1">{children}</ol>;
          },
          li({ children }) {
            return <li className="mb-0.5">{children}</li>;
          },
          a({ href, children }) {
            const evidenceLink = parseObservabilityLink(href);
            return (
              <a
                href={href}
                onClick={event => {
                  if (!openWeb || evidenceLink || !href || event.defaultPrevented || event.button !== 0 ||
                      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !/^https?:\/\//i.test(href)) return;
                  const url = URL.parse(href);
                  if (!url || url.origin === window.location.origin || url.hostname === 'matrix.to' || url.username || url.password) return;
                  event.preventDefault();
                  openWeb({ url, label: event.currentTarget.textContent?.trim() || url.hostname });
                }}
                target={evidenceLink ? undefined : '_blank'}
                rel={evidenceLink ? undefined : 'noopener noreferrer'}
                className={evidenceLink ? 'mr-2 mt-1 inline-flex min-h-8 items-center rounded-md border bg-background px-3 py-1 text-xs font-medium text-foreground no-underline hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring' : 'text-primary underline underline-offset-2'}
              >
                {children}
              </a>
            );
          },
          table({ children }) {
            return (
              <div className="overflow-x-auto my-2">
                <table className="text-xs border-collapse border border-border">{children}</table>
              </div>
            );
          },
          th({ children }) {
            return <th className="border border-border px-2 py-1 bg-muted">{children}</th>;
          },
          td({ children }) {
            return <td className="border border-border px-2 py-1">{children}</td>;
          },
          blockquote({ children, node }) {
            const evidence = hasEvidenceLink(node);
            return (
              <blockquote data-observability-evidence={evidence || undefined} className={evidence ? EVIDENCE_CLASS : QUOTE_CLASS}>
                {children}
              </blockquote>
            );
          },
          hr() {
            return <hr className="border-border my-2" />;
          },
          img({ src, alt }) {
            return (
              <img
                src={src}
                alt={alt}
                className="max-w-full max-h-64 rounded-lg object-contain my-2"
                loading="lazy"
              />
            );
          },
          details: MarkdownDetails,
          summary: MarkdownSummary,
          input({ type, checked, ...props }) {
            if (type === 'checkbox') {
              return (
                <input
                  type="checkbox"
                  checked={checked}
                  readOnly
                  className="mr-1 rounded border-border"
                  {...props}
                />
              );
            }
            return <input type={type} {...props} />;
          },
        }}
      >
        {plainContent}
      </ReactMarkdown>
    </div>
  );
}

function videoClock(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
}

function VideoControls({ videoRef }: { videoRef: React.RefObject<HTMLVideoElement | null> }) {
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(false);
  const [full, setFull] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const stage = video.parentElement;
    if (!stage) return;
    const update = () => {
      setPlaying(!video.paused);
      setMuted(video.muted);
      setDuration(Number.isFinite(video.duration) ? video.duration : 0);
      setPosition(video.currentTime);
      setFull(document.fullscreenElement === stage || stage.hasAttribute('popover'));
    };
    const events = ['play', 'pause', 'volumechange', 'durationchange', 'timeupdate', 'ended'];
    events.forEach(event => video.addEventListener(event, update));
    const onToggle = (event: Event) => {
      if ((event as ToggleEvent).newState === 'closed') stage.removeAttribute('popover');
      update();
    };
    stage.addEventListener('toggle', onToggle);
    document.addEventListener('fullscreenchange', update);
    update();
    return () => {
      events.forEach(event => video.removeEventListener(event, update));
      stage.removeEventListener('toggle', onToggle);
      stage.removeAttribute('popover');
      document.removeEventListener('fullscreenchange', update);
    };
  }, [videoRef]);

  async function toggleFullscreen() {
    const video = videoRef.current;
    if (!video?.parentElement) return;
    const stage = video.parentElement;
    if (stage.hasAttribute('popover')) return stage.hidePopover();
    if (document.fullscreenElement === stage) return document.exitFullscreen();
    try {
      await stage.requestFullscreen();
    } catch {
      const native = video as HTMLVideoElement & { webkitEnterFullscreen?: () => void };
      if (native.webkitEnterFullscreen) native.webkitEnterFullscreen();
      else if (stage.isConnected && stage.showPopover) {
        stage.setAttribute('popover', 'auto');
        stage.showPopover();
      }
    }
  }

  return <div className="absolute inset-x-0 bottom-0 flex items-center gap-1 rounded-b-lg bg-gradient-to-t from-black/80 to-transparent px-2 pt-3 text-white [&_button]:grid [&_button]:size-9 [&_button]:shrink-0 [&_button]:place-items-center [&_svg]:size-4">
    <button type="button" aria-label={playing ? '暂停' : '继续播放'} onClick={() => {
      const video = videoRef.current;
      if (video?.paused) void video.play().catch(() => setPlaying(false));
      else video?.pause();
    }}>{playing ? <Pause /> : <Play />}</button>
    <span className="text-xs tabular-nums">{videoClock(position)} / {videoClock(duration)}</span>
    <input aria-label="播放进度" type="range" min={0} max={duration} step={0.01} value={position}
      className="chat-video-seek mx-1 h-11 min-w-0 flex-1 cursor-pointer appearance-none"
      style={{ background: `linear-gradient(to right,white ${duration ? position / duration * 100 : 0}%, #ffffff59 0) center / 100% 2px no-repeat` }}
      onChange={event => {
        const time = event.currentTarget.valueAsNumber;
        if (videoRef.current) videoRef.current.currentTime = time;
        setPosition(time);
      }} />
    <button type="button" aria-label={muted ? '取消静音' : '静音'} onClick={() => {
      if (videoRef.current) videoRef.current.muted = !muted;
    }}>{muted ? <VolumeX /> : <Volume2 />}</button>
    <button type="button" data-video-fullscreen aria-label={full ? '退出全屏' : '全屏播放'} onClick={toggleFullscreen}>
      {full ? <Minimize /> : <Maximize />}
    </button>
  </div>;
}
