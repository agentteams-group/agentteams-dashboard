import { AudioLines, Loader2, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';

export function VoiceFeedback({ status, words, spinning, close, children }: {
  status: string; words?: string; spinning?: boolean; close?: () => void; children?: ReactNode;
}) {
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+5rem)] z-[90] flex justify-center px-5">
      <div className="w-full max-w-sm rounded-2xl bg-[#222428] px-4 py-3 text-white shadow-lg">
        <div role="status" aria-atomic="true">
          <div className="flex items-center gap-2 text-sm font-medium">
            {spinning ? <Loader2 aria-hidden className="size-4 shrink-0 motion-safe:animate-spin" />
              : <AudioLines aria-hidden className="size-4 shrink-0 text-emerald-300" />}
            <span className="flex-1">{status}</span>
            {close && <button type="button" className="pointer-events-auto -m-2 p-2" aria-label={children ? '取消选择' : '关闭语音导航'} onClick={close}><X className="size-4" /></button>}
          </div>
          {words && <div className="mt-1.5 line-clamp-3 break-words text-base">{words}</div>}
        </div>
        {children && <div className="pointer-events-auto mt-2 max-h-[40vh] overflow-auto text-sm">{children}</div>}
      </div>
    </div>, document.body);
}
