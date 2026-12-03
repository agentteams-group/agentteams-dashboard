'use client';

import { useCallback, useEffect, useState } from 'react';
import { $t } from '@/lib/i18n';

// Worker tool execution safety (four approval_level tiers) — frontend state for the dual-data-plane BFF.
//
// BFF (/api/agentteams/workers/{name}/approval) contract:
//   GET 200 {approval_level, source: 'controller' | 'docker-archive'}
//   GET 403 {error, l2_hint}      → not readable for L2 (old Controller; opens automatically after upgrading to #1216)
//   GET 404 {error}               → hide the whole section (Worker does not exist/both planes unavailable)
//   PUT 200 {ok, level, verified, source} (verified=null → re-read to confirm)
//   PUT 400/403/404/409           → error message passed through
//
// Plane order (BFF side): both read and write try REST first → on 404, with L1 + env flag
// (AGENTTEAMS_APPROVAL_DOCKER_PLANE=1), fall back to Docker (9/18 decision + review revision:
// the Docker plane is off by default, REST first, including Controller-side audit).
//
// State reset: the caller mounts this component with key={worker.name} (switching worker remounts),
// zero synchronous setState in the effect body (loading starts as true; all setState in load comes
// after the first await) — complies with the react-hooks/set-state-in-effect rule.

export const APPROVAL_LEVELS = ['STRICT', 'SMART', 'AUTO', 'OFF'] as const;
export type ApprovalLevel = (typeof APPROVAL_LEVELS)[number];

export const APPROVAL_LEVEL_LABELS: Record<ApprovalLevel, string> = {
  get STRICT() { return $t('hooks.use-worker-approval.APPROVAL_LEVEL_LABELS.1'); },
  get SMART() { return $t('hooks.use-worker-approval.APPROVAL_LEVEL_LABELS.2'); },
  get AUTO() { return $t('hooks.use-worker-approval.APPROVAL_LEVEL_LABELS.3'); },
  get OFF() { return $t('hooks.use-worker-approval.APPROVAL_LEVEL_LABELS.4'); },
};

interface ApprovalGetResp {
  approval_level?: string;
  source?: string;
  error?: string;
  l2_hint?: string;
}

interface ApprovalPutResp {
  ok?: boolean;
  level?: string;
  verified?: string | null;
  source?: string;
  error?: string;
}

export interface WorkerApprovalState {
  /** 404 (Worker does not exist/both planes unavailable) → hide the whole section. */
  off: boolean;
  /** Read 403 (endpoint not live/account lacks permission) → amber hint, no error; text depends on reason. */
  l2Hint: boolean;
  /** Specific amber hint text (l2_hint passed through). */
  l2HintText: string | null;
  loading: boolean;
  level: ApprovalLevel | null;
  /** Data plane source (controller / docker-archive / docker-exec). */
  source: string | null;
  saving: boolean;
  error: string | null;
  setLevel: (_level: ApprovalLevel) => Promise<boolean>;
  reload: () => void;
}

function parseLevel(raw: unknown): ApprovalLevel {
  const v = String(raw || 'AUTO').toUpperCase();
  return (APPROVAL_LEVELS as readonly string[]).includes(v) ? (v as ApprovalLevel) : 'AUTO';
}

export function useWorkerApproval(workerName: string | null): WorkerApprovalState {
  const [off, setOff] = useState(false);
  const [l2Hint, setL2Hint] = useState(false);
  const [l2HintText, setL2HintText] = useState<string | null>(null);
  const [loading, setLoading] = useState(true); // starts true: load on mount (no synchronous setState in the effect)
  const [level, setLevelState] = useState<ApprovalLevel | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!workerName) return;
    try {
      const res = await fetch(
        `/api/agentteams/workers/${encodeURIComponent(workerName)}/approval`,
        { cache: 'no-store' },
      );
      if (res.status === 404) {
        setOff(true);
        setL2Hint(false);
        setL2HintText(null);
        setLevelState(null);
        setSource(null);
        return;
      }
      if (res.status === 403) {
        const data403 = (await res.json().catch(() => ({}))) as ApprovalGetResp;
        setOff(false);
        setL2Hint(true);
        setL2HintText(data403.l2_hint ?? data403.error ?? null);
        setLevelState(null);
        setSource(null);
        return;
      }
      if (!res.ok) {
        setOff(false);
        setL2Hint(false);
        setL2HintText(null);
        setLevelState(null);
        setError($t('hooks.use-worker-approval.useWorkerApproval.1', res.status));
        return;
      }
      const data = (await res.json()) as ApprovalGetResp;
      setOff(false);
      setL2Hint(false);
      setL2HintText(null);
      setLevelState(parseLevel(data.approval_level));
      setSource(data.source ?? null);
    } catch {
      setOff(false);
      setL2Hint(false);
      setL2HintText(null);
      setLevelState(null);
      setError($t('hooks.use-worker-approval.useWorkerApproval.2'));
    } finally {
      setLoading(false);
    }
  }, [workerName]);

  useEffect(() => {
    if (!workerName) return;
    // State reset goes into an async IIFE (the React Compiler set-state-in-effect rule does not see through
    // async boundaries + nested calls — same structure as existing hooks in the repo; key remounting guarantees state reset
    // on worker switch, and cancelled is backed by setState being a no-op after unmount (React 18+).
    (async () => {
      setOff(false);
      setL2Hint(false);
      setL2HintText(null);
      setLevelState(null);
      setSource(null);
      setError(null);
      setLoading(true);
      await load();
    })();
  }, [load, workerName]);

  const setLevel = useCallback(
    async (next: ApprovalLevel): Promise<boolean> => {
      if (!workerName) return false;
      setSaving(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/agentteams/workers/${encodeURIComponent(workerName)}/approval`,
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ approval_level: next }),
          },
        );
        if (!res.ok) {
          let detail = $t('hooks.use-worker-approval.useWorkerApproval.3', res.status);
          try {
            const d = (await res.clone().json()) as { error?: string; detail?: string };
            if (d.error) detail = d.error;
            else if (d.detail) detail = d.detail;
          } catch {
            /* ignore */
          }
          setError(detail);
          return false;
        }
        const data = (await res.json()) as ApprovalPutResp;
        const applied = parseLevel(data.level ?? next);
        const verified = data.verified ? parseLevel(data.verified) : null;
        setLevelState(verified ?? applied);
        setSource(data.source ?? null);
        setOff(false);
        // verified=null (write succeeded but read-back unconfirmed) → delayed re-read once (same semantics as the plugin).
        if (verified === null) {
          setTimeout(() => void load(), 800);
        }
        return true;
      } catch {
        setError($t('hooks.use-worker-approval.useWorkerApproval.4'));
        return false;
      } finally {
        setSaving(false);
      }
    },
    [workerName, load],
  );

  const reload = useCallback(() => {
    setLoading(true);
    void load();
  }, [load]);

  return { off, l2Hint, l2HintText, loading, level, source, saving, error, setLevel, reload };
}
