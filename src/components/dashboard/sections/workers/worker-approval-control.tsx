'use client';

// Tool execution security (QwenPaw's four native modes) — the same official ToolExecutionLevelCard
// card-style four-level selector as the workbench plugin (9/18 install-verification ruling "do as the plugin does"): inline SVG icons (lucide ISC paths taken verbatim
// from the plugin's ApprovalControl.tsx) + official mode names/descriptions + selected = 2px mode-colored border, whole card clickable.
//
// Data plane (BFF dual plane, REST first):
//   REST = Controller #1216 (read/write for Workers of own team; OFF→403; team leader read-only;
//          cross-team 404(W8) anti-probing)
//   Docker = Controller Docker proxy (enabled only with env flag AGENTTEAMS_APPROVAL_DOCKER_PLANE=1,
//          off by default; L1 only: archive reads agent.json directly / exec writes the whole running-config object
//          in the container — live hot reload + persisted to disk + MinIO sync)
//   404 (Worker doesn't exist/no usable plane) → hide the whole section; read 403 → amber notice, no error (text
//   supplied by the BFF l2_hint, distinguishing "endpoint not deployed" from "account lacks permission").

import { useState } from 'react';
import { AlertTriangle, Info, Loader2, RotateCcw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useWorkerApproval, APPROVAL_LEVELS, APPROVAL_LEVEL_LABELS } from '@/hooks/use-worker-approval';
import { $t } from '@/lib/i18n';

const APPROVAL_ICON: Record<string, { d: string; circle?: boolean }> = {
  STRICT: { circle: true, d: 'm4.9 4.9 14.2 14.2' }, // lucide Ban
  SMART: { d: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z M12 9v4 M12 17h.01' }, // lucide AlertTriangle
  AUTO: { d: 'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z' }, // lucide Shield
  OFF: { circle: true, d: 'm9 12 2 2 4-4' }, // lucide CircleCheck
};
const APPROVAL_CARD_LABEL: Record<string, string> = {
  get OFF() { return $t('components.dashboard.sections.workers.worker-approval-control.APPROVAL_CARD_LABEL.1'); },
  get AUTO() { return $t('components.dashboard.sections.workers.worker-approval-control.APPROVAL_CARD_LABEL.2'); },
  get SMART() { return $t('components.dashboard.sections.workers.worker-approval-control.APPROVAL_CARD_LABEL.3'); },
  get STRICT() { return $t('components.dashboard.sections.workers.worker-approval-control.APPROVAL_CARD_LABEL.4'); },
};
const APPROVAL_DESC: Record<string, string> = {
  get OFF() { return $t('components.dashboard.sections.workers.worker-approval-control.APPROVAL_DESC.1'); },
  get AUTO() { return $t('components.dashboard.sections.workers.worker-approval-control.APPROVAL_DESC.2'); },
  get SMART() { return $t('components.dashboard.sections.workers.worker-approval-control.APPROVAL_DESC.3'); },
  get STRICT() { return $t('components.dashboard.sections.workers.worker-approval-control.APPROVAL_DESC.4'); },
};
const APPROVAL_COLOR: Record<string, string> = {
  OFF: '#52c41a',
  AUTO: '#1890ff',
  SMART: '#faad14',
  STRICT: '#ff4d4f',
};
const LEVEL_ORDER = ['STRICT', 'SMART', 'AUTO', 'OFF'] as const;

function ApprovalLevelIcon({ lv, size, color }: { lv: string; size: number; color: string }) {
  const spec = APPROVAL_ICON[lv];
  if (!spec) return null;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      {spec.circle ? <circle cx={12} cy={12} r={10} /> : null}
      <path d={spec.d} />
    </svg>
  );
}

