// Runtime metadata: per-runtime icon, badge colors and one-line capability note.
// Shared by the Worker card (feature strip), the RuntimeBadge and the Chat
// corner badges so the same runtime looks identical everywhere.

import type { WorkerRuntime } from '@/lib/agentteams-api';
import { $t } from '@/lib/i18n';

export interface RuntimeMeta {
  /** Product logo, bundled locally; provenance is in public/runtime-logos/README.md. */
  logo: string;
  /** Runtime family with support for model-driven autonomous checks. */
  supportsAutonomousHeartbeat?: boolean;
  /** One-line capability note shown in tooltips and the card feature strip. */
  description: string;
}

export const RUNTIME_META: Record<WorkerRuntime, RuntimeMeta> = {
  claudecode: {
    supportsAutonomousHeartbeat: true,
    logo: '/runtime-logos/claudecode.svg',
    get description() { return $t('lib.runtime-meta.RUNTIME_META.1'); },
  },
  codex: {
    supportsAutonomousHeartbeat: true,
    logo: '/runtime-logos/codex.svg',
    get description() { return $t('lib.runtime-meta.RUNTIME_META.2'); },
  },
  openclaw: {
    supportsAutonomousHeartbeat: true,
    logo: '/runtime-logos/openclaw.svg',
    get description() { return $t('lib.runtime-meta.RUNTIME_META.3'); },
  },
  copaw: {
    logo: '/runtime-logos/copaw.png',
    get description() { return $t('lib.runtime-meta.RUNTIME_META.4'); },
  },
  hermes: {
    supportsAutonomousHeartbeat: true,
    logo: '/runtime-logos/hermes.svg',
    get description() { return $t('lib.runtime-meta.RUNTIME_META.5'); },
  },
  openhuman: {
    logo: '/runtime-logos/openhuman.svg',
    get description() { return $t('lib.runtime-meta.RUNTIME_META.6'); },
  },
  qwenpaw: {
    supportsAutonomousHeartbeat: true,
    logo: '/runtime-logos/qwenpaw.svg',
    get description() { return $t('lib.runtime-meta.RUNTIME_META.7'); },
  },
  'deepseek-harness': {
    supportsAutonomousHeartbeat: true,
    logo: '/runtime-logos/deepseek-harness.svg',
    get description() { return $t('lib.runtime-meta.RUNTIME_META.8'); },
  },
};

/** Look up runtime metadata; returns null for unknown / empty runtime strings. */
export function getRuntimeMeta(runtime: string | null | undefined): RuntimeMeta | null {
  if (!runtime) return null;
  return RUNTIME_META[runtime as WorkerRuntime] ?? null;
}
