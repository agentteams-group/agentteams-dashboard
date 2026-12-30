'use client';

import { useState } from 'react';
import { Download, FileText, Loader2 } from 'lucide-react';
import { currentMatrixAuth } from '@/lib/matrix-write';
import { isAudioName } from '../../files/audio-preview';
import { AudioAttachment } from '../audio-attachment';
import { readRoomFile, downloadRoomFile, type RoomAttachment } from '@/lib/room-file';

export function RoomFileDownload({ item }: { item: RoomAttachment }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function download() {
    setBusy(true);
    setError('');
    try {
      await downloadRoomFile(currentMatrixAuth().accessToken, item);
    } catch (e) {
      setError(e instanceof Error ? e.message : '下载失败');
    } finally {
      setBusy(false);
    }
  }
  return <div className="max-w-full">
    {isAudioName(item.name) ? <AudioAttachment key={item.ref} name={item.name} size={item.size}
      load={signal => readRoomFile(currentMatrixAuth().accessToken, item, signal)}>
      <button type="button" aria-label={'下载 ' + item.name} disabled={busy} onClick={download}
        className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-muted">
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
      </button>
    </AudioAttachment> : <button type="button" disabled={busy} onClick={download} title={'下载 ' + item.name}
      className="flex w-full min-w-0 items-center gap-3 rounded-xl border bg-background/80 p-3 text-left hover:bg-muted">
      <FileText className="size-5 shrink-0 text-emerald-600" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{item.name}</span>
        <span className="text-xs text-muted-foreground">会话附件 · {item.size < 1048576 ? Math.ceil(item.size / 1024) + ' KiB' : (item.size / 1048576).toFixed(1) + ' MiB'}</span>
      </span>
      {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
    </button>}
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
  </div>;
}
