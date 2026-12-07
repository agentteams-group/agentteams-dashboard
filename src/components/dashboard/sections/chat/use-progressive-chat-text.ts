import { useEffect, useMemo, useState } from 'react';

/** Reveal received text without treating a replacement as a new stream. */
export function useProgressiveChatText(text: string, enabled: boolean): string {
  const [visible, setVisible] = useState('');
  const canAnimate = enabled && typeof window !== 'undefined'
    && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const displayed = canAnimate && text.startsWith(visible) ? visible : text;
  const chunkSize = useMemo(() => Math.max(1, Math.ceil(Array.from(text).length / 40)), [text]);

  useEffect(() => {
    if (displayed === text) return;
    const chunk = Array.from(text.slice(displayed.length)).slice(0, chunkSize).join('');
    const timer = window.setTimeout(() => setVisible(displayed + chunk), 24);
    return () => window.clearTimeout(timer);
  }, [chunkSize, displayed, text]);

  return displayed;
}
