import { expect, it } from 'vitest';
import { detectWorkerChanges } from './use-phase-watcher';

it('reports normal idle sleep and wake as information while preserving fault and removal alerts', () => {
  const running = [{ name: 'probe', phase: 'Running' as const }];
  const sleeping = [{ name: 'probe', phase: 'Sleeping' as const }];
  expect(detectWorkerChanges(running, sleeping)).toMatchObject([
    { severity: 'info', message: 'Running → Sleeping' },
  ]);
  expect(detectWorkerChanges(sleeping, running)).toMatchObject([{ severity: 'info' }]);
  expect(detectWorkerChanges(sleeping, sleeping)).toEqual([]);
  expect(detectWorkerChanges(running, [{ name: 'probe', phase: 'Failed' }])).toMatchObject([{ severity: 'error' }]);
  expect(detectWorkerChanges(sleeping, [])).toMatchObject([{ severity: 'warning' }]);
});
