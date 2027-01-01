'use client';

import { createContext, useContext, useEffect, useRef, useState } from 'react';

export const LatestRevision = createContext<number | null>(null);

export function CollapsibleText({ children, answer = false, trailing }: { children: React.ReactNode; answer?: boolean; trailing?: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const revision = useContext(LatestRevision);
  const [manual, setExpanded] = useState<boolean>();
  const [reading, setReading] = useState(() => revision !== null && Date.now() - revision < 60_000);
  const expanded = manual ?? reading;
  useEffect(() => {
    const node = ref.current;
    if (!node || (revision === null && !reading) || manual !== undefined || typeof IntersectionObserver === 'undefined') return;
    // Keep the current reading until the entire reply leaves the viewport.
    const observer = new IntersectionObserver(([entry]) => {
      setReading(previous => entry.isIntersecting && (previous || (revision !== null && Date.now() - revision < 60_000)));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [revision, reading, manual]);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === 'undefined' || !window.matchMedia) return;
    const media = window.matchMedia('(max-width: 639px)');
    const measure = () => setLong(node.offsetHeight > parseFloat(getComputedStyle(node).lineHeight) * (!answer && media.matches ? 5 : 6) + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    media.addEventListener('change', measure);
    return () => { observer.disconnect(); media.removeEventListener('change', measure); };
  }, [answer]);
  return <>
    <div data-history-answer={answer || undefined} className={long && !expanded
      ? `overflow-hidden [mask-image:linear-gradient(black_85%,transparent)] ${answer ? 'max-h-[6lh]' : 'max-h-[5lh] sm:max-h-[6lh]'}`
      : undefined}
      onFocusCapture={() => setExpanded(true)}>
      <div ref={ref} className="flow-root">{children}</div>
    </div>
    {trailing && <div hidden={long && !expanded} className="space-y-1.5">{trailing}</div>}
    {long && <button type="button" aria-expanded={expanded} className="text-xs font-medium text-emerald-800 dark:text-emerald-200"
      onClick={() => setExpanded(!expanded)}>{expanded ? '收起' : '展开全文'}</button>}
  </>;
}