export function WorkerApprovalControl({ workerName }: { workerName: string }) {
  const { off, l2Hint, l2HintText, loading, level, saving, error, setLevel, reload } = useWorkerApproval(workerName);
  // draft = the user's tentative choice (null = follow the current level). Not synced with an effect (avoids
  // set-state-in-effect cascades): selected = draft??level; reset draft=null after a successful apply.
  const [draft, setDraft] = useState<string | null>(null);
  if (off) return null; // 404 → hide the whole section (Worker doesn't exist/neither plane available)
  const effective = draft ?? level;
  const changed = draft !== null && effective !== level;
  return (
    <div className="rounded-lg border p-2.5 pt-2.5">
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold" title={$t('components.dashboard.sections.workers.worker-approval-control.WorkerApprovalControl.1')}>
          <ApprovalLevelIcon lv="AUTO" size={15} color={APPROVAL_COLOR.AUTO} />
          {$t('components.dashboard.sections.workers.worker-approval-control.WorkerApprovalControl.2')}
        </span>
        <span className="flex flex-basis-full items-center gap-1 text-xs text-blue-500">
          <Info className="size-3.5 shrink-0" aria-hidden="true" />
          {$t('components.dashboard.sections.workers.worker-approval-control.WorkerApprovalControl.3')}
        </span>
      </div>
      {loading ? (
        <div className="flex items-center gap-2 py-3 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          {$t('components.dashboard.sections.workers.worker-approval-control.WorkerApprovalControl.4')}
        </div>
      ) : l2Hint ? (
        <p className="py-2 text-xs text-amber-600">{l2HintText ?? $t('components.dashboard.sections.workers.worker-approval-control.WorkerApprovalControl.5')}</p>
      ) : level ? (
        <>
          <div className="grid grid-cols-2 gap-1.5">
            {LEVEL_ORDER.map((lv) => {
              const active = effective === lv;
              return (
                <div
                  key={lv}
                  onClick={() => !saving && setDraft(lv)}
                  className="flex cursor-pointer items-start gap-2 rounded-md p-2 transition-all"
                  style={{
                    border: `1px solid ${active ? APPROVAL_COLOR[lv] : 'var(--border)'}`,
                    borderWidth: active ? 2 : 1,
                    background: active ? 'var(--muted)' : 'transparent',
                    minWidth: 0,
                  }}
                >
                  <div className="mt-0.5">
                    <ApprovalLevelIcon lv={lv} size={17} color={APPROVAL_COLOR[lv]} />
                  </div>
                  <div className="min-w-0 text-xs leading-snug">
                    <div className="text-xs font-bold">{APPROVAL_CARD_LABEL[lv]}</div>
                    <div className="text-muted-foreground">{APPROVAL_DESC[lv]}</div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="text-xs" style={{ color: APPROVAL_COLOR[level] }}>
              {$t('components.dashboard.sections.workers.worker-approval-control.WorkerApprovalControl.6', APPROVAL_LEVEL_LABELS[level], level)}
            </Badge>
            {changed && effective ? (
              <Button
                size="sm"
                disabled={saving}
                onClick={async () => {
                  const ok = await setLevel(effective as (typeof APPROVAL_LEVELS)[number]);
                  if (ok) setDraft(null);
                }}
              >
                {saving ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
                {$t('components.dashboard.sections.workers.worker-approval-control.WorkerApprovalControl.7', APPROVAL_CARD_LABEL[effective])}
              </Button>
            ) : (
              <span className="text-xs text-muted-foreground/60">{$t('components.dashboard.sections.workers.worker-approval-control.WorkerApprovalControl.8')}</span>
            )}
            <Button size="sm" variant="ghost" className="h-6 px-2" onClick={reload}>
              <RotateCcw className="h-3 w-3" />
            </Button>
          </div>
        </>
      ) : (
        <p className="flex items-center gap-1 py-2 text-xs text-destructive">
          <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
          {error ?? $t('components.dashboard.sections.workers.worker-approval-control.WorkerApprovalControl.9')}
        </p>
      )}
      {error && level && <p className="mt-1 text-xs text-destructive">{error}</p>}
    </div>
  );
}
