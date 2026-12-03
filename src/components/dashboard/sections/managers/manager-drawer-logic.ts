// Pure logic of the Manager detail drawer: direct chat target, draft normalization, error copy, post-save read-back checks.
// No React dependency; tested directly in node environment.

import { ApiError, formatErrorMessage } from '@/lib/api-error';
import type {
  ManagerConfigInfo,
  ManagerMcpServer,
  ManagerResponse,
} from '@/lib/agentteams-api';
import { $t } from '@/lib/i18n';

export interface ManagerDmTarget {
  mxid: string;
  /** Admin session created at install time (Controller roomID), not generated dynamically per current account. */
  roomId?: string;
}

export function managerVersionLabel(image: string, version?: string): string {
  const value = version || image;
  if (!value) return $t('components.dashboard.sections.managers.manager-drawer-logic.managerVersionLabel.1');
  const digest = value.indexOf('@');
  if (digest >= 0) return value.slice(digest + 1, digest + 20);
  const tag = value.lastIndexOf(':');
  if (tag > value.lastIndexOf('/')) return value.slice(tag + 1);
  return value.includes('/') ? $t('components.dashboard.sections.managers.manager-drawer-logic.managerVersionLabel.2') : value;
}

/** Direct chat only with an MXID (room optional: jump straight to the personal room if any, else hide the jump entry). */
export function dmTargetFor(
  manager: { matrixUserID?: string; roomID?: string } | null | undefined,
): ManagerDmTarget | null {
  const mxid = (manager?.matrixUserID || '').trim();
  if (!mxid) return null;
  const roomId = (manager?.roomID || '').trim();
  return roomId ? { mxid, roomId } : { mxid };
}

/** desired-state semantics: Sleeping / Stopped count as asleep (show "唤醒"). */
export function isManagerAsleep(state?: string | null): boolean {
  return state === 'Sleeping' || state === 'Stopped';
}

export interface ManagerConfigDraft {
  heartbeatInterval: string;
  workerIdleTimeout: string;
  notifyChannel: string;
}

export const EMPTY_MANAGER_CONFIG_DRAFT: ManagerConfigDraft = {
  heartbeatInterval: '',
  workerIdleTimeout: '',
  notifyChannel: '',
};

export function configDraftFrom(config?: ManagerConfigInfo | null): ManagerConfigDraft {
  return {
    heartbeatInterval: config?.heartbeatInterval ?? '',
    workerIdleTimeout: config?.workerIdleTimeout ?? '',
    notifyChannel: config?.notifyChannel ?? '',
  };
}

/** Compare with the current spec config (after trim); true = unsaved changes. */
export function managerConfigDirty(
  draft: ManagerConfigDraft,
  config?: ManagerConfigInfo | null,
): boolean {
  const base = configDraftFrom(config);
  return (
    draft.heartbeatInterval.trim() !== base.heartbeatInterval.trim() ||
    draft.workerIdleTimeout.trim() !== base.workerIdleTimeout.trim() ||
    draft.notifyChannel.trim() !== base.notifyChannel.trim()
  );
}

/** Submit body: whole object replacement; empty string = fall back to Controller default. */
export function managerConfigPayload(draft: ManagerConfigDraft): ManagerConfigInfo {
  return {
    heartbeatInterval: draft.heartbeatInterval.trim(),
    workerIdleTimeout: draft.workerIdleTimeout.trim(),
    notifyChannel: draft.notifyChannel.trim(),
  };
}

/**
 * Document save guard: the Controller writes only when soul/agents are non-empty (UpdateManager:
 * `if req.Soul != ""`), so an empty draft cannot clear existing content: block it to avoid "saved but unchanged".
 */
export function managerDocSaveBlocked(draft: string, base: string): boolean {
  return draft.trim() === '' && base.trim() !== '';
}

export interface McpDraftNormalized {
  error?: string;
  servers?: ManagerMcpServer[];
}

/** Row draft normalization: name/url must come in pairs; both columns empty = unfilled row (dropped). */
export function normalizeMcpDraft(rows: ManagerMcpServer[]): McpDraftNormalized {
  const incomplete = rows.some(
    (row) => (row.name.trim() !== '') !== (row.url.trim() !== ''),
  );
  if (incomplete) return { error: $t('components.dashboard.sections.managers.manager-drawer-logic.normalizeMcpDraft.1') };
  const servers: ManagerMcpServer[] = [];
  for (const row of rows) {
    const name = row.name.trim();
    const url = row.url.trim();
    if (!name || !url) continue;
    const transport = (row.transport ?? '').trim();
    servers.push(transport ? { name, url, transport } : { name, url });
  }
  return { servers };
}

export interface EnvDraftRow {
  key: string;
  value: string;
}

export interface EnvDraftNormalized {
  error?: string;
  env?: Record<string, string>;
}

/** key-value row draft: key required (value may be empty); duplicate keys are an error. */
export function normalizeEnvDraft(rows: EnvDraftRow[]): EnvDraftNormalized {
  const env: Record<string, string> = {};
  for (const row of rows) {
    const key = row.key.trim();
    const value = row.value;
    if (!key) {
      if (value.trim() === '') continue;
      return { error: $t('components.dashboard.sections.managers.manager-drawer-logic.normalizeEnvDraft.1') };
    }
    if (Object.prototype.hasOwnProperty.call(env, key)) {
      return { error: $t('components.dashboard.sections.managers.manager-drawer-logic.normalizeEnvDraft.2', key) };
    }
    env[key] = value;
  }
  return { env };
}

/** Post-save read-back: both keys and values must match; a missing variable is not the same as an empty value. */
export function managerEnvApplied(
  requested: Record<string, string>,
  returned: Record<string, string> | undefined,
): boolean {
  if (!returned) return Object.keys(requested).length === 0;
  const keys = Object.keys(requested);
  if (keys.length !== Object.keys(returned).length) return false;
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(returned, key) || requested[key] !== returned[key]) return false;
  }
  return true;
}

/** Post-save read-back: whether config came back intact (backend does not echo → false ⇒ show "unconfirmed"). */
export function managerConfigApplied(
  requested: ManagerConfigInfo,
  returned: ManagerConfigInfo | undefined,
): boolean {
  if (!returned) {
    return Object.values(requested).every((value) => (value ?? '').trim() === '');
  }
  return (
    (returned.heartbeatInterval ?? '').trim() === (requested.heartbeatInterval ?? '').trim() &&
    (returned.workerIdleTimeout ?? '').trim() === (requested.workerIdleTimeout ?? '').trim() &&
    (requested.notifyChannel ?? '').trim() === (returned.notifyChannel ?? '').trim()
  );
}

/** Whether the Controller echoed any ManagerSpec config field (decides "not configured" vs "cannot read"). */
export function managerSpecReadable(manager: ManagerResponse | null | undefined): boolean {
  if (!manager) return false;
  return Boolean(
    manager.soul !== undefined ||
      manager.agents !== undefined ||
      manager.skills !== undefined ||
      manager.mcpServers !== undefined ||
      manager.env !== undefined ||
      manager.config !== undefined,
  );
}

/** 403/404/409 mapped to readable copy; the rest use the shared formatErrorMessage. */
export function managerActionErrorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 403) {
      return $t('components.dashboard.sections.managers.manager-drawer-logic.managerActionErrorText.1');
    }
    if (err.status === 404) {
      return $t('components.dashboard.sections.managers.manager-drawer-logic.managerActionErrorText.2');
    }
    if (err.status === 409) {
      return $t('components.dashboard.sections.managers.manager-drawer-logic.managerActionErrorText.3');
    }
  }
  return formatErrorMessage(err);
}
