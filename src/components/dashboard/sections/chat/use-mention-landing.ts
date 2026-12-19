import { useEffect, useEffectEvent, type RefObject } from 'react';
import type { MatrixEvent } from '@/lib/matrix-api';

// A virtual list can accept a jump before its target exists. Wait for the
// actual row to stay on screen before moving either read position.
export function useMentionLanding(
  root: RefObject<HTMLElement | null>,
  target: MatrixEvent | null,
  onSeen: (_event: MatrixEvent, _row: HTMLElement) => void,
) {
  const seen = useEffectEvent(onSeen);
  useEffect(() => {
    const container = root.current;
    if (!container || !target) return;
    let row: HTMLElement | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let visible = false;
    let sent = false;
    const schedule = () => {
      clearTimeout(timer);
      if (!visible || sent || document.hidden) return;
      timer = setTimeout(() => {
        if (!row?.isConnected || document.hidden) return;
        sent = true;
        seen(target, row);
      }, 300);
    };
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.target !== row) continue;
        visible = entry.isIntersecting && entry.boundingClientRect.height > 0 && entry.intersectionRect.height >= Math.min(40, entry.boundingClientRect.height);
        schedule();
      }
    }, { threshold: [0, 0.1, 0.5, 1] });
    const locate = () => {
      if (row?.isConnected && row.dataset.mentionTarget === target.event_id) return;
      observer.disconnect();
      visible = false;
      clearTimeout(timer);
      row = Array.from(container.querySelectorAll<HTMLElement>('[data-mention-target]'))
        .find(node => node.dataset.mentionTarget === target.event_id);
      if (row) observer.observe(row);
    };
    const changes = new MutationObserver(locate);
    changes.observe(container, { childList: true, subtree: true, attributeFilter: ['data-mention-target'] });
    document.addEventListener('visibilitychange', schedule);
    locate();
    return () => {
      clearTimeout(timer);
      changes.disconnect();
      observer.disconnect();
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [root, target]);
}
