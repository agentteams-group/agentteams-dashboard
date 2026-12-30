'use client';

import React, { useContext } from 'react';
import type { WorkerRuntime } from '@/lib/agentteams-api';

/**
 * MXID → owning worker lookup. Built in ChatSection from the workers list
 * (`WorkerResponse.matrixUserID`) and consumed by ChatRoom to stamp each
 * DisplayMessage with its runtime / workerName (任务书 §6.2.1 / R1).
 *
 * The context is optional: message components render fine without a provider
 * (runtime stays unknown, no corner badges), which keeps standalone tests
 * and story-style usage free of provider wiring.
 */
export interface RuntimeMapEntry {
  runtime: WorkerRuntime;
  workerName: string;
  /** Presentation only. Keep the resource name and MXID for all actions. */
  displayName?: 'Teami';
}

export type RuntimeMap = Record<string, RuntimeMapEntry>;

const RuntimeMapContext = React.createContext<RuntimeMap | null>(null);

const EMPTY_MAP: RuntimeMap = {};
const EMPTY_HUMANS: string[] = [];
const HumanMatrixIdsContext = React.createContext<string[]>(EMPTY_HUMANS);
const HumanNamesContext = React.createContext<Record<string, string>>({});

export function useHumanMatrixIds(): string[] {
  return useContext(HumanMatrixIdsContext);
}

export function useHumanNames(): Record<string, string> {
  return useContext(HumanNamesContext);
}

export function RuntimeMapProvider({
  map,
  humanUserIds = EMPTY_HUMANS,
  humanNames,
  children,
}: {
  map: RuntimeMap;
  humanUserIds?: string[];
  humanNames?: Record<string, string>;
  children: React.ReactNode;
}) {
  return <RuntimeMapContext.Provider value={map}>
    <HumanMatrixIdsContext.Provider value={humanUserIds}>
      <HumanNamesContext.Provider value={humanNames ?? {}}>{children}</HumanNamesContext.Provider>
    </HumanMatrixIdsContext.Provider>
  </RuntimeMapContext.Provider>;
}

/** Returns the MXID → worker map, or an empty object outside a provider. */
export function useRuntimeMap(): RuntimeMap {
  return useContext(RuntimeMapContext) ?? EMPTY_MAP;
}
