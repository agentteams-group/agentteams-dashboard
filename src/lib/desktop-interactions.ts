'use client';

import { useEffect } from 'react';

let composingElement: EventTarget | null = null;

export function isComposing(): boolean {
  if (composingElement instanceof Node && !composingElement.isConnected) composingElement = null;
  return composingElement !== null;
}

export function isDesktopHover(event: { pointerType: string }): boolean {
  return event.pointerType === 'mouse' && !isComposing()
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

export function useCompositionTracking() {
  useEffect(() => {
    const start = (event: CompositionEvent) => { composingElement = event.target; };
    const end = () => { composingElement = null; };
    document.addEventListener('compositionstart', start, true);
    document.addEventListener('compositionend', end, true);
    return () => {
      composingElement = null;
      document.removeEventListener('compositionstart', start, true);
      document.removeEventListener('compositionend', end, true);
    };
  }, []);
}
