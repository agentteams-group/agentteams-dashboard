'use client';

import { useCallback, useEffect, useState } from 'react';
import { personalSource } from '@/lib/room-file';
import dynamic from 'next/dynamic';
import { FileText, X } from 'lucide-react';
import { DOCUMENT_PREVIEW_MAX_BYTES } from '@/lib/document-preview';

const PdfSlides = dynamic(() => import('../../pdf-slides'), { ssr: false });
const PowerPointSlides = dynamic(() => import('../../powerpoint-slides'), { ssr: false });

export interface DraftAttachment {
  id: number;
  file: File;
}

export function DraftAttachmentCard({ file, onRemove }: { file: File; onRemove: () => void }) {
  const [preview, setPreview] = useState<string | ArrayBuffer | null>(null);
  const [failed, setFailed] = useState(false);
  const loaded = useCallback(() => {}, []);
  const fallback = useCallback(() => setFailed(true), []);
  const image = file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(file.name);
  const pdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  const slides = /\.pptx?$/i.test(file.name) || /powerpoint|presentationml\.presentation/.test(file.type);
  const text = file.type.startsWith('text/') || /\.(txt|md|markdown|csv|tsv|json|log)$/i.test(file.name);

  useEffect(() => {
    if (personalSource(file)) return;
    if (image && URL.createObjectURL) {
      const url = URL.createObjectURL(file);
      setPreview(url);
      return () => URL.revokeObjectURL(url);
    }
    if (!text && (!(pdf || slides) || file.size > DOCUMENT_PREVIEW_MAX_BYTES)) return;
    const reader = new FileReader();
    reader.onload = () => setPreview(reader.result);
    reader.onerror = fallback;
    if (pdf || slides) reader.readAsArrayBuffer(file);
    else reader.readAsText(file.slice(0, 4096));
    return () => { if (reader.readyState === FileReader.LOADING) reader.abort(); };
  }, [file, image, pdf, slides, text, fallback]);

  const Slides = pdf ? PdfSlides : PowerPointSlides;
  return (
    <div className="relative w-24 shrink-0 overflow-hidden rounded-lg border border-border/60 bg-muted/30" title={file.name}>
      <div className="pointer-events-none flex h-16 items-center justify-center overflow-hidden" aria-hidden="true">
        {failed || !preview ? <FileText className="size-5 text-muted-foreground" />
          : image && typeof preview === 'string' ? (
            <img src={preview} alt="" className="h-full w-full object-contain" onError={fallback} />
          ) : typeof preview === 'string' ? (
            <pre className="h-full w-full whitespace-pre-wrap break-words bg-background p-1.5 font-mono text-xs leading-[1.25] text-muted-foreground">{preview}</pre>
          ) : <div inert className="h-full w-full"><Slides data={preview} page={0} thumbnail onLoad={loaded} onError={fallback} /></div>}
      </div>
      <p className="truncate border-t border-border/60 px-1.5 py-1 text-xs">{file.name}</p>
      <button type="button" aria-label={`移除 ${file.name}`} onClick={onRemove}
        className="absolute right-0.5 top-0.5 rounded-full border bg-background p-0.5 text-muted-foreground hover:text-foreground">
        <X className="size-3.5" />
      </button>
    </div>
  );
}
