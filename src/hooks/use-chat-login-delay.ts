import { useEffect, useState } from 'react';
import { useMatrixStore } from '@/lib/matrix-store';

export function useLoginCountdown(deadline: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!deadline) return;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const time = Date.now();
      setNow(time);
      if (deadline > time) timer = setTimeout(tick, Math.min(1000, deadline - time));
    };
    tick();
    return () => clearTimeout(timer);
  }, [deadline]);
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

export function useChatLoginDelay() {
  const deadline = useMatrixStore(state => state.loginRetryAt);
  return useLoginCountdown(deadline ?? 0);
}
