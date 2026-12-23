'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { readBounded } from '@/lib/artifact-copies';
import { Video } from '../chat/views/file-ref-chips';
import { Play } from 'lucide-react';
import { humanFileDownloadUrl } from '@/lib/human-files-api';
import { isSlideDocument } from '@/lib/document-preview';
import { ChatFileIcon } from '../chat/chat-file-icon';
import { DocumentCover } from '../chat/document-cover';

export const FileOwner = createContext('');
export const isVideoName = (name: string) => /\.(mp4|m4v|webm|mov)$/i.test(name);

export function FileThumbnail({
  name,
  size,
  path,
  url,
  children,
  grid,
}: {
  name: string;
  size?: number;
  path: string;
  url?: string;
  children: ReactNode;
  grid?: boolean;
}) {
  const owner = useContext(FileOwner);
  const src = url || (owner && humanFileDownloadUrl(owner, path));
  const host = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  const [poster, setPoster] = useState<string>();
  const [failed, setFailed] = useState(false);
  const video = isVideoName(name);
  const media = video || /\.(png|jpe?g|gif|webp|avif)$/i.test(name);
  const html = /\.html?$/i.test(name);
  const eligible = src && size && size > 0 && size <= 16 * 1024 * 1024;
  useEffect(() => {
    if (!eligible || !media || !host.current || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(([item]) => setVisible(item.isIntersecting));
    observer.observe(host.current);
    return () => observer.disconnect();
  }, [eligible, media]);
  useEffect(() => {
    if (!media || !visible || !eligible || !src) return;
    const controller = new AbortController();
    let local = '';
    void (async () => {
      const blob = await readBounded(src, 16 * 1024 * 1024, controller.signal);
      if (!controller.signal.aborted && blob.size <= 16 * 1024 * 1024) {
        local = URL.createObjectURL(blob);
        setPoster(local);
      }
    })().catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => {
      controller.abort();
      if (local) URL.revokeObjectURL(local);
    };
  }, [src, visible, eligible, media]);
  if (src && (isSlideDocument(name) || (eligible && html))) {
    return (
      <DocumentCover key={src + ':' + size} url={src} name={name} size={size} html={html} grid={grid && !html}>
        {html ? children : <span className="rounded-md bg-orange-500/10 px-1 py-1.5 text-xs font-semibold text-orange-700 dark:text-orange-300">
          {name.split('.').pop()?.toUpperCase()}
        </span>}
      </DocumentCover>
    );
  }
  if (!media) return <ChatFileIcon name={name}>{children}</ChatFileIcon>;
  return (
    <span
      ref={host}
      aria-hidden
      className={
        'relative grid shrink-0 place-items-center overflow-hidden rounded-lg bg-muted ' +
        (grid ? 'h-20 w-full' : 'size-11')
      }
    >
      {poster && visible && !failed ? (
        video ? (
          <video
            muted
            playsInline
            preload="metadata"
            src={poster + '#t=0.001'}
            className="absolute size-full object-cover"
            onError={() => setFailed(true)}
          />
        ) : (
          <img
            src={poster}
            alt=""
            className="absolute size-full object-cover"
            onError={() => setFailed(true)}
          />
        )
      ) : (
        children
      )}
      {video && <Play className="absolute size-6 rounded-full bg-black/60 fill-white p-1 text-white" />}
    </span>
  );
}

export function FileVideo({ file }: { file: { url: string; key: string; name: string; size?: number } }) {
  const [source, setSource] = useState<{ url: string; local: string }>();
  useEffect(() => {
    const controller = new AbortController();
    let local = '';
    void readBounded(file.url, 128 * 1024 * 1024, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        local = URL.createObjectURL(blob);
        setSource({ url: file.url, local });
      })
      .catch(() => {
        if (!controller.signal.aborted) setSource({ url: file.url, local: file.url });
      });
    return () => {
      controller.abort();
      if (local) URL.revokeObjectURL(local);
    };
  }, [file.url]);
  if (source?.url !== file.url) return <p className="p-4 text-sm text-muted-foreground">视频加载中…</p>;
  return <Video key={source.local} autoPlay file={{ ...file, url: source.local }} />;
}
