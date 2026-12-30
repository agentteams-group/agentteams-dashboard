import type { ManagerResponse, WorkerResponse } from '@/lib/agentteams-api';
import type { RuntimeMap } from './runtime-map-context';

// ChatIR uses Matrix IDs to assemble an agent's process events into one turn.
export function runtimeOwners(workers?: WorkerResponse[], managers?: ManagerResponse[]): RuntimeMap {
  const map: RuntimeMap = {};
  for (const worker of workers ?? []) {
    if (worker.matrixUserID) {
      map[worker.matrixUserID] = { runtime: worker.runtime, workerName: worker.name };
    }
  }
  for (const manager of managers ?? []) {
    if (manager.matrixUserID) {
      map[manager.matrixUserID] = {
        runtime: manager.runtime as RuntimeMap[string]['runtime'],
        workerName: manager.name,
        displayName: 'Teami',
      };
    }
  }
  return map;
}
