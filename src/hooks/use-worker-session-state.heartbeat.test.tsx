import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  useRoomRunningState,
  useRoomSessionState,
  useWorkerSessionState,
} from './use-worker-session-state';

/**
 * A17 session indicator: every surface (worker list row, 1:1 card, chat
 * header, team-room running) must derive from the same heartbeat-first
 * authority as the per-message dots — not from typing / room-activity alone.
 */

const W1 = '@w1:hs';
const R1 = '!r1:hs';

type WorkerStub = {
  matrixUserID?: string;
  roomID?: string;
  phase?: string;
  agentStatus?: string;
  runningTaskCount?: number;
  lastRunAt?: string;
  lastFinishAt?: string;
};

const mocks = vi.hoisted(() => ({
  workers: [] as WorkerStub[],
  typingUsers: {} as Record<string, Array<{ userId: string; displayName?: string }>>,
  meta: {} as Record<string, { lastMessageTs?: number }>,
  confirmations: {} as Record<
    string,
    { sender: string; roomId?: string; expiresAt?: number }
  >,
}));

vi.mock('@/hooks/use-agentteams-workers', () => ({
  useWorkers: () => ({ data: mocks.workers }),
}));
vi.mock('@/hooks/use-matrix', () => ({
  useTypingStore: (
    sel: (_s: { typingUsers: typeof mocks.typingUsers }) => unknown,
  ) => sel({ typingUsers: mocks.typingUsers }),
  useRoomMetaStore: (sel: (_s: { meta: typeof mocks.meta }) => unknown) =>
    sel({ meta: mocks.meta }),
}));
vi.mock('@/lib/hitl-inbox', () => ({
  useHitlInboxStore: (
    sel: (_s: { confirmations: typeof mocks.confirmations }) => unknown,
  ) => sel({ confirmations: mocks.confirmations }),
}));

beforeEach(() => {
  mocks.workers = [];
  mocks.typingUsers = {};
  mocks.meta = {};
  mocks.confirmations = {};
});

afterEach(() => {
  cleanup();
});

describe('A17 session indicator — heartbeat-first across all surfaces', () => {
  it('worker list row follows heartbeat running without any typing frame', () => {
    mocks.workers = [
      {
        matrixUserID: W1,
        roomID: R1,
        phase: 'Running',
        agentStatus: 'running',
        runningTaskCount: 1,
      },
    ];
    const { result } = renderHook(() =>
      useWorkerSessionState({ matrixUserID: W1, roomID: R1, phase: 'Running' }, Date.now()),
    );
    expect(result.current).toBe('running');
  });

  it('inactive container phase forces idle even when heartbeat/typing lag', () => {
    mocks.workers = [
      {
        matrixUserID: W1,
        roomID: R1,
        phase: 'Stopped',
        agentStatus: 'running',
        runningTaskCount: 2,
      },
    ];
    mocks.typingUsers[R1] = [{ userId: W1 }];
    const { result: row } = renderHook(() =>
      useWorkerSessionState({ matrixUserID: W1, roomID: R1, phase: 'Stopped' }, Date.now()),
    );
    expect(row.current).toBe('idle');
    const { result: room } = renderHook(() =>
      useRoomSessionState(R1, W1, Date.now()),
    );
    expect(room.current).toBe('idle');
  });

  it('1:1 room state follows heartbeat running (used by sidebar and chat header)', () => {
    mocks.workers = [
      { matrixUserID: W1, roomID: R1, phase: 'Running', agentStatus: 'running' },
    ];
    const { result } = renderHook(() => useRoomSessionState(R1, W1, Date.now()));
    expect(result.current).toBe('running');
  });

  it('typing stays the realtime fallback when the controller has no heartbeat fields', () => {
    mocks.workers = [{ matrixUserID: W1, roomID: R1, phase: 'Running' }];
    mocks.typingUsers[R1] = [{ userId: W1 }];
    const { result } = renderHook(() =>
      useWorkerSessionState({ matrixUserID: W1, roomID: R1, phase: 'Running' }, Date.now()),
    );
    expect(result.current).toBe('running');
  });

  it('pending HITL confirmation renders waiting_user (unless the container is inactive)', () => {
    const now = Date.now();
    mocks.workers = [
      { matrixUserID: W1, roomID: R1, phase: 'Running', agentStatus: 'idle' },
    ];
    mocks.confirmations = { c1: { sender: W1, roomId: R1, expiresAt: now + 60_000 } };
    const { result } = renderHook(() =>
      useWorkerSessionState({ matrixUserID: W1, roomID: R1, phase: 'Running' }, now),
    );
    expect(result.current).toBe('waiting_user');

    cleanup();
    mocks.workers = [
      { matrixUserID: W1, roomID: R1, phase: 'Stopped', agentStatus: 'idle' },
    ];
    const { result: stopped } = renderHook(() =>
      useWorkerSessionState({ matrixUserID: W1, roomID: R1, phase: 'Stopped' }, now),
    );
    expect(stopped.current).toBe('idle');
  });

  it('done decays from lastFinishAt and goes idle after 10 minutes', () => {
    const now = Date.now();
    mocks.workers = [
      {
        matrixUserID: W1,
        roomID: R1,
        phase: 'Running',
        lastFinishAt: new Date(now - 5 * 60_000).toISOString(),
      },
    ];
    const { result: recent } = renderHook(() =>
      useWorkerSessionState({ matrixUserID: W1, roomID: R1, phase: 'Running' }, now),
    );
    expect(recent.current).toBe('done');

    cleanup();
    mocks.workers = [
      {
        matrixUserID: W1,
        roomID: R1,
        phase: 'Running',
        lastFinishAt: new Date(now - 11 * 60_000).toISOString(),
      },
    ];
    const { result: stale } = renderHook(() =>
      useWorkerSessionState({ matrixUserID: W1, roomID: R1, phase: 'Running' }, now),
    );
    expect(stale.current).toBe('idle');
  });

  it('team room running includes heartbeat running (not typing only)', () => {
    mocks.workers = [
      { matrixUserID: W1, roomID: R1, phase: 'Running', agentStatus: 'running' },
    ];
    mocks.typingUsers[R1] = [];
    const { result: running } = renderHook(() => useRoomRunningState(R1, [W1]));
    expect(running.current).toBe(true);

    cleanup();
    mocks.workers = [
      { matrixUserID: W1, roomID: R1, phase: 'Running', agentStatus: 'idle' },
    ];
    const { result: idle } = renderHook(() => useRoomRunningState(R1, [W1]));
    expect(idle.current).toBe(false);

    cleanup();
    mocks.workers = [
      {
        matrixUserID: W1,
        roomID: R1,
        phase: 'Stopped',
        agentStatus: 'running',
      },
    ];
    const { result: stopped } = renderHook(() => useRoomRunningState(R1, [W1]));
    expect(stopped.current).toBe(false);
  });
});
