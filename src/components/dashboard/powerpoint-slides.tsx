'use client';

import { ReactPptxViewer, setWasmSource } from '@extend-ai/react-pptx';
import '@extend-ai/react-pptx/styles.css';
import type { DocumentSlidesProps } from './document-preview';

setWasmSource(`${process.env.NEXT_PUBLIC_BASE_PATH || ''}/document-preview/pptx_wasm_bg.wasm`);

export default function PowerPointSlides({ data, page, thumbnail, onLoad, onError }: DocumentSlidesProps) {
  return (
    <ReactPptxViewer
      source={data}
      mode="slide"
      slideIndex={page}
      zoom="fit-page"
      height="100%"
      showToolbar={false}
      showThumbnails={false}
      showSlideLabels={false}
      onReady={viewer => onLoad(viewer.getDocument()?.slides.length ?? 0,
        (index, target) => viewer.renderThumbnail(index, target, { width: 176 }))}
      onError={(error) => onError(error.message)}
      renderLoading={() => null}
      style={{ border: 0, background: 'transparent' }}
      viewportStyle={{ padding: thumbnail ? 0 : 16, background: 'var(--muted)', display: 'grid', placeItems: 'center' }}
      className="h-full min-h-0"
    />
  );
}
