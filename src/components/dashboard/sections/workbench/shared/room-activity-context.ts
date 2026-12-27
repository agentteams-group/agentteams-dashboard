import { createContext, type ReactNode } from 'react';
import type { MatrixEvent } from '@/lib/matrix-api';

// A sibling view may consume the room timeline without changing chat or starting another sync.
export type RoomActivity = {
  reviewers: string[];
  renderActivity: (_events: MatrixEvent[], _workers: string[], _now: number) => ReactNode;
};

export const RoomActivityContext = createContext<RoomActivity | null>(null);
