'use client';

import { downloadOriginal, fetchOriginal } from '@/lib/chat-media-client';
import { useEffect, useState, type MouseEvent } from 'react';
import { ArrowLeft, Download, Folder, Link2, Share2 } from 'lucide-react';
import { mxcToDownloadUrl } from '@/lib/matrix-media';
import { useMatrixStore } from '@/lib/matrix-store';
import { ChatAttachmentActions } from './attachment-card';
import { SaveToHumanFiles } from './save-to-human-files';

const action = 'flex min-h-7 w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring';
const primaryAction = `${action} justify-center`;
const icon = 'size-4 shrink-0';

type SavePicker = (_options: { suggestedName: string }) => Promise<{
  createWritable: () => Promise<WritableStream<Uint8Array>>;
}>;

export function VideoAttachmentActions({ filename, mediaUrl, homeserver, mimetype }: {
  filename: string;
  mediaUrl: string;
  homeserver: string;
  mimetype?: string;
}) {
  const accessToken = useMatrixStore(state => state.accessToken);
  const [page, setPage] = useState<'save' | 'share' | null>(null);
  const [status, setStatus] = useState('');
  const [manualCopy, setManualCopy] = useState(false);
  const [shareFile, setShareFile] = useState<File | null>(null);
  const [preparingShare, setPreparingShare] = useState(false);
  const address = mxcToDownloadUrl(mediaUrl, homeserver) ?? '';
  const download = mxcToDownloadUrl(mediaUrl, homeserver, { download: true }) ?? '';
  const localName = filename.split(/[\\/]/).pop() || '视频.mp4';

  useEffect(() => {
    if (page !== 'share' || !address || !preparingShare) return;
    const request = new AbortController();
    void (async () => {
      try {
        const response = await fetchOriginal(address, {
          signal: request.signal,
          headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
        });
        if (!response.ok) return;
        const blob = await response.blob();
        const original = new File([blob], localName, { type: mimetype || blob.type || 'video/mp4' });
        if (!request.signal.aborted && navigator.canShare?.({ files: [original] })) setShareFile(original);
      } catch {
        // Link sharing remains available if the original cannot be prepared.
      } finally {
        if (!request.signal.aborted) setPreparingShare(false);
      }
    })();
    return () => request.abort();
  }, [page, address, accessToken, localName, mimetype, preparingShare]);

  if (!address || !download) return null;

  function closePanel() {
    setPage(null);
    setStatus('');
    setManualCopy(false);
    setShareFile(null);
    setPreparingShare(false);
  }

  function shareAddress() {
    return new URL(address, window.location.origin).href;
  }

  function openShare() {
    setStatus('');
    setShareFile(null);
    setPreparingShare(typeof navigator.share === 'function' &&
      Boolean(navigator.canShare?.({ files: [new File([], localName, { type: mimetype || 'video/mp4' })] })));
    setPage('share');
  }

  async function saveDownload(event: MouseEvent<HTMLAnchorElement>) {
    const picker = (window as Window & { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
    if (!picker) return downloadOriginal(event, localName);
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    setStatus('');
    try {
      const file = await picker.call(window, { suggestedName: localName });
      const response = await fetchOriginal(address, { headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {} });
      if (!response.ok || !response.body) throw new Error('Video download failed');
      await response.body.pipeTo(await file.createWritable());
      setStatus('视频已下载');
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      if (error instanceof DOMException && error.name === 'SecurityError') {
        window.location.assign(download);
        return;
      }
      setStatus('下载失败，请重试');
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(shareAddress());
      setStatus('链接已复制');
    } catch {
      setManualCopy(true);
    }
  }

  async function shareLink() {
    try {
      await navigator.share(shareFile ? { files: [shareFile] } : { title: filename, url: shareAddress() });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setStatus('无法打开系统分享，可以复制链接');
    }
  }

  return <ChatAttachmentActions overlay onClose={closePanel} panelClassName={page ? 'min-w-40 gap-0.5 p-1.5' : 'w-max min-w-0 gap-0.5 p-1'}>
    {!page ? <>
      <a href={download} download={filename} className={primaryAction} onClick={saveDownload}><Download className={icon} aria-hidden="true" />下载</a>
      <button type="button" className={primaryAction} onClick={() => { setStatus(''); setPage('save'); }}><Folder className={icon} aria-hidden="true" />保存</button>
      <button type="button" className={primaryAction} onClick={openShare}><Share2 className={icon} aria-hidden="true" />分享</button>
    </> : <>
      <button type="button" className={action} onClick={closePanel}><ArrowLeft className={icon} aria-hidden="true" />{page === 'save' ? '保存到' : '分享方式'}</button>
      {page === 'save' ? (
        <SaveToHumanFiles filename={filename} mediaUrl={mediaUrl} homeserver={homeserver} stacked />
      ) : <>
        {typeof navigator.share === 'function' && <button type="button" className={action} onClick={shareLink} disabled={preparingShare}>
          <Share2 className={icon} aria-hidden="true" />{preparingShare ? '正在准备视频…' : shareFile ? '分享原视频' : '分享链接'}
        </button>}
        <button type="button" className={action} onClick={copyLink}><Link2 className={icon} aria-hidden="true" />复制链接</button>
        {manualCopy && <input aria-label="视频链接" value={shareAddress()} readOnly onFocus={event => event.currentTarget.select()} className="min-w-0 rounded border bg-background px-2 py-1" />}
      </>}
    </>}
    {status && <p role="status" className="px-2 text-muted-foreground">{status}</p>}
  </ChatAttachmentActions>;
}
