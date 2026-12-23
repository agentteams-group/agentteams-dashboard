import { useEffect, useRef, useState } from 'react';

// A timeline refresh can remount a live bubble. Keep only offsets, never message bodies.
const revealed = new Map<string, number>();
function rememberOffset(key: string, offset: number) {
  revealed.delete(key);
  revealed.set(key, offset);
  if (revealed.size > 128) revealed.delete(revealed.keys().next().value!);
}

/** Reveal received text without treating a replacement as a new stream. */
export function useProgressiveChatText(text: string, enabled: boolean, live = false, streamKey?: string): string {
  const [visible, setVisible] = useState(() => {
    const offset = streamKey && enabled ? revealed.get(streamKey) ?? 0 : 0;
    return text.slice(0, offset).replace(/[\uD800-\uDBFF]$/, '');
  });
  const lastVisible = useRef(visible);
  const canAnimate = enabled && typeof window !== 'undefined'
    && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    const prefix = lastVisible.current;
    if (!canAnimate || !text.startsWith(prefix)) {
      lastVisible.current = text;
      // Formatted live previews are visible immediately. A later tool edit
      // can switch the same run to plain text and remount its bubble.
      if (streamKey && (live || enabled)) rememberOffset(streamKey, text.length);
      setVisible(text);
      return;
    }
    const pending = Array.from(text.slice(prefix.length));
    if (pending.length === 0) return;
    // Match the first preview, then leave headroom before the next 2s Matrix edit.
    const interval = live ? 32 : 24;
    const budget = prefix ? 1500 : 500;
    const frames = Math.min(pending.length, Math.floor(budget / interval));
    const start = performance.now();
    let offset = 0;
    const timer = window.setInterval(() => {
      // Catch up after a delayed frame without replaying the visible prefix.
      const frame = Math.max(1, Math.round((performance.now() - start) / interval));
      const next = live ? Math.ceil(pending.length * frame / frames) : offset + Math.ceil(pending.length / 40);
      lastVisible.current += pending.slice(offset, next).join('');
      if (streamKey) rememberOffset(streamKey, lastVisible.current.length);
      setVisible(lastVisible.current);
      offset = next;
      if (offset >= pending.length) window.clearInterval(timer);
    }, interval);
    return () => window.clearInterval(timer);
  }, [canAnimate, enabled, live, streamKey, text]);

  return canAnimate && text.startsWith(visible) ? visible : text;
}
