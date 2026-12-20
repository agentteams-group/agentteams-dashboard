import { useEffect, useMemo, useRef, useState } from 'react';
import type { MatrixEvent } from '@/lib/matrix-api';
import { compactHistory, roomHistory, withHistory } from '@/lib/matrix-history';

type Snapshot = { key: string; events: MatrixEvent[] };

// Render-only overlay. A persisted "running" event is never authority for
// redirecting a message, stopping an agent, consuming a queue or sending receipts.
export function useRoomHistory(key: string, live: MatrixEvent[], ready: boolean, more: boolean, denied: boolean) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  useEffect(() => {
    if (!key || denied) {
      setSnapshot(undefined);
      if (key) void roomHistory(key, null);
      return;
    }
    let current = true;
    void roomHistory(key).then(events => {
      if (current) setSnapshot({ key, events });
    });
    return () => { current = false; };
  }, [key, denied]);

  const saved = !denied && snapshot?.key === key ? snapshot.events : undefined;
  const display = useMemo(() => {
    if (denied) return [];
    if (!saved?.length) return live;
    return ready ? withHistory(live, saved, more) : saved;
  }, [live, saved, more, ready, denied]);

  const pending = useRef<MatrixEvent[] | null>(null);
  useEffect(() => {
    if (!key || denied) return;
    // Bound disk work on long streams, and flush when navigating to another room.
    const flush = () => {
      const batch = pending.current;
      pending.current = null;
      if (batch) void roomHistory(key, compactHistory(batch));
    };
    const timer = setInterval(flush, 800);
    window.addEventListener('pagehide', flush);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [key, denied]);
  useEffect(() => {
    if (saved && ready) pending.current = display;
  }, [saved, ready, display]);
  return display;
}
